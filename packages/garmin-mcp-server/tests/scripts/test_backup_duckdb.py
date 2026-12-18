"""Tests for the DuckDB snapshot script (#1708)."""

from __future__ import annotations

import datetime as dt
from pathlib import Path

import duckdb
import pytest

from garmin_mcp.scripts import backup_duckdb
from garmin_mcp.scripts.backup_duckdb import backup, main, prune

TODAY = dt.date(2026, 12, 18)


@pytest.fixture
def src_db(tmp_path: Path) -> Path:
    path = tmp_path / "data" / "garmin_performance.duckdb"
    path.parent.mkdir()
    conn = duckdb.connect(str(path))
    conn.execute("CREATE TABLE activities AS SELECT range AS id FROM range(3)")
    conn.execute("CREATE SCHEMA plan")
    conn.execute("CREATE TABLE plan.blocks (name VARCHAR)")
    conn.execute("INSERT INTO plan.blocks VALUES ('base')")
    conn.close()
    return path


@pytest.mark.unit
def test_backup_creates_dated_copy(src_db: Path, tmp_path: Path) -> None:
    dest = tmp_path / "backups"
    target = backup(src_db, dest, today=TODAY)

    assert target == dest / "2026-12-18" / "garmin_performance.duckdb"
    conn = duckdb.connect(str(target), read_only=True)
    assert conn.execute("SELECT count(*) FROM activities").fetchone() == (3,)
    assert conn.execute("SELECT name FROM plan.blocks").fetchall() == [("base",)]
    conn.close()
    assert not list((dest / "2026-12-18").glob(".*partial"))


@pytest.mark.unit
def test_backup_same_day_overwrites(src_db: Path, tmp_path: Path) -> None:
    dest = tmp_path / "backups"
    backup(src_db, dest, today=TODAY)
    target = backup(src_db, dest, today=TODAY)
    assert target.is_file()
    assert [p.name for p in dest.iterdir()] == ["2026-12-18"]


@pytest.mark.unit
def test_backup_missing_db_raises(tmp_path: Path) -> None:
    dest = tmp_path / "backups"
    with pytest.raises(FileNotFoundError):
        backup(tmp_path / "nope.duckdb", dest, today=TODAY)
    assert not dest.exists()


@pytest.mark.unit
def test_backup_count_mismatch_removes_partial(
    src_db: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = backup_duckdb._table_counts

    def fake(conn, catalog):
        counts = real(conn, catalog)
        return {k: v + 1 for k, v in counts.items()} if catalog == "bk" else counts

    monkeypatch.setattr(backup_duckdb, "_table_counts", fake)
    dest = tmp_path / "backups"
    with pytest.raises(RuntimeError):
        backup(src_db, dest, today=TODAY)
    assert not (dest / "2026-12-18").exists()


@pytest.mark.unit
def test_prune_keeps_latest_n(tmp_path: Path) -> None:
    days = [TODAY - dt.timedelta(days=i) for i in range(16)]
    for d in days:
        (tmp_path / d.isoformat()).mkdir()

    removed = prune(tmp_path, keep=14)

    assert sorted(p.name for p in removed) == sorted(d.isoformat() for d in days[-2:])
    assert len(list(tmp_path.iterdir())) == 14


@pytest.mark.unit
def test_prune_ignores_foreign_dirs(tmp_path: Path) -> None:
    (tmp_path / "notes").mkdir()
    (tmp_path / "2026-12-01").mkdir()
    (tmp_path / "2026-12-02").mkdir()

    prune(tmp_path, keep=1)

    assert sorted(p.name for p in tmp_path.iterdir()) == ["2026-12-02", "notes"]


@pytest.mark.unit
def test_prune_rejects_keep_zero(tmp_path: Path) -> None:
    with pytest.raises(ValueError):
        prune(tmp_path, keep=0)


@pytest.mark.unit
def test_main_missing_db_returns_1(tmp_path: Path) -> None:
    assert (
        main(["--db", str(tmp_path / "nope.duckdb"), "--dest", str(tmp_path / "b")])
        == 1
    )
