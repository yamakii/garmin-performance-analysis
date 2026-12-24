"""The warm read-only instance must not change what a test can observe."""

from __future__ import annotations

import shutil
from collections.abc import Iterator
from pathlib import Path

import duckdb
import pytest

from tests.support.duckdb_reuse import ReadOnlyReuse


@pytest.fixture
def reuse(reuse_read_only_duckdb: None) -> Iterator[ReadOnlyReuse]:
    # ``_real`` skips the suite-wide wrapper, which is a ReadOnlyReuse as well.
    helper = ReadOnlyReuse(duckdb.connect.__self__._real)  # type: ignore[attr-defined]
    yield helper
    helper.close()


def _write(reuse: ReadOnlyReuse, path: Path, sql: str) -> None:
    with reuse.connect(str(path)) as conn:
        conn.execute(sql)


def _value(reuse: ReadOnlyReuse, path: Path) -> object:
    with reuse.connect(str(path), read_only=True) as conn:
        row = conn.execute("SELECT max(x) FROM t").fetchone()
    assert row is not None
    return row[0]


@pytest.mark.integration
def test_read_only_open_still_refuses_writes(
    reuse: ReadOnlyReuse, tmp_path: Path
) -> None:
    path = tmp_path / "a.duckdb"
    _write(reuse, path, "CREATE TABLE t AS SELECT 1 AS x")
    assert _value(reuse, path) == 1

    with (
        reuse.connect(str(path), read_only=True) as conn,
        pytest.raises(duckdb.InvalidInputException, match="read-only"),
    ):
        conn.execute("INSERT INTO t VALUES (2)")


@pytest.mark.integration
def test_read_after_write_sees_the_write(reuse: ReadOnlyReuse, tmp_path: Path) -> None:
    path = tmp_path / "a.duckdb"
    _write(reuse, path, "CREATE TABLE t AS SELECT 1 AS x")
    assert _value(reuse, path) == 1
    _write(reuse, path, "INSERT INTO t VALUES (2)")
    assert _value(reuse, path) == 2


@pytest.mark.integration
def test_replaced_file_is_opened_afresh(reuse: ReadOnlyReuse, tmp_path: Path) -> None:
    path, other = tmp_path / "a.duckdb", tmp_path / "b.duckdb"
    _write(reuse, path, "CREATE TABLE t AS SELECT 1 AS x")
    _write(reuse, other, "CREATE TABLE t AS SELECT 7 AS x")
    assert _value(reuse, path) == 1
    shutil.copy2(other, path)
    assert _value(reuse, path) == 7


@pytest.mark.integration
def test_leaked_reader_still_blocks_a_writer(
    reuse: ReadOnlyReuse, tmp_path: Path
) -> None:
    path = tmp_path / "a.duckdb"
    _write(reuse, path, "CREATE TABLE t AS SELECT 1 AS x")
    leaked = reuse.connect(str(path), read_only=True)
    try:
        with pytest.raises(duckdb.ConnectionException, match="different configuration"):
            reuse.connect(str(path))
    finally:
        leaked.close()


@pytest.mark.integration
def test_consecutive_reads_share_one_instance(
    reuse: ReadOnlyReuse, tmp_path: Path
) -> None:
    """The point of the helper: the warm instance is really found again."""
    path = tmp_path / "a.duckdb"
    _write(reuse, path, "CREATE TABLE t AS SELECT 1 AS x")
    first = reuse.connect(str(path), read_only=True)
    first.execute("SET GLOBAL threads = 1")
    first.close()  # an instance setting survives only while the instance does

    with reuse.connect(str(path), read_only=True) as second:
        row = second.execute("SELECT current_setting('threads')").fetchone()
    assert row == (1,)
