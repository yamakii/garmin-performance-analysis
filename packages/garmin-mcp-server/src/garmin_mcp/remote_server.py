"""Garmin DB MCP Server — remote (claude.ai) shim over Streamable HTTP.

A second, independent shim next to the stdio one (``server.py``). It serves only
the remote-scoped tools (``ToolDef.remote``) to claude.ai through Cloudflare
Tunnel, with Cloudflare Access acting as the OAuth authorization server
(Spike #1672). The stdio shim used by Claude Code is unchanged.

Fail-closed layers (all must pass):

1. **Loopback bind** — the server only listens on a loopback address; cloudflared
   is the only way in from outside. A non-loopback bind raises at startup.
2. **Access JWT** — every request must carry ``Cf-Access-Jwt-Assertion`` signed
   by the Access team's keys with this application's ``aud``, the team issuer
   and a valid ``exp``. Missing configuration refuses to start; there is no
   authless mode.
3. **Host pinning** — the MCP transport only accepts the public hostname as the
   ``Host`` header (DNS-rebinding protection; the SDK's loopback default would
   answer the tunnel's Host with 421).
4. **Tool scope** — the worker is spawned with ``GARMIN_MCP_TOOL_SCOPE=remote``,
   so it serves and dispatches only REMOTE_DEFS; this shim additionally refuses
   any name the worker did not list, before it reaches the worker. The two
   server tools (``get_server_info``, ``reload_server``) are not served.

Every tool call writes one audit line (tool name, argument *keys*, outcome) to
the ``garmin_mcp.remote.audit`` logger; argument values are never logged.

Like ``server.py``, this module does not import the volatile tool registry; the
worker owns it. Restart this server after merging handler or ingest-path code,
otherwise remote calls run the old worker code.

Config (environment, see ``deploy/remote/env.example``):
``GARMIN_REMOTE_PUBLIC_HOST``, ``GARMIN_REMOTE_ACCESS_TEAM_DOMAIN``,
``GARMIN_REMOTE_ACCESS_AUD``, ``GARMIN_DATA_DIR`` (required: under systemd the
default would be ``<project>/data``, not the athlete's DB), optional
``GARMIN_REMOTE_PORT`` (default 8766). Garmin ingest / calendar tools also need
``GARMIN_EMAIL`` / ``GARMIN_PASSWORD``, kept in a separate optional env file.
"""

from __future__ import annotations

import json
import logging
import os
import sys
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Protocol

import jwt
from mcp.server import Server, ServerRequestContext
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import (
    CallToolRequestParams,
    CallToolResult,
    ListToolsResult,
    PaginatedRequestParams,
    TextContent,
    Tool,
)
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from garmin_mcp.worker_client import WorkerClient

logger = logging.getLogger(__name__)
audit_logger = logging.getLogger("garmin_mcp.remote.audit")

# Must equal garmin_mcp.worker.SCOPE_ENV / REMOTE_SCOPE (pinned by a test; not
# imported, so this shim never loads the volatile registry).
WORKER_SCOPE_ENV = "GARMIN_MCP_TOOL_SCOPE"
WORKER_REMOTE_SCOPE = "remote"

LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
ACCESS_JWT_HEADER = "cf-access-jwt-assertion"
DEFAULT_PORT = 8766

_ENV_NAMES = {
    "public_host": "GARMIN_REMOTE_PUBLIC_HOST",
    "team_domain": "GARMIN_REMOTE_ACCESS_TEAM_DOMAIN",
    "access_aud": "GARMIN_REMOTE_ACCESS_AUD",
}
# Required but not a setting: without it the worker silently falls back to
# <project>/data, which is not the athlete's database under systemd.
_DATA_DIR_ENV = "GARMIN_DATA_DIR"


class RemoteConfigError(RuntimeError):
    """Required remote configuration is missing; the server must not start."""


@dataclass(frozen=True)
class RemoteSettings:
    """Validated settings for the remote shim.

    Attributes:
        public_host: Public hostname routed by the tunnel (no scheme).
        team_domain: Cloudflare Access team domain (``<team>.cloudflareaccess.com``).
        access_aud: Audience (AUD) tag of the Access application.
        port: Local port to listen on.
        bind_host: Loopback address to listen on.
    """

    public_host: str
    team_domain: str
    access_aud: str
    port: int = DEFAULT_PORT
    bind_host: str = "127.0.0.1"

    def __post_init__(self) -> None:
        if self.bind_host not in LOOPBACK_HOSTS:
            raise ValueError(
                f"remote MCP must bind to loopback only, got {self.bind_host!r}"
            )

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> RemoteSettings:
        """Read settings from the environment.

        Raises:
            RemoteConfigError: When any required variable is missing or empty.
        """
        source = os.environ if env is None else env
        values = {k: source.get(v, "").strip() for k, v in _ENV_NAMES.items()}
        missing = [_ENV_NAMES[k] for k, v in values.items() if not v]
        if not source.get(_DATA_DIR_ENV, "").strip():
            missing.append(_DATA_DIR_ENV)
        if missing:
            raise RemoteConfigError(
                f"refusing to start: missing {', '.join(sorted(missing))}"
            )
        port = int(source.get("GARMIN_REMOTE_PORT", "") or DEFAULT_PORT)
        return cls(port=port, **values)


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


