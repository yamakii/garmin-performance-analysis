"""Pytest configuration and fixtures for test data.

Shared fixtures for all tests. Specialized fixtures live in:
- tests/database/conftest.py (DuckDB sample data)
- tests/handlers/conftest.py (Handler mock fixtures)

Layout (#1068): ``tests/`` mirrors ``src/garmin_mcp/`` — one directory per
src package, every directory a package, file names describe the subject.
The unit / integration distinction is carried by markers, not directories.
"""

# Cap BLAS/OpenMP thread pools BEFORE any module (numpy/scipy/duckdb) is
# imported. Under the sandbox cgroup (pids.max=512) combined with pytest-xdist
# `-n 4`, OpenBLAS/OpenMP auto-spawning one thread per core exhausts the pid
# quota and raises `RuntimeError: can't start new thread` /
# `OpenBLAS blas_thread_init: pthread_create failed`. These env vars are only
# honored if set before the numeric library is first imported, so this must
# stay at the very top of the earliest-loaded conftest. `setdefault` keeps any
# externally provided override (e.g. CI env) intact. See issue #740.
import os

for _thread_env_var in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_thread_env_var, "1")

import json
import shutil
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import duckdb
import pytest

from tests.generate_verification_db import generate_verification_db
from tests.support.duckdb_reuse import ReadOnlyReuse
from tests.support.schema import init_memory_schema, init_schema


@pytest.fixture(scope="session")
def _verification_db_template(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Generate the verification DB once per session (per xdist worker).

    Uses generate_verification_db() to create the DB via the production code
    path. Every test copies the template (``verification_db_path``), so the
    template itself is never mutated (#1062).
    """
    tmp_dir = tmp_path_factory.mktemp("verification_db_template")
    db_path = tmp_dir / "verification.duckdb"
    generate_verification_db(output_path=db_path)
    return db_path


@pytest.fixture
def verification_db_path(_verification_db_template: Path, tmp_path: Path) -> Path:
    """Provide an isolated copy of the verification DB for each test."""
    dest = tmp_path / "verification.duckdb"
    shutil.copy2(_verification_db_template, dest)
    return dest


@pytest.fixture(autouse=True)
def isolate_data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Redirect GARMIN_DATA_DIR to tmp_path to prevent real directory creation."""
    monkeypatch.setenv("GARMIN_DATA_DIR", str(tmp_path / "data"))


@pytest.fixture(autouse=True)
def block_garmin_login(
    request: pytest.FixtureRequest, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Make an unmocked Garmin client fail fast instead of reaching the API.

    The host loads real credentials via direnv, so a test that forgets to mock
    a fetcher would log in and call Garmin (and the ingest throttles sleep 1 s
    per day between calls). Without credentials ``get_garmin_client`` raises
    ``ValueError`` immediately. ``garmin_api`` tests keep the real environment.
    """
    if request.node.get_closest_marker("garmin_api"):
        return
    monkeypatch.delenv("GARMIN_EMAIL", raising=False)
    monkeypatch.delenv("GARMIN_PASSWORD", raising=False)
    monkeypatch.setenv("GARMINTOKENS", str(tmp_path / "no-garth"))


# ---------------------------------------------------------------------------
# DuckDB fixtures (#1062). One schema template per process, copied per test;
# schema-verification tests use a named in-memory database instead.
# ---------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def reuse_read_only_duckdb(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Consecutive read-only opens of one file share a DuckDB instance."""
    reuse = ReadOnlyReuse(duckdb.connect)
    monkeypatch.setattr(duckdb, "connect", reuse.connect)
    yield
    reuse.close()


@pytest.fixture
def initialized_db_path(tmp_path: Path) -> Path:
    """Function-scoped DuckDB file with the full schema (template copy, ~ms).

    Equivalent to ``GarminDBWriter(db_path)`` on a fresh path, without the DDL.
    """
    return init_schema(tmp_path / "test.duckdb")


@pytest.fixture
def reader_db_path(initialized_db_path: Path) -> Path:
    """Alias of ``initialized_db_path`` kept for the reader tests' wording."""
    return initialized_db_path


@pytest.fixture
def memory_db_path() -> Iterator[str]:
    """A named in-memory DuckDB (``:memory:<unique>``) for schema-only tests.

    DuckDB shares a named in-memory database between every connection in the
    process while at least one connection is open; this fixture holds that
    anchor for the test's lifetime, so ``GarminDBWriter`` / readers / the
    migration runner can open and close their own connections on the name.
    """
    name = f":memory:t{uuid.uuid4().hex}"
    anchor = duckdb.connect(name)
    try:
        yield name
    finally:
        anchor.close()


@pytest.fixture
def initialized_memory_db_path(memory_db_path: str) -> str:
    """An in-memory DuckDB with the full schema, for tests that open it a lot.

    For property tests that make hundreds of tool calls: an open costs ~0.01 ms
    instead of the ~15 ms of a file whose reads and writes alternate. Read-only
    opens are not enforced in memory, so keep at least one test of the same
    path on ``initialized_db_path``.
    """
    init_memory_schema(memory_db_path)
    return memory_db_path


@pytest.fixture
def fixture_base_path() -> Path:
    """Return the base path for test fixtures.

    Returns:
        Path to tests/fixtures/data directory (matches get_data_base_dir() behavior).
    """
    return Path(__file__).parent / "fixtures" / "data"


@pytest.fixture
def dummy_activity_id() -> int:
    """Return the dummy activity ID used in test fixtures.

    Returns:
        Dummy activity ID: 12345678901
    """
    return 12345678901


@pytest.fixture(autouse=True)
def _no_live_weight_goal(monkeypatch: pytest.MonkeyPatch) -> None:
    """The weight sync asks Garmin for the goal: never the real one in a test."""

    def _refuse() -> None:
        raise RuntimeError("no Garmin in tests")

    monkeypatch.setattr(
        "garmin_mcp.ingest.weight_goal_ingest.get_garmin_client", _refuse
    )


@pytest.fixture
def temp_db_path(tmp_path: Path) -> Path:
    """Return a temporary DuckDB database path.

    Returns:
        Path to a temporary test.duckdb file.
    """
    return tmp_path / "test.duckdb"


@pytest.fixture
def write_json_file(tmp_path: Path):
    """Factory fixture to write JSON data to a temporary file.

    Usage:
        def test_something(write_json_file):
            path = write_json_file("splits.json", {"lapDTOs": [...]})
    """

    def _write(filename: str, data: Any) -> Path:
        filepath = tmp_path / filename
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        return filepath

    return _write


@pytest.fixture
def mock_reader_factory():
    """Factory fixture to create mock GarminDBReader instances.

    Usage:
        def test_something(mock_reader_factory):
            reader = mock_reader_factory({
                "get_splits_pace_hr": {"splits": [...]},
                "get_form_efficiency_summary": {"metrics": {}},
            })
            assert reader.get_splits_pace_hr(123) == {"splits": [...]}
    """

    def _create(method_returns: dict[str, Any] | None = None) -> MagicMock:
        reader = MagicMock()
        if method_returns:
            for method_name, return_value in method_returns.items():
                getattr(reader, method_name).return_value = return_value
        return reader

    return _create
