"""Spike #1672: minimal remote MCP server with one dummy tool.

Purpose: prove that claude.ai's custom connector can reach a home-hosted MCP
server through Cloudflare Tunnel, with OAuth handled by Cloudflare Access, and
that requests without a valid Access identity are refused at the origin too.

Exposes exactly one tool, ``ping``. It touches no Garmin data.

Security shape (fail-closed):
- Binds to 127.0.0.1 only; cloudflared is the only path in from outside.
- The Host header must be the public hostname (DNS-rebinding protection).
- Every request must carry a ``Cf-Access-Jwt-Assertion`` JWT signed by the
  Access team's keys, with this application's AUD. Missing config refuses to
  start; there is no authless fallback except ``--dev-local``, which only
  accepts localhost Host headers and so can never serve tunnel traffic.

Config comes from the environment (see ``env.example``); the real values live in
``~/.config/garmin-remote/env``, outside git.

Run:
    set -a; . ~/.config/garmin-remote/env; set +a
    uv run python scripts/spikes/remote_mcp/dummy_server.py
    uv run python scripts/spikes/remote_mcp/dummy_server.py --dev-local   # local smoke test only
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import logging
import os
import sys
from dataclasses import dataclass
from typing import Any

import jwt
import uvicorn
from mcp.server.mcpserver import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

LOOPBACK = "127.0.0.1"
ACCESS_JWT_HEADER = "cf-access-jwt-assertion"

log = logging.getLogger("remote_mcp_spike")


@dataclass(frozen=True)
class Settings:
    public_host: str  # e.g. mcp.<your-domain>, no scheme
    team_domain: str  # e.g. <team>.cloudflareaccess.com
    access_aud: str  # Access application AUD tag
    port: int


def load_settings() -> Settings:
    """Read required settings from the environment; refuse to start if any is missing."""
    names = {
        "public_host": "GARMIN_REMOTE_PUBLIC_HOST",
        "team_domain": "GARMIN_REMOTE_ACCESS_TEAM_DOMAIN",
        "access_aud": "GARMIN_REMOTE_ACCESS_AUD",
    }
    values = {k: os.environ.get(v, "").strip() for k, v in names.items()}
    missing = [names[k] for k, v in values.items() if not v]
    if missing:
        raise SystemExit(f"refusing to start: missing {', '.join(missing)}")
    return Settings(port=int(os.environ.get("GARMIN_REMOTE_PORT", "8766")), **values)


class AccessJwtMiddleware:
    """Reject any request whose Cloudflare Access JWT is missing or invalid."""

    def __init__(self, app: ASGIApp, team_domain: str, aud: str) -> None:
        self.app = app
        self.aud = aud
        self.issuer = f"https://{team_domain}"
        self.jwks = jwt.PyJWKClient(f"https://{team_domain}/cdn-cgi/access/certs")

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        token = Request(scope).headers.get(ACCESS_JWT_HEADER)
        claims = self._verify(token) if token else None
        if claims is None:
            await JSONResponse({"error": "unauthorized"}, status_code=401)(
                scope, receive, send
            )
            return
        log.info(
            json.dumps(
                {
                    "ts": _now(),
                    "event": "request",
                    "path": scope.get("path"),
                    "sub_present": "sub" in claims,
                }
            )
        )
        await self.app(scope, receive, send)

    def _verify(self, token: str) -> dict[str, Any] | None:
        try:
            key = self.jwks.get_signing_key_from_jwt(token).key
            return jwt.decode(
                token, key, algorithms=["RS256"], audience=self.aud, issuer=self.issuer
            )
        except Exception as e:  # any failure is a refusal
            log.warning(
                json.dumps(
                    {"ts": _now(), "event": "jwt_rejected", "reason": type(e).__name__}
                )
            )
            return None


def _now() -> str:
    return dt.datetime.now(dt.UTC).isoformat(timespec="seconds")


def build_server() -> MCPServer:
    server = MCPServer(name="garmin-remote-spike", version="0.0.1")

    @server.tool(
        description="Connectivity check for the remote MCP spike. Returns server time; reads no data."
    )
    def ping() -> dict[str, str]:
        return {"pong": "ok", "server_time": _now()}

    return server


def build_app(dev_local: bool) -> tuple[ASGIApp, int]:
    server = build_server()
    if dev_local:
        # Default SDK loopback protection: only localhost Host headers pass,
        # so a tunnel (public Host) can never be served in this mode.
        app = server.streamable_http_app(host=LOOPBACK)
        return app, int(os.environ.get("GARMIN_REMOTE_PORT", "8766"))

    s = load_settings()
    security = TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=[s.public_host],
        allowed_origins=[f"https://{s.public_host}", "https://claude.ai"],
    )
    app = server.streamable_http_app(host=LOOPBACK, transport_security=security)
    return AccessJwtMiddleware(app, s.team_domain, s.access_aud), s.port


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--dev-local",
        action="store_true",
        help="no auth, localhost Host only (smoke test)",
    )
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, stream=sys.stderr, format="%(message)s")
    app, port = build_app(args.dev_local)
    uvicorn.run(app, host=LOOPBACK, port=port, log_level="info")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
