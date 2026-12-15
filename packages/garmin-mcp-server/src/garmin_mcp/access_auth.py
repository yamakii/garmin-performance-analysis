"""Cloudflare Access JWT verification at the origin, shared by the remote servers.

Both public faces of the home machine — the remote MCP shim
(``garmin_mcp.remote_server``) and the remote web app (``garmin_web.remote``) —
sit behind Cloudflare Tunnel + Access. Access already authenticates at the edge;
this middleware checks again at the origin, so a misconfigured or deleted Access
application fails closed instead of exposing the data.

Every request must carry ``Cf-Access-Jwt-Assertion`` signed by the Access team's
keys, with this application's ``aud``, the team issuer and a valid ``exp``.
Cloudflare adds that header for browser sessions too (the ``CF_Authorization``
cookie is converted at the edge), so one check serves both faces.
"""

from __future__ import annotations

import logging
from typing import Any, Protocol

import jwt
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

logger = logging.getLogger(__name__)

LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
ACCESS_JWT_HEADER = "cf-access-jwt-assertion"


class SigningKeySource(Protocol):
    """What the middleware needs from a JWKS client (``jwt.PyJWKClient``)."""

    def get_signing_key_from_jwt(self, token: str) -> Any: ...


class AccessJwtMiddleware:
    """Reject any request without a valid Cloudflare Access JWT (401)."""

    def __init__(
        self,
        app: ASGIApp,
        team_domain: str,
        aud: str,
        jwks: SigningKeySource | None = None,
    ) -> None:
        self.app = app
        self.aud = aud
        self.issuer = f"https://{team_domain}"
        self.jwks: SigningKeySource = jwks or jwt.PyJWKClient(
            f"https://{team_domain}/cdn-cgi/access/certs"
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        token = Request(scope).headers.get(ACCESS_JWT_HEADER)
        if not token or not self._valid(token):
            response = JSONResponse({"error": "unauthorized"}, status_code=401)
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)

    def _valid(self, token: str) -> bool:
        try:
            key = self.jwks.get_signing_key_from_jwt(token).key
            jwt.decode(
                token,
                key,
                algorithms=["RS256"],
                audience=self.aud,
                issuer=self.issuer,
                options={"require": ["exp", "iat", "aud", "iss"]},
            )
            return True
        except Exception as e:  # any failure is a refusal
            logger.warning("access jwt rejected: %s", type(e).__name__)
            return False
