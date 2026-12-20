"""Remote (claude.ai) shim over Streamable HTTP: fail-closed paths (#1674).

The worker is replaced by a recording fake and the Cloudflare Access signing
key by a locally generated RSA key, so no network or real DB is involved.
"""

from __future__ import annotations

import json
import logging
import time
from collections.abc import Iterator
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from starlette.testclient import TestClient

from garmin_mcp import remote_server
from garmin_mcp.remote_server import (
    RemoteConfigError,
    RemoteSettings,
    create_remote_app,
)

HOST = "mcp.example.test"
TEAM = "team.example.test"
AUD = "aud-test"
PROTOCOL = "2025-06-18"
REMOTE_TOOLS = ["get_acwr", "get_run_report"]

_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class _Jwk:
    def __init__(self, key: Any) -> None:
        self.key = key


class _FakeJwks:
    def get_signing_key_from_jwt(self, token: str) -> _Jwk:
        return _Jwk(_KEY.public_key())


class FakeWorker:
    """Records rpc calls; serves a fixed remote schema."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict[str, Any]]] = []
        self.payload: dict[str, Any] | None = None

    async def rpc(
        self, op: str, tool: str = "", args: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        self.calls.append((op, tool, args or {}))
        if op == "schema":
            return {
                "ok": True,
                "data": [
                    {"name": n, "description": n, "inputSchema": {"type": "object"}}
                    for n in REMOTE_TOOLS
                ],
            }
        if op == "call":
            data = self.payload or {"tool": tool, "acwr": 1.1}
            return {"ok": True, "data": data}
        return {"ok": False, "error": "unexpected op"}

    def tool_calls(self) -> list[str]:
        return [tool for op, tool, _ in self.calls if op == "call"]


def _token(
    key: Any = _KEY,
    aud: str = AUD,
    iss: str = f"https://{TEAM}",
    exp_in: int = 300,
) -> str:
    now = int(time.time())
    claims = {"aud": aud, "iss": iss, "sub": "owner", "iat": now, "exp": now + exp_in}
    return jwt.encode(claims, key, algorithm="RS256")


def _settings() -> RemoteSettings:
    return RemoteSettings(public_host=HOST, team_domain=TEAM, access_aud=AUD)


@pytest.fixture
def worker() -> FakeWorker:
    return FakeWorker()


@pytest.fixture
def client(worker: FakeWorker) -> Iterator[TestClient]:
    app = create_remote_app(_settings(), worker, jwks=_FakeJwks())  # type: ignore[arg-type]
    with TestClient(app, base_url=f"https://{HOST}") as c:
        yield c


def _post(
    client: TestClient,
    body: dict[str, Any],
    token: str | None = None,
    host: str = HOST,
    session_id: str | None = None,
) -> Any:
    headers = {
        "accept": "application/json, text/event-stream",
        "content-type": "application/json",
        "host": host,
        "mcp-protocol-version": PROTOCOL,
    }
    if token is not None:
        headers["cf-access-jwt-assertion"] = token
    if session_id:
        headers["mcp-session-id"] = session_id
    return client.post("/mcp", json=body, headers=headers)


_INIT = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": PROTOCOL,
        "capabilities": {},
        "clientInfo": {"name": "test", "version": "0"},
    },
}


def _session(client: TestClient) -> str:
    r = _post(client, _INIT, _token())
    assert r.status_code == 200
    sid: str = r.headers["mcp-session-id"]
    _post(
        client,
        {"jsonrpc": "2.0", "method": "notifications/initialized"},
        _token(),
        session_id=sid,
    )
    return sid


def _result(response: Any) -> dict[str, Any]:
    """The JSON-RPC result from an SSE or JSON response body."""
    text = response.text
    for line in text.splitlines():
        if line.startswith("data:"):
            text = line[len("data:") :].strip()
            break
    payload: dict[str, Any] = json.loads(text)
    result: dict[str, Any] = payload["result"]
    return result


@pytest.mark.unit
class TestRemoteSettings:
    def test_startup_fails_without_auth_config(self) -> None:
        with pytest.raises(RemoteConfigError, match="GARMIN_REMOTE_ACCESS_AUD"):
            RemoteSettings.from_env(
                {
                    "GARMIN_REMOTE_PUBLIC_HOST": HOST,
                    "GARMIN_REMOTE_ACCESS_TEAM_DOMAIN": TEAM,
                }
            )

    def test_startup_fails_without_data_dir(self) -> None:
        with pytest.raises(RemoteConfigError, match="GARMIN_DATA_DIR"):
            RemoteSettings.from_env(
                {
                    "GARMIN_REMOTE_PUBLIC_HOST": HOST,
                    "GARMIN_REMOTE_ACCESS_TEAM_DOMAIN": TEAM,
                    "GARMIN_REMOTE_ACCESS_AUD": AUD,
                }
            )

    def test_from_env_reads_all_values(self) -> None:
        s = RemoteSettings.from_env(
            {
                "GARMIN_REMOTE_PUBLIC_HOST": HOST,
                "GARMIN_REMOTE_ACCESS_TEAM_DOMAIN": TEAM,
                "GARMIN_REMOTE_ACCESS_AUD": AUD,
                "GARMIN_REMOTE_PORT": "9001",
                "GARMIN_DATA_DIR": "/srv/garmin/data",
            }
        )
        assert (s.public_host, s.team_domain, s.access_aud, s.port) == (
            HOST,
            TEAM,
            AUD,
            9001,
        )

    def test_rejects_non_loopback_bind(self) -> None:
        with pytest.raises(ValueError, match="loopback"):
            RemoteSettings(
                public_host=HOST, team_domain=TEAM, access_aud=AUD, bind_host="0.0.0.0"
            )

    def test_worker_scope_constants_match_worker(self) -> None:
        import garmin_mcp.worker as worker

        assert remote_server.WORKER_SCOPE_ENV == worker.SCOPE_ENV
        assert remote_server.WORKER_REMOTE_SCOPE == worker.REMOTE_SCOPE


@pytest.mark.integration
class TestRemoteAuth:
    def test_unauthenticated_request_401(
        self, client: TestClient, worker: FakeWorker
    ) -> None:
        r = _post(client, _INIT)
        assert r.status_code == 401
        assert worker.calls == []

    @pytest.mark.parametrize(
        "token",
        [
            "garbage",
            _token(aud="other-app"),
            _token(iss="https://evil.example"),
            _token(key=_OTHER_KEY),
            _token(exp_in=-10),
        ],
        ids=["garbage", "wrong-aud", "wrong-iss", "wrong-key", "expired"],
    )
    def test_invalid_token_401(
        self, client: TestClient, worker: FakeWorker, token: str
    ) -> None:
        r = _post(client, _INIT, token)
        assert r.status_code == 401
        assert worker.calls == []

    def test_wrong_host_rejected(self, client: TestClient, worker: FakeWorker) -> None:
        r = _post(client, _INIT, _token(), host="attacker.example")
        assert r.status_code == 421
        assert worker.calls == []

    def test_valid_token_initializes(self, client: TestClient) -> None:
        r = _post(client, _INIT, _token())
        assert r.status_code == 200
        assert r.headers.get("mcp-session-id")


@pytest.mark.integration
class TestRemoteTools:
    def test_list_tools_only_remote(self, client: TestClient) -> None:
        sid = _session(client)
        r = _post(
            client,
            {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
            _token(),
            session_id=sid,
        )
        names = [t["name"] for t in _result(r)["tools"]]
        assert names == REMOTE_TOOLS
        assert "reload_server" not in names
        assert "get_server_info" not in names

    @pytest.mark.parametrize("name", ["reload_server", "export", "get_server_info"])
    def test_call_non_remote_tool_rejected(
        self, client: TestClient, worker: FakeWorker, name: str
    ) -> None:
        sid = _session(client)
        r = _post(
            client,
            {
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {"name": name, "arguments": {}},
            },
            _token(),
            session_id=sid,
        )
        result = _result(r)
        assert result["isError"] is True
        assert "not available remotely" in result["content"][0]["text"]
        assert worker.tool_calls() == []

    def test_call_remote_tool_dispatches(
        self, client: TestClient, worker: FakeWorker
    ) -> None:
        sid = _session(client)
        r = _post(
            client,
            {
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {"name": "get_acwr", "arguments": {"date": "2026-12-01"}},
            },
            _token(),
            session_id=sid,
        )
        result = _result(r)
        assert result.get("isError") in (False, None)
        assert json.loads(result["content"][0]["text"])["acwr"] == 1.1
        assert worker.tool_calls() == ["get_acwr"]

    def test_remote_tool_error_sets_is_error_and_audits_type(
        self,
        client: TestClient,
        worker: FakeWorker,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        """The client sees isError; the audit gets the error's type, not its text."""
        worker.payload = {
            "error": "no column secret_value",
            "error_type": "BinderException",
        }
        sid = _session(client)
        with caplog.at_level(logging.INFO, logger="garmin_mcp.remote.audit"):
            r = _post(
                client,
                {
                    "jsonrpc": "2.0",
                    "id": 5,
                    "method": "tools/call",
                    "params": {"name": "get_acwr", "arguments": {}},
                },
                _token(),
                session_id=sid,
            )
        result = _result(r)
        assert result["isError"] is True
        assert "secret_value" in result["content"][0]["text"]
        message = next(
            rec.getMessage()
            for rec in caplog.records
            if rec.name == "garmin_mcp.remote.audit"
        )
        assert json.loads(message)["outcome"] == "tool_error"
        assert json.loads(message)["error_type"] == "BinderException"
        assert "secret_value" not in message


@pytest.mark.unit
class TestAudit:
    def test_audit_log_records_call_without_values(
        self, caplog: pytest.LogCaptureFixture
    ) -> None:
        with caplog.at_level(logging.INFO, logger="garmin_mcp.remote.audit"):
            remote_server._audit("get_acwr", {"date": "2026-12-01"}, "ok")
        records = [r for r in caplog.records if r.name == "garmin_mcp.remote.audit"]
        assert len(records) == 1
        line = json.loads(records[0].getMessage())
        assert line["tool"] == "get_acwr"
        assert line["arg_keys"] == ["date"]
        assert line["outcome"] == "ok"
        assert "2026-12-01" not in records[0].getMessage()
