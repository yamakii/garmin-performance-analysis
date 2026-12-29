"""Tests for backup_if_pending (auto-backup before pending migrations)."""

import shutil
import subprocess
import sys
from pathlib import Path

import duckdb
import pytest

from garmin_mcp.database.migrations.backup import backup_if_pending
from garmin_mcp.database.migrations.registry import MIGRATIONS
from garmin_mcp.database.migrations.runner import ensure_schema_current

_MAX_VERSION = max(v for v, _, _ in MIGRATIONS)


def _seed_db(db_path: Path, version: int) -> None:
    """Create a DuckDB file with schema_version seeded up to ``version``.

    If ``version`` is 0, the schema_version table is left absent so the DB
    looks like a fresh, pre-migration database.
    """
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = duckdb.connect(str(db_path))
    conn.execute(
        "CREATE TABLE activities "
        "(activity_id BIGINT PRIMARY KEY, activity_date DATE)"
    )
    if version > 0:
        conn.execute(
            "CREATE TABLE schema_version ("
            "version INTEGER PRIMARY KEY, name TEXT NOT NULL, "
            "applied_at TIMESTAMP DEFAULT current_timestamp)"
        )
        for v in range(1, version + 1):
            conn.execute(
                "INSERT INTO schema_version (version, name) VALUES (?, ?)",
                [v, f"migration_{v}"],
            )
    conn.close()


def _production_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Point GARMIN_DATA_DIR at tmp_path and return the production DB path."""
    monkeypatch.setenv("GARMIN_DATA_DIR", str(tmp_path))
    return tmp_path / "database" / "garmin_performance.duckdb"


@pytest.mark.unit
def test_backup_skips_memory() -> None:
    """`:memory:` returns None and creates no file."""
    assert backup_if_pending(":memory:") is None


@pytest.mark.unit
def test_backup_skips_temp_path(tmp_path: Path) -> None:
    """A DB outside the data dir (plain tmp path) is skipped."""
    db_path = tmp_path / "scratch.duckdb"
    _seed_db(db_path, version=1)

    assert backup_if_pending(db_path) is None
    assert list(tmp_path.glob("*_backup_*.duckdb")) == []


@pytest.mark.unit
def test_backup_skips_fresh_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A fresh DB (no schema_version / version 0) is skipped."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=0)

    assert backup_if_pending(db_path) is None
    assert list(db_path.parent.glob("*_backup_*.duckdb")) == []


@pytest.mark.unit
def test_backup_skips_when_up_to_date(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A DB already at max registry version is skipped (no pending)."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=_MAX_VERSION)

    assert backup_if_pending(db_path) is None
    assert list(db_path.parent.glob("*_backup_*.duckdb")) == []


@pytest.mark.integration
def test_backup_creates_when_pending(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A production DB with pending migrations gets a backup copy."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=1)
    assert _MAX_VERSION > 1  # sanity: pending migrations exist

    result = backup_if_pending(db_path)

    assert result is not None
    assert isinstance(result, Path)
    assert result.exists()
    backups = list(db_path.parent.glob("*_backup_*.duckdb"))
    assert len(backups) == 1
    assert backups[0] == result


@pytest.mark.integration
def test_backup_prunes_to_two(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """With 3 existing backups, firing keeps only the newest two."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=1)

    db_dir = db_path.parent
    stem = db_path.stem
    old_backups = [
        db_dir / f"{stem}_backup_20200101_00000{i}.duckdb" for i in range(1, 4)
    ]
    for b in old_backups:
        b.write_bytes(b"old")

    result = backup_if_pending(db_path)
    assert result is not None

    remaining = sorted(db_dir.glob(f"{stem}_backup_*.duckdb"))
    assert len(remaining) == 2
    # The newest backup (just created) must survive.
    assert result in remaining
    # The two oldest of the original three must be pruned.
    assert old_backups[0] not in remaining
    assert old_backups[1] not in remaining


def _hand_named_backups(db_path: Path) -> list[Path]:
    """Two copies the owner named by hand; both sort after any dated name."""
    copies = [
        db_path.parent / f"{db_path.stem}_backup_{label}.duckdb"
        for label in ("pre830_20200101", "pre875_20200102")
    ]
    for copy in copies:
        copy.write_bytes(b"by hand")
    return copies


@pytest.mark.integration
def test_backup_survives_hand_named_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Hand-named copies neither push out the new backup nor get deleted."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=1)
    by_hand = _hand_named_backups(db_path)

    result = backup_if_pending(db_path)

    assert result is not None
    assert result.exists()
    assert all(copy.exists() for copy in by_hand)


