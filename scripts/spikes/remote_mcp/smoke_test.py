"""Offline smoke test for the spike server (no network, no Cloudflare).

Checks the fail-closed paths with a locally generated RSA key standing in for
the Cloudflare Access signing key:

    uv run python scripts/spikes/remote_mcp/smoke_test.py
"""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path
from typing import Any

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from starlette.testclient import TestClient

sys.path.insert(0, str(Path(__file__).parent))
import dummy_server  # noqa: E402

PUBLIC_HOST = "mcp.example.test"
TEAM = "team.example.test"
AUD = "aud-test"

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class _FakeJwk:
    def __init__(self, key: Any) -> None:
        self.key = key


class _FakeJwks:
    def get_signing_key_from_jwt(self, token: str) -> _FakeJwk:
        return _FakeJwk(KEY.public_key())


def _token(
    key: Any = KEY, aud: str = AUD, iss: str = f"https://{TEAM}", exp_in: int = 300
) -> str:
    now = int(time.time())
    return jwt.encode(
        {"aud": aud, "iss": iss, "sub": "user", "iat": now, "exp": now + exp_in},
        key,
        algorithm="RS256",
    )


INIT = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": "smoke", "version": "0"},
    },
}
MCP_HEADERS = {
    "accept": "application/json, text/event-stream",
    "content-type": "application/json",
}

results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append((name, ok, detail))


def _post(
    client: TestClient,
    host: str,
    extra: dict[str, str] | None = None,
    body: dict[str, Any] = INIT,
) -> Any:
    headers = {**MCP_HEADERS, "host": host, **(extra or {})}
    return client.post("/mcp", json=body, headers=headers)


def run_dev_local() -> None:
    app, _ = dummy_server.build_app(dev_local=True)
    with TestClient(app, base_url="http://127.0.0.1:8766") as c:
        r = _post(c, "127.0.0.1:8766")
        check(
            "dev-local: localhost initialize ok",
            r.status_code == 200,
            str(r.status_code),
        )
        r = _post(c, PUBLIC_HOST)
        check(
            "dev-local: public Host rejected", r.status_code >= 400, str(r.status_code)
        )


def run_access_mode() -> None:
    os.environ.update(
        GARMIN_REMOTE_PUBLIC_HOST=PUBLIC_HOST,
        GARMIN_REMOTE_ACCESS_TEAM_DOMAIN=TEAM,
        GARMIN_REMOTE_ACCESS_AUD=AUD,
    )
    app, _ = dummy_server.build_app(dev_local=False)
    assert isinstance(app, dummy_server.AccessJwtMiddleware)
    app.jwks = _FakeJwks()  # type: ignore[assignment]
    hdr = "cf-access-jwt-assertion"
    with TestClient(app, base_url=f"https://{PUBLIC_HOST}") as c:
        r = _post(c, PUBLIC_HOST)
        check("access: no JWT -> 401", r.status_code == 401, str(r.status_code))
        r = _post(c, PUBLIC_HOST, {hdr: "garbage"})
        check("access: garbage JWT -> 401", r.status_code == 401, str(r.status_code))
        r = _post(c, PUBLIC_HOST, {hdr: _token(aud="other-app")})
        check("access: wrong aud -> 401", r.status_code == 401, str(r.status_code))
        r = _post(c, PUBLIC_HOST, {hdr: _token(iss="https://evil.example")})
        check("access: wrong issuer -> 401", r.status_code == 401, str(r.status_code))
        r = _post(c, PUBLIC_HOST, {hdr: _token(key=OTHER_KEY)})
        check(
            "access: wrong signing key -> 401", r.status_code == 401, str(r.status_code)
        )
        r = _post(c, PUBLIC_HOST, {hdr: _token(exp_in=-10)})
        check("access: expired JWT -> 401", r.status_code == 401, str(r.status_code))
        r = _post(c, "attacker.example", {hdr: _token()})
        check(
            "access: valid JWT but wrong Host -> rejected",
            r.status_code >= 400,
            str(r.status_code),
        )
        r = _post(c, PUBLIC_HOST, {hdr: _token()})
        check(
            "access: valid JWT -> initialize ok",
            r.status_code == 200,
            str(r.status_code),
        )
        sid = r.headers.get("mcp-session-id", "")
        auth = {
            hdr: _token(),
            "mcp-session-id": sid,
            "mcp-protocol-version": "2025-06-18",
        }
        _post(
            c,
            PUBLIC_HOST,
            auth,
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
        )
        r = _post(
            c, PUBLIC_HOST, auth, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}
        )
        check(
            "access: tools/list exposes only ping",
            '"ping"' in r.text and r.text.count('"name"') == 1,
            r.text[:200],
        )
        r = _post(
            c,
            PUBLIC_HOST,
            auth,
            {
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {"name": "ping", "arguments": {}},
            },
        )
        check("access: tools/call ping returns pong", "pong" in r.text, r.text[:200])


def run_missing_config() -> None:
    for k in (
        "GARMIN_REMOTE_PUBLIC_HOST",
        "GARMIN_REMOTE_ACCESS_TEAM_DOMAIN",
        "GARMIN_REMOTE_ACCESS_AUD",
    ):
        os.environ.pop(k, None)
    try:
        dummy_server.build_app(dev_local=False)
        check("missing config refuses to start", False, "started")
    except SystemExit as e:
        check("missing config refuses to start", True, str(e))


if __name__ == "__main__":
    run_dev_local()
    run_access_mode()
    run_missing_config()
    for name, ok, detail in results:
        print(f"{'PASS' if ok else 'FAIL'}  {name}  ({detail})")
    sys.exit(0 if all(ok for _, ok, _ in results) else 1)
