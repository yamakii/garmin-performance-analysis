"""The blocks of a weekly narration, and the records behind them (#1889).

The coach arranges blocks and sends which run, which words and which day, never a
number. This module holds the shape of that page, hands the writer the material
to choose from, refuses what the records do not hold, and looks the records up
again when the Web app shows the page. The writer and the reader get a run from
the same function, so a remark and the figure under it cannot disagree.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date, timedelta
from typing import Annotated, Any, Literal

import duckdb
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from garmin_mcp.database.connection import get_connection
from garmin_mcp.form_baseline.split_filter import MIN_SPLIT_KM
from garmin_mcp.utils.week import get_week_start_day

# How many earlier runs of about the same distance are offered per run.
_SIMILAR_RUNS = 3
# The other source, "inferred", is a reading of the conversation and not a quote.
_SAID = "athlete_stated"

Prose = Annotated[str, Field(pattern=r"\S")]


class _Part(BaseModel):
    # A number sent along with a block would be dropped silently otherwise.
    model_config = ConfigDict(extra="forbid")


class MorningsBlock(_Part):
    type: Literal["mornings"]
    comment: Prose


class RunCompareBlock(_Part):
    type: Literal["run_compare"]
    activity_id: int
    other_activity_id: int
    comment: Prose


class QuoteBlock(_Part):
    type: Literal["quote"]
    context_id: int
    text: Prose


class WeekDistanceBlock(_Part):
    type: Literal["week_distance"]
    comment: Prose


class NextSessionBlock(_Part):
    type: Literal["next_session"]
    date: date
    comment: Prose


class TextBlock(_Part):
    type: Literal["text"]
    title: Prose
    text: Prose


Block = Annotated[
    MorningsBlock
    | RunCompareBlock
    | QuoteBlock
    | WeekDistanceBlock
    | NextSessionBlock
    | TextBlock,
    Field(discriminator="type"),
]


class NarrationPage(_Part):
    """A weekly narration as the coach arranges it."""

    headline: Prose
    lead: Prose
    blocks: Annotated[list[Block], Field(min_length=1)]


def _place(loc: tuple[int | str, ...]) -> str:
    """``page.blocks[1].comment`` for a pydantic location."""
    path = "page"
    for previous, part in zip((None, *loc), loc, strict=False):
        if isinstance(part, int):
            path += f"[{part}]"
        elif not isinstance(previous, int):  # after an index comes the block type
            path += f".{part}"
    return path


def parse_page(raw: dict[str, Any]) -> tuple[NarrationPage | None, list[str]]:
    """The page, or what is wrong with its shape."""
    try:
        return NarrationPage.model_validate(raw), []
    except ValidationError as e:
        return None, [f"{_place(err['loc'])}: {err['msg']}" for err in e.errors()]


def page_problems(
    db_path: str, page: NarrationPage, period_start: date, period_end: date
) -> list[str]:
    """What the page names that the records do not hold, by block."""
    from garmin_mcp.database.readers.athlete import AthleteReader
    from garmin_mcp.database.readers.plan import PlanReader

    with get_connection(db_path) as conn:
        run_dates = dict(
            conn.execute(
                "SELECT activity_id, activity_date FROM activities "
                "WHERE activity_date <= ?",
                [period_end],
            ).fetchall()
        )
    words = {
        row["context_id"]: row["note"] or ""
        for row in AthleteReader(db_path=db_path).get_activity_context(
            end_date=str(period_end)
        )
        if row["source"] == _SAID
    }
    plan = PlanReader(db_path)

    def problem(block: Block) -> str | None:
        match block:
            case RunCompareBlock(activity_id=run, other_activity_id=other):
                if not period_start <= run_dates.get(run, date.min) <= period_end:
                    return f"activity_id {run} is not a run of this week"
                if other == run:
                    return f"other_activity_id {other} is the same run"
                if other not in run_dates:
                    return f"other_activity_id {other} is not a recorded run"
            case QuoteBlock(context_id=context_id, text=text):
                if context_id not in words:
                    return f"context_id {context_id} is not in the athlete's words"
                if text not in words[context_id]:
                    return (
                        f"text {text!r} is not in the athlete's words; copy a part "
                        f"of {words[context_id]!r} unchanged"
                    )
            case NextSessionBlock(date=day):
                if day <= period_end:
                    return f"date {day} is not after this week"
                if not plan.get_prescriptions_for_date(str(day)):
                    return f"date {day} has no planned session"
        return None

    return [
        f"page.blocks[{index}]: {said}"
        for index, block in enumerate(page.blocks)
        if (said := problem(block)) is not None
    ]


def _rounded(value: float | None, digits: int = 1) -> float | None:
    return None if value is None else round(value, digits)


def run_records(
    conn: duckdb.DuckDBPyConnection, activity_ids: Iterable[int]
) -> dict[int, dict[str, Any]]:
    """What sets two runs apart, per run, oldest first.

    ``week_km_before`` is the distance already run that week when the run
    started. ``laps`` holds the pace of each lap at the distance it ended at,
    without the few metres left after the last full one.
    """
    ids = list(activity_ids)
    rows = conn.execute(
        """
        WITH runs AS (
            SELECT *, coalesce(start_time_local, activity_date) AS started
            FROM activities
        )
        SELECT r.activity_id, r.activity_date, r.activity_name,
               r.total_distance_km, r.avg_pace_seconds_per_km, r.avg_heart_rate,
               r.temp_celsius, r.wind_speed_kmh / 3.6,
               (SELECT coalesce(sum(b.total_distance_km), 0) FROM runs b
                WHERE b.activity_date >= r.activity_date
                      - CAST((isodow(r.activity_date) + 6 - ?) % 7 AS INTEGER)
                  AND (b.started, b.activity_id) < (r.started, r.activity_id))
        FROM runs r
        WHERE list_contains(?, r.activity_id)
        ORDER BY r.started, r.activity_id
        """,
        [get_week_start_day(conn), ids],
    ).fetchall()
    laps: dict[int, list[dict[str, Any]]] = {}
    for activity_id, km, end_km, pace in conn.execute(
        """
        SELECT activity_id, distance,
               sum(distance) OVER (PARTITION BY activity_id ORDER BY split_index),
               pace_seconds_per_km
        FROM splits WHERE list_contains(?, activity_id)
        ORDER BY activity_id, split_index
        """,
        [ids],
    ).fetchall():
        if km is not None and km >= MIN_SPLIT_KM and pace:
            laps.setdefault(activity_id, []).append(
                {"end_km": round(end_km, 2), "pace_s_per_km": round(pace)}
            )
    return {
        row[0]: {
            "activity_id": row[0],
            "activity_date": str(row[1]),
            "name": row[2],
            "distance_km": _rounded(row[3], 2),
            "pace_s_per_km": _rounded(row[4]),
            "heart_rate": row[5],
            "temp_c": _rounded(row[6]),
            "wind_mps": _rounded(row[7]),
            "week_km_before": _rounded(row[8]),
            "laps": laps.get(row[0], []),
        }
        for row in rows
    }


def _similar_runs(
    conn: duckdb.DuckDBPyConnection, period_start: date, period_end: date
) -> dict[int, list[int]]:
    """Per run of the week, the latest earlier runs of about its distance."""
    from garmin_mcp.database.readers.run_report import (
        SIMILAR_RUN_DAYS,
        SIMILAR_RUN_DISTANCE_TOLERANCE,
    )

    rows = conn.execute(
        """
        SELECT r.activity_id, b.activity_id
        FROM activities r LEFT JOIN activities b
          ON b.activity_date < r.activity_date
         AND b.activity_date >= r.activity_date - CAST(? AS INTEGER)
         AND abs(b.total_distance_km - r.total_distance_km)
             <= r.total_distance_km * ?
        WHERE r.activity_date BETWEEN ? AND ?
        QUALIFY row_number() OVER (
            PARTITION BY r.activity_id
            ORDER BY b.activity_date DESC, b.activity_id DESC) <= ?
        ORDER BY b.activity_date DESC, b.activity_id DESC
        """,
        [
            SIMILAR_RUN_DAYS,
            SIMILAR_RUN_DISTANCE_TOLERANCE,
            period_start,
            period_end,
            _SIMILAR_RUNS,
        ],
    ).fetchall()
    similar: dict[int, list[int]] = {}
    for run, other in rows:
        similar.setdefault(run, [])
        if other is not None:
            similar[run].append(other)
    return similar


def page_materials(
    db_path: str, period_start: date, period_end: date
) -> dict[str, Any]:
    """The runs, the athlete's words and the plan a page can point at."""
    from garmin_mcp.database.readers.athlete import AthleteReader
    from garmin_mcp.database.readers.plan import PlanReader

    with get_connection(db_path) as conn:
        similar = _similar_runs(conn, period_start, period_end)
        records = run_records(
            conn, {*similar, *(other for ids in similar.values() for other in ids)}
        )
    words = AthleteReader(db_path=db_path).get_activity_context(sorted(records))
    # A run with a pack is slower for a reason its other numbers do not show.
    loads = {row["activity_id"]: row["load_kg"] for row in words if row["load_kg"]}
    for activity_id, run in records.items():
        run["load_kg"] = loads.get(activity_id)
    next_week = PlanReader(db_path).get_weekly_prescriptions(
        str(period_end + timedelta(days=1))
    )
    return {
        "runs": [
            {**run, "similar_activity_ids": similar[activity_id]}
            for activity_id, run in records.items()
            if activity_id in similar
        ],
        "earlier_runs": [
            run for activity_id, run in records.items() if activity_id not in similar
        ],
        "athlete_words": [
            {
                "context_id": row["context_id"],
                "activity_id": row["activity_id"],
                "activity_date": row["activity_date"],
                "text": row["note"],
            }
            for row in words
            if row["note"] and row["source"] == _SAID
        ],
        "next_week": [
            {
                key: row[key]
                for key in (
                    "date",
                    "title",
                    "session_type",
                    "target_km",
                    "target_minutes",
                    "rationale",
                )
                if row[key] is not None
            }
            for row in next_week
        ],
    }