def _audit(tool: str, arguments: Mapping[str, Any], outcome: str) -> None:
    """Write one audit line: tool, argument keys and outcome, never values."""
    audit_logger.info(
        json.dumps(
            {
                "ts": datetime.now(UTC).isoformat(timespec="seconds"),
                "tool": tool,
                "arg_keys": sorted(arguments),
                "outcome": outcome,
            }
        )
    )


def _serialize(payload: Any) -> str:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"), default=str)


class RemoteShim:
    """MCP handlers for the remote scope, backed by a remote-scoped worker."""

    def __init__(self, worker: WorkerClient) -> None:
        self.worker = worker
        self._tools: dict[str, Tool] | None = None
        self.server: Server = Server(
            "garmin-db-remote",
            on_list_tools=self.list_tools,
            on_call_tool=self.call_tool,
        )

    async def _remote_tools(self) -> dict[str, Tool]:
        """The worker's remote schema, fetched once and cached.

        A failed fetch is not cached, so a transient worker error does not pin
        an empty tool list.
        """
        if self._tools is not None:
            return self._tools
        resp = await self.worker.rpc("schema")
        if not resp.get("ok"):
            logger.error("remote worker schema failed: %s", resp.get("error"))
            return {}
        self._tools = {
            spec["name"]: Tool(
                name=spec["name"],
                description=spec.get("description", ""),
                input_schema=spec.get("inputSchema", {"type": "object"}),
            )
            for spec in resp.get("data", [])
        }
        return self._tools

    async def list_tools(
        self, ctx: ServerRequestContext, params: PaginatedRequestParams | None = None
    ) -> ListToolsResult:
        return ListToolsResult(tools=list((await self._remote_tools()).values()))

    async def call_tool(
        self, ctx: ServerRequestContext, params: CallToolRequestParams
    ) -> CallToolResult:
        name = params.name
        arguments = params.arguments or {}
        if name not in await self._remote_tools():
            _audit(name, arguments, "refused_not_remote")
            return self._error(f"tool not available remotely: {name!r}")
        try:
            resp = await self.worker.rpc("call", name, arguments)
        except Exception as e:
            _audit(name, arguments, "error")
            return self._error(str(e))
        if not resp.get("ok"):
            _audit(name, arguments, "error")
            return self._error(resp.get("error", "worker call failed"))
        payload = resp.get("data")
        tool_error = isinstance(payload, dict) and "error" in payload
        _audit(name, arguments, "tool_error" if tool_error else "ok")
        return CallToolResult(
            content=[TextContent(type="text", text=_serialize(payload))]
        )

    @staticmethod
    def _error(message: str) -> CallToolResult:
        return CallToolResult(
            content=[TextContent(type="text", text=_serialize({"error": message}))],
            is_error=True,
        )


def create_remote_app(
    settings: RemoteSettings,
    worker: WorkerClient,
    jwks: SigningKeySource | None = None,
) -> ASGIApp:
    """Build the ASGI app: Access JWT check → Host-pinned MCP transport → shim."""
    shim = RemoteShim(worker)
    security = TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=[settings.public_host],
        allowed_origins=[f"https://{settings.public_host}", "https://claude.ai"],
    )
    app = shim.server.streamable_http_app(
        host=settings.bind_host, transport_security=security
    )
    return AccessJwtMiddleware(app, settings.team_domain, settings.access_aud, jwks)


def remote_worker() -> WorkerClient:
    """A worker that serves and dispatches only the remote scope."""
    return WorkerClient(env={WORKER_SCOPE_ENV: WORKER_REMOTE_SCOPE})


def run() -> None:
    """Console entry point (``garmin-mcp-remote``)."""
    import uvicorn

    logging.basicConfig(
        level=logging.INFO, stream=sys.stderr, format="%(name)s %(message)s"
    )
    try:
        settings = RemoteSettings.from_env()
    except RemoteConfigError as e:
        logger.error("%s", e)
        raise SystemExit(2) from e
    app = create_remote_app(settings, remote_worker())
    uvicorn.run(app, host=settings.bind_host, port=settings.port, log_level="info")


if __name__ == "__main__":
    run()
