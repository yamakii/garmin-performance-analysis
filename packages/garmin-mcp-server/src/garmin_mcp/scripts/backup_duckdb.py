"""Daily snapshot of the DuckDB database, kept outside the data directory (#1708).

The DuckDB file and ``data/`` are not in git, and the coach reviews stored in the
database cannot be regenerated. The guard hook that stops ``rm`` on them only
matches command text, so ``uv run python -c 'shutil.rmtree(...)'`` or ``sh -c``
pass it. A snapshot taken by the environment (launchd / cron) is the protection
that does not depend on what a command looks like.

Each run copies the database with ``COPY FROM DATABASE`` from a read-only
attach, checks that every table has the same row count in the copy, and keeps
the newest ``--keep`` snapshots. The read-only attach takes DuckDB's shared file
lock: other readers carry on, but no process can open a write connection while
the copy runs, and the backup cannot start while one is open. It retries the
attach a few times for that reason; schedule it when nothing ingests. Snapshots go to ``$GARMIN_BACKUP_DIR`` (default ``~/garmin-backups``),
deliberately outside ``GARMIN_DATA_DIR`` so deleting the data tree does not take
the backups with it.

Usage:
    uv run python -m garmin_mcp.scripts.backup_duckdb
    uv run python -m garmin_mcp.scripts.backup_duckdb --keep 30 --dest /Volumes/Backup/garmin

Restore: stop the MCP server and web app, move any
``garmin_performance.duckdb.wal`` next to the database aside (an old WAL would be
replayed onto the restored file), then copy
``<dest>/YYYY-MM-DD/garmin_performance.duckdb`` over the database file.
"""

from __future__ import annotations

import argparse
import datetime as dt
import logging
import os
import re
import shutil
import sys
import time
from collections.abc import Callable
from pathlib import Path

import duckdb

from garmin_mcp.database.connection import get_connection, get_db_path

logger = logging.getLogger(__name__)

DEFAULT_KEEP = 14
ATTACH_RETRIES = 3
ATTACH_BACKOFF_S = 5.0
_SNAPSHOT_DIR = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def default_backup_dir() -> Path:
    """``$GARMIN_BACKUP_DIR`` or ``~/garmin-backups``."""
    return Path(os.environ.get("GARMIN_BACKUP_DIR", "~/garmin-backups")).expanduser()


def _quote(path: Path) -> str:
    return "'" + str(path).replace("'", "''") + "'"


def _table_counts(conn, catalog: str) -> dict[str, int]:
    tables = conn.execute(
        "SELECT schema_name, table_name FROM duckdb_tables() WHERE database_name = ?",
        [catalog],
    ).fetchall()
    return {
        f"{schema}.{table}": conn.execute(
            f'SELECT count(*) FROM "{catalog}"."{schema}"."{table}"'
        ).fetchone()[0]
        for schema, table in tables
    }


def _attach_source(
    conn,
    db_path: Path,
    retries: int = ATTACH_RETRIES,
    backoff: float = ATTACH_BACKOFF_S,
    sleep: Callable[[float], None] = time.sleep,
) -> None:
    """ATTACH the source read-only, retrying while another process holds the write lock."""
    for attempt in range(retries + 1):
        try:
            conn.execute(f"ATTACH {_quote(db_path)} AS src (READ_ONLY)")
            return
        except duckdb.IOException as e:
            if "Could not set lock" not in str(e) or attempt == retries:
                raise
            delay = backoff * (attempt + 1)
            logger.warning("database is locked by a writer, retrying in %.0fs", delay)
            sleep(delay)


def backup(
    db_path: Path,
    dest_root: Path,
    keep: int = DEFAULT_KEEP,
    today: dt.date | None = None,
) -> Path:
    """Copy ``db_path`` to ``dest_root/YYYY-MM-DD/<name>`` and prune old snapshots.

    Raises FileNotFoundError when the database does not exist (nothing is
    created), and RuntimeError when the copy's row counts differ from the source
    (the incomplete copy is removed).
    """
    if not db_path.is_file():
        raise FileNotFoundError(f"database not found: {db_path}")

    day = (today or dt.date.today()).isoformat()
    snap_dir = dest_root / day
    target = snap_dir / db_path.name
    tmp = snap_dir / f".{db_path.name}.partial"
    snap_dir.mkdir(parents=True, exist_ok=True)
    tmp.unlink(missing_ok=True)

    try:
        # An in-memory connection attaches the source read-only and the copy
        # writable; the source file is never opened for writing.
        with get_connection(":memory:backup") as conn:
            _attach_source(conn, db_path)
            conn.execute(f"ATTACH {_quote(tmp)} AS bk")
            conn.execute("COPY FROM DATABASE src TO bk")
            src_counts = _table_counts(conn, "src")
            bk_counts = _table_counts(conn, "bk")
            conn.execute("DETACH bk")
            conn.execute("DETACH src")
        if src_counts != bk_counts:
            raise RuntimeError(
                f"backup row counts differ from source: {src_counts} != {bk_counts}"
            )
        tmp.replace(target)
    except BaseException:
        tmp.unlink(missing_ok=True)
        if not any(snap_dir.iterdir()):
            snap_dir.rmdir()
        raise

    prune(dest_root, keep)
    return target


def prune(dest_root: Path, keep: int) -> list[Path]:
    """Delete all but the newest ``keep`` ``YYYY-MM-DD`` snapshot directories.

    Directories with any other name are never touched.
    """
    if keep < 1:
        raise ValueError("keep must be at least 1")
    if not dest_root.is_dir():
        return []
    snapshots = sorted(
        p for p in dest_root.iterdir() if p.is_dir() and _SNAPSHOT_DIR.match(p.name)
    )
    removed = snapshots[:-keep]
    for path in removed:
        shutil.rmtree(path)
    return removed


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument(
        "--db", type=Path, default=None, help="database file (default: configured)"
    )
    parser.add_argument(
        "--dest",
        type=Path,
        default=None,
        help="backup root (default: $GARMIN_BACKUP_DIR or ~/garmin-backups)",
    )
    parser.add_argument(
        "--keep",
        type=int,
        default=DEFAULT_KEEP,
        help=f"snapshots to keep (default {DEFAULT_KEEP})",
    )
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    db_path = get_db_path(args.db)
    dest = args.dest or default_backup_dir()
    try:
        target = backup(db_path, dest, keep=args.keep)
    except (FileNotFoundError, RuntimeError, duckdb.Error) as e:
        logger.error("backup failed: %s", e)
        return 1
    logger.info("backup written: %s", target)
    return 0


if __name__ == "__main__":
    sys.exit(main())