def page_records(
    conn: duckdb.DuckDBPyConnection, page: dict[str, Any], saved_at: Any
) -> dict[str, Any]:
    """The records a saved page points at, looked up by id and by date.

    ``runs`` and ``quotes`` are keyed by the ids in the page, ``sessions`` by
    date. The plan is read as it stood at ``saved_at``: a later change to it is
    not what the remark was about. What is no longer recorded is left out.
    """
    blocks = page["blocks"]
    runs = run_records(
        conn,
        {
            block[key]
            for block in blocks
            if block["type"] == "run_compare"
            for key in ("activity_id", "other_activity_id")
        },
    )
    quotes = conn.execute(
        """
        SELECT c.context_id, a.activity_id, a.activity_date, a.total_distance_km
        FROM activity_context c JOIN activities a USING (activity_id)
        WHERE list_contains(?, c.context_id)
        """,
        [[b["context_id"] for b in blocks if b["type"] == "quote"]],
    ).fetchall()
    sessions = conn.execute(
        """
        SELECT p.date, string_agg(p.title, '・' ORDER BY p.prescription_id)
        FROM weekly_prescriptions p
        WHERE list_contains(?, CAST(p.date AS VARCHAR))
          AND p.batch_id = (
            SELECT max(b.batch_id) FROM weekly_prescriptions b
            WHERE b.week_start_date = p.week_start_date
              AND b.user_id = p.user_id AND b.created_at <= ?)
        GROUP BY p.date
        """,
        [[b["date"] for b in blocks if b["type"] == "next_session"], saved_at],
    ).fetchall()
    return {
        "runs": {str(activity_id): run for activity_id, run in runs.items()},
        "quotes": {
            str(context_id): {
                "activity_id": activity_id,
                "activity_date": str(day),
                "distance_km": _rounded(km, 2),
            }
            for context_id, activity_id, day, km in quotes
        },
        "sessions": {str(day): {"title": title} for day, title in sessions},
    }
