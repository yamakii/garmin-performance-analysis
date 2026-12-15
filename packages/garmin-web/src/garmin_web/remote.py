"""Remote garmin-web: the same app behind Cloudflare Tunnel + Access (#1685).

A second, independent instance next to the local ``garmin-web`` (127.0.0.1:8765,
no auth). It lets the owner open the site from their phone outside home while the
local instance stays exactly as it is.

Fail-closed layers (all must pass), the same as the remote MCP shim:

1. **Loopback bind** — only a loopback address; cloudflared is the only way in.
   A non-loopback bind raises at startup.
2. **Access JWT** — every request must carry ``Cf-Access-Jwt-Assertion`` signed
   by the Access team's keys with the *web* application's ``aud``
   (``garmin_mcp.access_auth``). No token → 401.
3. **Host pinning** — only the web public hostname is accepted as ``Host``
   (DNS-rebinding protection) → otherwise 400.
4. **Configuration** — a missing host, team domain, AUD or ``GARMIN_DATA_DIR``
   refuses to start; there is no authless mode.

Config (environment, see ``deploy/remote/web.env.example``):
``GARMIN_WEB_REMOTE_PUBLIC_HOST``, ``GARMIN_WEB_REMOTE_ACCESS_AUD``,
``GARMIN_REMOTE_ACCESS_TEAM_DOMAIN`` (shared with the remote MCP),
``GARMIN_DATA_DIR``, optional ``GARMIN_WEB_REMOTE_PORT`` (default 8767).
"""

from __future__ import annotations

import logging
import os
import sys
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from garmin_mcp.access_auth import (
    LOOPBACK_HOSTS,
    AccessJwtMiddleware,
    SigningKeySource,
)
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.types import ASGIApp

from garmin_web.app import create_app

logger = logging.getLogger(__name__)

DEFAULT_PORT = 8767

_ENV_NAMES = {
    "public_host": "GARMIN_WEB_REMOTE_PUBLIC_HOST",
    "team_domain": "GARMIN_REMOTE_ACCESS_TEAM_DOMAIN",
    "access_aud": "GARMIN_WEB_REMOTE_ACCESS_AUD",
}
# Required but not a setting: under systemd the fallback <project>/data is not
# the athlete's database.
_DATA_DIR_ENV = "GARMIN_DATA_DIR"
_PORT_ENV = "GARMIN_WEB_REMOTE_PORT"


class WebRemoteConfigError(RuntimeError):
    """Required remote web configuration is missing; the server must not start."""


@dataclass(frozen=True)
class WebRemoteSettings:
    """Validated settings for the remote web instance.

    Attributes:
        public_host: Public hostname routed by the tunnel (no scheme).
        team_domain: Cloudflare Access team domain (``<team>.cloudflareaccess.com``).
        access_aud: Audience (AUD) tag of the web Access application.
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
                f"remote garmin-web must bind to loopback only, got {self.bind_host!r}"
            )

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> WebRemoteSettings:
        """Read settings from the environment.

        Raises:
            WebRemoteConfigError: When any required variable is missing or empty.
        """
        source = os.environ if env is None else env
        values = {k: source.get(v, "").strip() for k, v in _ENV_NAMES.items()}
        missing = [_ENV_NAMES[k] for k, v in values.items() if not v]
        if not source.get(_DATA_DIR_ENV, "").strip():
            missing.append(_DATA_DIR_ENV)
        if missing:
            raise WebRemoteConfigError(
                f"refusing to start: missing {', '.join(sorted(missing))}"
            )
        port = int(source.get(_PORT_ENV, "") or DEFAULT_PORT)
        return cls(port=port, **values)


def create_remote_web_app(
    settings: WebRemoteSettings,
    jwks: SigningKeySource | None = None,
    db_path: str | Path | None = None,
    static_dir: str | Path | None = None,
) -> ASGIApp:
    """Build the ASGI app: Access JWT check → Host pinning → garmin-web."""
    app = create_app(db_path=db_path, static_dir=static_dir)
    pinned = TrustedHostMiddleware(app, allowed_hosts=[settings.public_host])
    # garmin_mcp ships no type information here, so the middleware reads as Any.
    guarded: ASGIApp = AccessJwtMiddleware(
        pinned, settings.team_domain, settings.access_aud, jwks
    )
    return guarded


def run() -> None:
    """Console entry point (``garmin-web-remote``)."""
    import uvicorn

    logging.basicConfig(
        level=logging.INFO, stream=sys.stderr, format="%(name)s %(message)s"
    )
    try:
        settings = WebRemoteSettings.from_env()
    except WebRemoteConfigError as e:
        logger.error("%s", e)
        raise SystemExit(2) from e
    app = create_remote_web_app(settings)
    uvicorn.run(app, host=settings.bind_host, port=settings.port, log_level="info")


if __name__ == "__main__":
    run()
