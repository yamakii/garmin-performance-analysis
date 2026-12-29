"""Auto-backup a real production DuckDB before pending migrations apply.

Guards against destructive migration changes by copying the live database
to a timestamped backup file before the migration runner mutates it. Only
real production databases (located directly under ``get_database_dir()``)
with pending migrations are backed up; in-memory / temp / fresh /
up-to-date databases are skipped to avoid noise in tests and init churn.
"""

import logging
import re
import shutil
from datetime import datetime
from pathlib import Path

import duckdb

from garmin_mcp.database.connection import (
    get_connection,
    get_write_connection,
    is_memory_db_path,
)
from garmin_mcp.database.migrations.registry import MIGRATIONS
from garmin_mcp.utils.paths import get_database_dir

logger = logging.getLogger(__name__)

_KEEP_GENERATIONS = 2

# Every WAL name DuckDB itself uses (checked against the 2.0.1 binary).
_WAL_SUFFIXES = (".wal", ".wal.checkpoint", ".wal.recovery")


def _read_current_version(db_path: str | Path) -> int:
    """Read max(version) from schema_version via a read-only connection.

    A missing schema_version table (fresh DB) yields a CatalogException,
    which we treat as version 0. This deliberately avoids any write or
    table-creation side effect on the database.
    """
    try:
        with get_connection(db_path) as conn:
            result = conn.execute(
                "SELECT COALESCE(MAX(version), 0) FROM schema_version"
            ).fetchone()
            assert result is not None
            return int(result[0])
    except duckdb.CatalogException:
        return 0


def _wal_files(db_path: Path) -> list[Path]:
    """DuckDB's write-ahead log files next to ``db_path``.

    Normally at most ``<db>.wal``; a process that died during a checkpoint also
    leaves ``<db>.wal.checkpoint`` or ``<db>.wal.recovery``. Any other name, such
    as a ``<db>.wal.old`` set aside by hand, is not DuckDB's: it would never fold
    into the copy.
    """
    names = [db_path.with_name(db_path.name + suffix) for suffix in _WAL_SUFFIXES]
    return [wal for wal in names if wal.exists()]


def _copy_database(src: Path, dst: Path) -> None:
    """Copy ``src`` to the single file ``dst``, including writes still in its WAL.

    A process that died without a clean close leaves its last writes in the WAL,
    not in the database file. The WAL is copied too and folded into the copy, so
    ``src`` is never written to and restoring stays a one-file copy. Raises, with
    nothing left at ``dst``, if any part fails.
    """
    try:
        # The open read connection keeps writers in other processes out. The
        # database file is copied last: closing any handle on it releases this
        # process's POSIX lock.
        with get_connection(src):
            for wal in _wal_files(src):
                shutil.copy2(wal, dst.with_name(dst.name + wal.name[len(src.name) :]))
            shutil.copy2(src, dst)
        if _wal_files(dst):
            with get_write_connection(dst) as conn:
                conn.execute("CHECKPOINT")
            if left := _wal_files(dst):
                raise RuntimeError(f"WAL not folded into the backup: {left}")
    except BaseException:
        for partial in [dst, *_wal_files(dst)]:
            partial.unlink(missing_ok=True)
        raise


def _prune_old_backups(new_backup: Path, stem: str) -> None:
    """Delete older automatic backups, keeping ``_KEEP_GENERATIONS`` in total.

    Only names this module generates (``<stem>_backup_YYYYMMDD_HHMMSS``) are
    counted or deleted: a hand-named copy such as ``<stem>_backup_pre830`` was
    kept on purpose, and its name says nothing about its age. ``new_backup`` is
    always kept, whatever the other names sort like. Prune failures are logged
    and swallowed (non-fatal).
    """
    dated_name = re.compile(rf"{re.escape(stem)}_backup_\d{{8}}_\d{{6}}\.duckdb")
    older = sorted(
        p
        for p in new_backup.parent.iterdir()
        if p != new_backup and dated_name.fullmatch(p.name)
    )
    for stale in older[: -(_KEEP_GENERATIONS - 1)]:
        try:
            stale.unlink()
        except OSError as e:
            logger.warning("Failed to prune old backup %s: %s", stale, e)


def backup_if_pending(db_path: str | Path) -> Path | None:
    """Back up a real production DuckDB before pending migrations apply.

    Returns the backup Path, or None if skipped (memory / temp / fresh /
    already up-to-date). Raises RuntimeError if the backup copy fails.
    """
    # 1. In-memory DB (":memory:" or a named ":memory:<name>") has nothing
    #    to back up.
    if is_memory_db_path(db_path):
        return None

    path = Path(db_path)

    # 2. Only back up an existing, non-empty file.
    if not path.is_file() or path.stat().st_size == 0:
        return None

    # 3. Only back up the real production DB (directly under the data dir).
    #    This excludes pytest tmp paths and explicit temp paths.
    parent = path.resolve().parent
    if parent != get_database_dir().resolve():
        return None

    # 4. Only back up when there are pending migrations on an existing DB.
    current = _read_current_version(path)
    max_version = max(v for v, _, _ in MIGRATIONS)
    if not (0 < current < max_version):
        return None

    # 5. Create the backup copy (failure is fatal -> RuntimeError).
    stem = path.stem
    dst = parent / f"{stem}_backup_{datetime.now():%Y%m%d_%H%M%S}.duckdb"
    try:
        _copy_database(path, dst)
    except Exception as e:  # noqa: BLE001 - re-raised as RuntimeError below
        raise RuntimeError(f"Migration backup failed for {db_path}: {e}") from e

    logger.info("Created migration backup: %s", dst)

    # 6. Prune older automatic backups.
    _prune_old_backups(dst, stem)

    # 7. Return the backup path.
    return dst
