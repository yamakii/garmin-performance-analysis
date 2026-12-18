"""Hiking (山行) tool definitions.

Exposes the ingest tool for the hiking summary workflow (issue #921):

- ``ingest_hiking_sessions(start_date, end_date)``: discover hiking activities
  from the Garmin API in a date window and insert summary rows into the
  ``hiking_sessions`` table. Delegates to ``ingest.hiking_ingest``.

Persisted summaries are read through ``GarminDBReader.get_hiking_sessions``
(weekly-review bundle) or ``query_db``; the read tool was dropped in #1733.
"""

from __future__ import annotations

import logging
from typing import Any

from pydantic import BaseModel, Field

from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.tools.registry import ToolDef

logger = logging.getLogger(__name__)


class IngestHikingSessionsParams(BaseModel):
    """Arguments for ``ingest_hiking_sessions``."""

    # Optional fields are modeled as ``str | None = None`` so the derived MCP
    # schema emits no ``default`` and omits them from ``required``.
    start_date: str | None = Field(
        default=None,
        description=(
            "Inclusive window start date (YYYY-MM-DD). When omitted, catch-up "
            "resolution is used: the latest stored hiking date, or end_date - "
            "30 days when no hiking session exists yet."
        ),
    )
    end_date: str | None = Field(
        default=None,
        description=(
            "Inclusive window end date (YYYY-MM-DD). Defaults to today when omitted."
        ),
    )


def _ingest_hiking_sessions(
    reader: GarminDBReader, p: IngestHikingSessionsParams
) -> Any:
    from garmin_mcp.ingest.hiking_ingest import ingest_hiking_sessions

    return ingest_hiking_sessions(
        start_date=p.start_date,
        end_date=p.end_date,
        db_path=str(reader.db_path),
    )


HIKING_TOOLS: list[ToolDef] = [
    ToolDef(
        name="ingest_hiking_sessions",
        remote=True,
        description=(
            "Discover hiking (山行) activities from the Garmin Connect API in a "
            "date window and insert summary rows into the hiking_sessions "
            "table. Catch-up aware: omit start_date to ingest from the latest "
            "stored hiking date, or end_date - 30 days when none exist yet; "
            "omit end_date to default to today. Discovery uses the activity "
            "list filtered to typeKey == 'hiking'; hikes are kept out of the "
            "run-centric activities table so they never distort ACWR, load "
            "trend or form baselines. Sessions already stored are skipped. "
            "Returns discovered, ingested, skipped_existing, activity_ids, and "
            "the resolved window {start, end}."
        ),
        params=IngestHikingSessionsParams,
        handler=_ingest_hiking_sessions,
        cli_group="hiking",
        cli_name="ingest",
    ),
]


HIKING_TOOLS_BY_NAME: dict[str, ToolDef] = {d.name: d for d in HIKING_TOOLS}
