"""Keep the last read-only DuckDB instance of a test warm.

Opening a DuckDB *instance* costs ~15 ms whatever the file size (it registers
the built-in catalog), while another connection to an instance that is still
open costs ~0.01 ms. Readers open one short-lived connection per query, so the
suite opened ~8,000 instances per run: about half of the total test time.

``ReadOnlyReuse.connect`` stands in for ``duckdb.connect`` during a test. It
holds one extra connection to the file of the last read-only open, so the next
read-only open of the same file joins that instance. Everything else first
drops that connection and then opens exactly as before:

- a read-write open, another file, an in-memory database, or a custom config;
- the same path when the file on disk was replaced in between.

A read-only connection therefore stays really read-only (a write through it
still raises), and a connection that the code under test leaks still makes the
next read-write open fail.
"""

from __future__ import annotations

import os
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

import duckdb

_Signature = tuple[str, int, int, int, int]


def _signature(database: str | Path) -> _Signature | None:
    """Identity of the file on disk, or ``None`` when there is no such file."""
    path = os.path.realpath(database)
    try:
        st = os.stat(path)
    except OSError:
        return None
    return (path, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)


class ReadOnlyReuse:
    """A ``duckdb.connect`` replacement holding at most one warm instance."""

    def __init__(self, real_connect: Callable[..., duckdb.DuckDBPyConnection]) -> None:
        self._real = real_connect
        self._lock = threading.Lock()
        self._anchor: duckdb.DuckDBPyConnection | None = None
        self._anchored: _Signature | None = None

    def connect(
        self,
        database: str | Path = ":memory:",
        read_only: bool = False,
        config: dict[str, Any] | None = None,
    ) -> duckdb.DuckDBPyConnection:
        with self._lock:
            reusable = _signature(database) if read_only and not config else None
            if reusable is None or reusable != self._anchored:
                self._drop()
            conn = self._real(database, read_only=read_only, config=config or {})
            if reusable is not None and self._anchor is None:
                # Not conn.cursor(): a cursor does not keep the instance findable.
                self._anchor = self._real(database, read_only=True)
                self._anchored = reusable
            return conn

    def _drop(self) -> None:
        if self._anchor is not None:
            self._anchor.close()
        self._anchor = None
        self._anchored = None

    def close(self) -> None:
        """Release the warm instance (and with it the lock on the file)."""
        with self._lock:
            self._drop()
