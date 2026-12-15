"""Remote garmin-web behind Cloudflare Access: fail-closed paths (#1685).

The Access signing key is replaced by a locally generated RSA key and the SPA by
a fake build directory, so no network or real DB is involved.
"""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from starlette.testclient import TestClient

from garmin_web.remote import (
    WebRemoteConfigError,
    WebRemoteSettings,
    create_remote_web_app,
)

HOST = "web.example.test"
TEAM = "team.example.test"
AUD = "aud-web-test"
_INDEX_HTML = "<!doctype html><html><body>garmin-web spa</body></html>"

_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)

_FULL_ENV = {
    "GARMIN_WEB_REMOTE_PUBLIC_HOST": HOST,
    "GARMIN_REMOTE_ACCESS_TEAM_DOMAIN": TEAM,
    "GARMIN_WEB_REMOTE_ACCESS_AUD": AUD,
    "GARMIN_DATA_DIR": "/data",
}


class _Jwk:
    def __init__(self, key: Any) -> None:
        self.key = key


class _FakeJwks:
    def get_signing_key_from_jwt(self, token: str) -> _Jwk:
        return _Jwk(_KEY.public_key())


def _token(aud: str = AUD) -> str:
    now = int(time.time())
    claims = {
        "aud": aud,
        "iss": f"https://{TEAM}",
        "sub": "owner",
        "iat": now,
        "exp": now + 300,
    }
    return jwt.encode(claims, _KEY, algorithm="RS256")


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text(_INDEX_HTML)
    settings = WebRemoteSettings(public_host=HOST, team_domain=TEAM, access_aud=AUD)
    app = create_remote_web_app(settings, jwks=_FakeJwks(), static_dir=dist)
    return TestClient(app, base_url=f"https://{HOST}")


def _get(
    client: TestClient, path: str, token: str | None = None, host: str = HOST
) -> Any:
    headers = {"host": host}
    if token is not None:
        headers["cf-access-jwt-assertion"] = token
    return client.get(path, headers=headers)


@pytest.mark.unit
class TestWebRemoteSettings:
    def test_startup_fails_without_auth_config(self) -> None:
        env = {"GARMIN_DATA_DIR": "/data"}
        with pytest.raises(WebRemoteConfigError, match="GARMIN_WEB_REMOTE_ACCESS_AUD"):
            WebRemoteSettings.from_env(env)

    def test_startup_fails_without_data_dir(self) -> None:
        env = {k: v for k, v in _FULL_ENV.items() if k != "GARMIN_DATA_DIR"}
        with pytest.raises(WebRemoteConfigError, match="GARMIN_DATA_DIR"):
            WebRemoteSettings.from_env(env)

    def test_from_env_reads_all_values(self) -> None:
        s = WebRemoteSettings.from_env({**_FULL_ENV, "GARMIN_WEB_REMOTE_PORT": "9000"})
        assert (s.public_host, s.team_domain, s.access_aud, s.port) == (
            HOST,
            TEAM,
            AUD,
            9000,
        )
        assert s.bind_host == "127.0.0.1"

    def test_rejects_non_loopback_bind(self) -> None:
        with pytest.raises(ValueError, match="loopback"):
            WebRemoteSettings(
                public_host=HOST, team_domain=TEAM, access_aud=AUD, bind_host="0.0.0.0"
            )


@pytest.mark.unit
class TestWebRemoteAuth:
    def test_unauthenticated_request_401(self, client: TestClient) -> None:
        assert _get(client, "/api/goal").status_code == 401
        assert _get(client, "/").status_code == 401

    def test_wrong_aud_401(self, client: TestClient) -> None:
        # A token minted for another Access app (e.g. the remote MCP) is refused.
        assert _get(client, "/", _token(aud="aud-mcp")).status_code == 401

    def test_wrong_host_rejected(self, client: TestClient) -> None:
        r = _get(client, "/", _token(), host="evil.example")
        assert r.status_code == 400

    def test_valid_token_serves_spa(self, client: TestClient) -> None:
        for path in ("/", "/activities/1"):
            r = _get(client, path, _token())
            assert r.status_code == 200
            assert "garmin-web spa" in r.text

    def test_valid_token_reaches_api(self, client: TestClient) -> None:
        r = _get(client, "/api/no-such-endpoint", _token())
        assert r.status_code == 404
        assert r.headers["content-type"].startswith("application/json")