@pytest.mark.integration
def test_prune_counts_only_dated_names(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Two dated backups are kept, on top of the hand-named copies."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=1)
    by_hand = _hand_named_backups(db_path)
    dated = [
        db_path.parent / f"{db_path.stem}_backup_20200101_00000{i}.duckdb"
        for i in range(1, 4)
    ]
    for backup in dated:
        backup.write_bytes(b"old")

    result = backup_if_pending(db_path)

    assert result is not None
    remaining = set(db_path.parent.glob("*_backup_*.duckdb"))
    assert remaining == {result, dated[-1], *by_hand}


@pytest.mark.integration
def test_new_backup_survives_later_dated_names(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A clock that jumped back must not make the new backup the oldest one."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=1)
    for day in ("01", "02"):
        later = db_path.parent / f"{db_path.stem}_backup_299901{day}_000000.duckdb"
        later.write_bytes(b"later")

    result = backup_if_pending(db_path)

    assert result is not None
    assert result.exists()


@pytest.mark.integration
def test_startup_migration_leaves_a_restorable_backup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """After a crash and a startup migration, copying the backup back undoes it."""

    def _drop_activities(conn: duckdb.DuckDBPyConnection) -> None:
        conn.execute("DROP TABLE activities")

    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=_MAX_VERSION)
    with duckdb.connect(str(db_path)) as conn:
        conn.execute("INSERT INTO activities VALUES (1, '2020-01-01')")
    _crash_after_writing(db_path)
    _hand_named_backups(db_path)
    migrations = [(_MAX_VERSION + 1, "drop_activities", _drop_activities)]
    for module in ("registry", "backup"):
        monkeypatch.setattr(
            f"garmin_mcp.database.migrations.{module}.MIGRATIONS", migrations
        )

    assert ensure_schema_current(db_path) == ["drop_activities"]

    with duckdb.connect(str(db_path), read_only=True) as conn:
        assert ("activities",) not in conn.execute("SHOW TABLES").fetchall()
    [backup] = db_path.parent.glob("*_backup_2[0-9]*.duckdb")
    shutil.copy2(backup, db_path)
    with duckdb.connect(str(db_path), read_only=True) as conn:
        version = conn.execute("SELECT MAX(version) FROM schema_version").fetchone()
        rows = conn.execute("SELECT activity_id FROM activities").fetchall()
    assert version == (_MAX_VERSION,)
    assert rows == [(1,), (2,)]


def _crash_after_writing(db_path: Path) -> None:
    """Commit a row in a process that dies without closing the database."""
    script = (
        "import os, sys, duckdb\n"
        "conn = duckdb.connect(sys.argv[1])\n"
        "conn.execute(\"INSERT INTO activities VALUES (2, '2020-01-02')\")\n"
        "os._exit(0)\n"
    )
    subprocess.run([sys.executable, "-c", script, str(db_path)], check=True)
    assert db_path.with_name(f"{db_path.name}.wal").exists()  # sanity


@pytest.mark.integration
def test_backup_includes_writes_left_by_a_crash(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The last writes are in the one backup file; the live files stay as they were."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=1)
    _crash_after_writing(db_path)
    live = {p: p.read_bytes() for p in db_path.parent.iterdir()}

    result = backup_if_pending(db_path)

    assert result is not None
    assert {p: p.read_bytes() for p in live} == live
    assert set(db_path.parent.iterdir()) == {*live, result}
    with duckdb.connect(str(result), read_only=True) as conn:
        rows = conn.execute("SELECT activity_id FROM activities").fetchall()
    assert rows == [(2,)]


@pytest.mark.integration
@pytest.mark.parametrize("crashed", [False, True])
def test_startup_migration_ignores_a_wal_set_aside_by_hand(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, crashed: bool
) -> None:
    """An old WAL renamed next to the DB is neither copied, deleted nor in the way."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=_MAX_VERSION)
    if crashed:
        _crash_after_writing(db_path)
    set_aside = [
        db_path.with_name(f"{db_path.name}.wal{suffix}")
        for suffix in (".old", "_20200101", ".checkpoint.old")
    ]
    for old in set_aside:
        old.write_bytes(b"old wal")
    migrations = [(_MAX_VERSION + 1, "noop", lambda conn: None)]
    for module in ("registry", "backup"):
        monkeypatch.setattr(
            f"garmin_mcp.database.migrations.{module}.MIGRATIONS", migrations
        )

    assert ensure_schema_current(db_path) == ["noop"]

    assert [old.read_bytes() for old in set_aside] == [b"old wal"] * 3
    [backup] = db_path.parent.glob("*_backup_*")
    with duckdb.connect(str(backup), read_only=True) as conn:
        rows = conn.execute("SELECT activity_id FROM activities").fetchall()
    assert rows == ([(2,)] if crashed else [])


@pytest.mark.integration
def test_backup_leaves_nothing_when_the_wal_cannot_be_folded(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A backup without the last writes is an error, not a silent partial copy."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=1)
    _crash_after_writing(db_path)
    before = set(db_path.parent.iterdir())

    def _raiser(*args: object, **kwargs: object) -> None:
        raise duckdb.IOException("disk full")

    monkeypatch.setattr(
        "garmin_mcp.database.migrations.backup.get_write_connection", _raiser
    )

    with pytest.raises(RuntimeError, match="Migration backup failed"):
        backup_if_pending(db_path)
    assert set(db_path.parent.iterdir()) == before


@pytest.mark.unit
def test_backup_raises_on_copy_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A shutil.copy2 failure propagates as RuntimeError."""
    db_path = _production_db(tmp_path, monkeypatch)
    _seed_db(db_path, version=1)

    def _raiser(*args: object, **kwargs: object) -> None:
        raise OSError("disk full")

    monkeypatch.setattr(shutil, "copy2", _raiser)

    with pytest.raises(RuntimeError, match="Migration backup failed"):
        backup_if_pending(db_path)
