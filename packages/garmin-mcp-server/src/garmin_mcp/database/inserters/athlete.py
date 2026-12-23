"""Athlete profile DB inserter.

Persists the athlete's current focus, race goals, and season retrospectives as a
single profile object across three tables (``athlete_profile``,
``athlete_goals``, ``season_retrospectives``).

Write semantics:
- A save is a partial update: a profile key absent from the payload
  (``current_focus``, ``focus_notes``, ``week_start_day``, ``goals``,
  ``retrospectives``) keeps its stored value. A present key replaces the
  stored value, so ``None`` / ``[]`` still clears it (Issue #1468).
- ``athlete_profile`` is UPSERTed on ``user_id`` (the PK), refreshing
  ``updated_at`` on every save.
- ``athlete_goals`` and ``season_retrospectives`` are fully replaced per
  ``user_id`` (DELETE then INSERT) when their key is present, so each save
  reflects the supplied lists exactly without duplication.
  The one exception: a goal keeps its race's stored ``official_*`` result when
  the payload does not mention it (issue #1852).
- ``append_focus_notes`` appends text to ``focus_notes`` (at the end, or at
  the end of one ``【heading】`` section) without the caller resending the
  whole notes, leaving every other field untouched.
- ``athlete_profile_versions`` receives an append-only JSON snapshot of the
  whole (merged) profile on every write, so overwritten content (e.g. a
  compressed ``focus_notes``) stays recoverable as history.
- Surrogate keys are drawn from ``seq_athlete_goals_id`` /
  ``seq_season_retrospectives_id`` / ``seq_athlete_profile_versions_id`` via
  ``nextval``, mirroring the ``seq_section_analyses_id`` pattern in
  ``db_writer.py``.
- ``athlete_symptoms`` is append-only: every reported pain / niggle is a new
  row, so the same day can carry one row per body region and a later report
  never overwrites an earlier one.
- ``intake_confirmations`` is upserted on ``(user_id, date)``: the latest
  confirmation of a day's food log replaces the earlier one.
- ``activity_context`` is append-only. Single-valued kinds keep the newest row
  per ``(activity_id, kind)`` on read; the other kinds return every row, and a
  row retires earlier ones only by listing them in ``replaces`` (issue #1596).
- ``coaching_rules`` is append-only, except that ``deactivate_coaching_rule``
  flips ``active`` to false and stamps ``deactivated_at`` (issue #1520).
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from garmin_mcp.database.migrations.add_goal_official_time import (
    OFFICIAL_TIME_COLUMNS,
)
from garmin_mcp.validation.internal_words import (
    DEFAULT_EXEMPT_KEYS,
    reject_internal_words,
)
from garmin_mcp.validation.pictographs import reject_pictographs

logger = logging.getLogger(__name__)

# Workout names a weekly review copies from Garmin Connect: data, not prose.
_COPIED_GARMIN_KEYS = frozenset({"garmin_title", "garmin_next_week"})


_GOAL_FIELDS = (
    "race_name",
    "race_date",
    "priority",
    "goal_type",
    "distance_km",
    "target_time_seconds",
    "status",
    "notes",
    *OFFICIAL_TIME_COLUMNS,
)
_OFFICIAL_STATUSES = ("provisional", "final")
_RETRO_FIELDS = (
    "season_label",
    "period_start",
    "period_end",
    "narrative",
    "key_learnings",
)
_PROFILE_KEYS = (
    "current_focus",
    "focus_notes",
    "week_start_day",
    "goals",
    "retrospectives",
)


def _load_stored_profile(conn: Any, user_id: str) -> dict[str, Any]:
    """Read the stored profile in the save-payload shape (empty when absent)."""
    row = conn.execute(
        "SELECT current_focus, focus_notes, week_start_day "
        "FROM athlete_profile WHERE user_id = ?",
        [user_id],
    ).fetchone()
    goal_rows = conn.execute(
        f"SELECT {', '.join(_GOAL_FIELDS)} FROM athlete_goals "
        "WHERE user_id = ? ORDER BY goal_id",
        [user_id],
    ).fetchall()
    retro_rows = conn.execute(
        f"SELECT {', '.join(_RETRO_FIELDS)} FROM season_retrospectives "
        "WHERE user_id = ? ORDER BY retro_id",
        [user_id],
    ).fetchall()
    return {
        "user_id": user_id,
        "current_focus": row[0] if row else None,
        "focus_notes": row[1] if row else None,
        "week_start_day": row[2] if row and row[2] is not None else 0,
        "goals": [dict(zip(_GOAL_FIELDS, r, strict=True)) for r in goal_rows],
        "retrospectives": [
            dict(zip(_RETRO_FIELDS, r, strict=True)) for r in retro_rows
        ],
    }


def _same_race(
    goal: dict[str, Any], goals: list[dict[str, Any]], stored: list[dict[str, Any]]
) -> dict[str, Any]:
    """The stored goal this one replaces: the race of its date, {} when none.

    A race alone on its day, before and after, may be renamed without losing its
    result. With two races on the day, in either list, the name must match, so
    neither takes the other's.
    """
    if goal.get("race_date") is None:
        return {}
    day = str(goal["race_date"])[:10]

    def of_the_day(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [row for row in rows if str(row.get("race_date"))[:10] == day]

    old = of_the_day(stored)
    if len(old) > 1 or len(of_the_day(goals)) > 1:
        old = [row for row in old if row["race_name"] == goal.get("race_name")]
    return old[0] if len(old) == 1 else {}


def _with_official_time(
    goal: dict[str, Any], goals: list[dict[str, Any]], stored: list[dict[str, Any]]
) -> dict[str, Any]:
    """``goal`` with the official result it does not mention filled in (#1852).

    Goals are replaced as a whole list, and the result was entered once, long
    before the save that rewrites a note. An explicit ``None`` clears a value.

    Raises:
        ValueError: When the result cannot be right.
    """
    old = _same_race(goal, goals, stored)
    official = {key: goal.get(key, old.get(key)) for key in OFFICIAL_TIME_COLUMNS}
    race = f"save_athlete_profile: {goal.get('race_name')}"
    net, gross = official["official_net_seconds"], official["official_gross_seconds"]
    status = official["official_status"]
    if status is not None and status not in _OFFICIAL_STATUSES:
        raise ValueError(
            f"{race}: official_status must be one of "
            f"{', '.join(_OFFICIAL_STATUSES)}, not {status!r}"
        )
    # A net time is shown without a mark, which reads as final.
    if net is not None and status is None:
        raise ValueError(
            f"{race}: official_net_seconds needs official_status "
            f"({' or '.join(_OFFICIAL_STATUSES)})"
        )
    if net is not None and gross is not None and gross < net:
        raise ValueError(
            f"{race}: official_gross_seconds ({gross}) is shorter than "
            f"official_net_seconds ({net})"
        )
    return {**goal, **official}


def _append_profile_version(conn: Any, user_id: str, profile: dict[str, Any]) -> int:
    """Append a JSON snapshot of the whole profile and return its version_id."""
    id_row = conn.execute(
        "SELECT nextval('seq_athlete_profile_versions_id')"
    ).fetchone()
    version_id = int(id_row[0]) if id_row is not None else 0
    # created_at is left to the table DEFAULT (CURRENT_TIMESTAMP).
    conn.execute(
        """
        INSERT INTO athlete_profile_versions (version_id, user_id, profile_data)
        VALUES (?, ?, ?)
        """,
        [version_id, user_id, json.dumps(profile, ensure_ascii=False, default=str)],
    )
    return version_id


def insert_athlete_profile(profile: dict[str, Any], db_path: str | None = None) -> None:
    """Insert (or update) an athlete profile with its goals and retrospectives.

    A save is a partial update: keys absent from ``profile`` keep their stored
    value, so a payload carrying only ``focus_notes`` does not wipe the goals,
    the retrospectives or ``current_focus``. A present key replaces the stored
    value (``None`` / ``[]`` clears it). The normalized tables keep the latest
    canonical state, and the merged profile is additionally appended to
    ``athlete_profile_versions`` as a JSON snapshot so every save is preserved
    as a new version.

    Args:
        profile: Profile dict with keys ``user_id`` (defaults to ``"default"``),
            ``current_focus``, ``focus_notes``, ``week_start_day`` (int,
            0=Monday … 6=Sunday; defaults to 0), ``goals`` (list of goal dicts),
            and ``retrospectives`` (list of retrospective dicts). Every key but
            ``user_id`` is optional and keeps its stored value when omitted.
        db_path: Path to DuckDB database. If None, uses default.

    Raises:
        ValueError: When the profile prose carries emoji (Issue #1428) or
            internal words (Issue #1847), or when a race's official time cannot
            be right (Issue #1852).
    """
    # The profile prose is shown on the web Goal page.
    prose = {
        key: profile.get(key)
        for key in ("current_focus", "focus_notes", "goals", "retrospectives")
    }
    reject_pictographs(prose, where="save_athlete_profile")
    reject_internal_words(prose, where="save_athlete_profile")

    if db_path is None:
        from garmin_mcp.utils.paths import get_database_dir

        db_path = str(get_database_dir() / "garmin_performance.duckdb")

    from garmin_mcp.database.connection import get_write_connection

    user_id = profile.get("user_id") or "default"

    with get_write_connection(db_path) as conn:
        # Omitted keys keep their stored value; present keys replace it.
        stored = _load_stored_profile(conn, user_id)
        merged: dict[str, Any] = {"user_id": user_id}
        for key in _PROFILE_KEYS:
            merged[key] = profile[key] if key in profile else stored[key]
        if merged["week_start_day"] is None:
            merged["week_start_day"] = 0
        goals = merged["goals"] or []
        merged["goals"] = [
            _with_official_time(goal, goals, stored["goals"]) for goal in goals
        ]
        merged["retrospectives"] = merged["retrospectives"] or []

        # UPSERT the single-row profile (PK = user_id), refreshing updated_at.
        # updated_at uses the table DEFAULT (CURRENT_TIMESTAMP) on insert and is
        # refreshed via now() on conflict.
        conn.execute(
            """
            INSERT INTO athlete_profile (
                user_id, current_focus, focus_notes, week_start_day
            )
            VALUES (?, ?, ?, ?)
            ON CONFLICT (user_id) DO UPDATE SET
                current_focus = EXCLUDED.current_focus,
                focus_notes = EXCLUDED.focus_notes,
                week_start_day = EXCLUDED.week_start_day,
                updated_at = now()
            """,
            [
                user_id,
                merged["current_focus"],
                merged["focus_notes"],
                merged["week_start_day"],
            ],
        )

        # Replace goals for this user_id (DELETE then INSERT), only when the
        # payload carries them; an omitted key leaves the stored goals as is.
        if "goals" in profile:
            conn.execute("DELETE FROM athlete_goals WHERE user_id = ?", [user_id])
            for goal in merged["goals"]:
                conn.execute(
                    """
                    INSERT INTO athlete_goals (
                        goal_id, user_id, race_name, race_date, priority,
                        goal_type, distance_km, target_time_seconds, status, notes,
                        official_net_seconds, official_gross_seconds,
                        official_announced_seconds, official_status
                    ) VALUES (
                        nextval('seq_athlete_goals_id'),
                        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                    )
                    """,
                    [
                        user_id,
                        goal.get("race_name"),
                        goal.get("race_date"),
                        goal.get("priority"),
                        goal.get("goal_type"),
                        goal.get("distance_km"),
                        goal.get("target_time_seconds"),
                        goal.get("status", "active"),
                        goal.get("notes"),
                        *(goal[column] for column in OFFICIAL_TIME_COLUMNS),
                    ],
                )

        # Replace retrospectives the same way.
        if "retrospectives" in profile:
            conn.execute(
                "DELETE FROM season_retrospectives WHERE user_id = ?", [user_id]
            )
            for retro in merged["retrospectives"]:
                conn.execute(
                    """
                    INSERT INTO season_retrospectives (
                        retro_id, user_id, season_label, period_start, period_end,
                        narrative, key_learnings
                    ) VALUES (
                        nextval('seq_season_retrospectives_id'), ?, ?, ?, ?, ?, ?
                    )
                    """,
                    [
                        user_id,
                        retro.get("season_label"),
                        retro.get("period_start"),
                        retro.get("period_end"),
                        retro.get("narrative"),
                        retro.get("key_learnings"),
                    ],
                )

        # Append an immutable snapshot of the whole merged profile.
        _append_profile_version(conn, user_id, merged)

        logger.info(
            "Saved athlete profile user_id=%s (%d goals, %d retrospectives)",
            user_id,
            len(merged["goals"]),
            len(merged["retrospectives"]),
        )


# A line-start ``【`` opens a section; an inline ``（【…】参照）`` does not.
_LINE_HEADING_RE = re.compile(r"(?m)^【")
_SECTION_BODY_TRAILING = "\n\r \t　"


def _section_heading_re(section: str) -> re.Pattern[str]:
    """Match a line-start ``【section】`` or ``【section: …】`` heading."""
    return re.compile(rf"(?m)^【{re.escape(section)}(?:】|[:：][^】\n]*】)")


def _append_to_notes(notes: str, text: str, section: str | None) -> tuple[str, bool]:
    """Return ``(new focus_notes, section_created)`` after appending ``text``."""
    if section is None:
        return (f"{notes}\n{text}" if notes else text), False

    matches = list(_section_heading_re(section).finditer(notes))
    if len(matches) > 1:
        raise ValueError(
            f"append_focus_notes: section {section!r} matches {len(matches)} "
            "headings; refusing an ambiguous append"
        )
    if not matches:
        line = f"【{section}】{text}"
        return (f"{notes}\n{line}" if notes else line), True

    heading_end = matches[0].end()
    next_heading = _LINE_HEADING_RE.search(notes, heading_end)
    body_end = next_heading.start() if next_heading else len(notes)
    # Drop the newline (and stray spaces) before the next heading.
    while body_end > heading_end and notes[body_end - 1] in _SECTION_BODY_TRAILING:
        body_end -= 1
    body = notes[heading_end:body_end]
    joiner = "" if not body or body.endswith("。") else "。"
    return notes[:body_end] + joiner + text + notes[body_end:], False


def append_focus_notes(
    text: str,
    section: str | None = None,
    user_id: str = "default",
    db_path: str | None = None,
) -> dict[str, Any]:
    """Append text to ``focus_notes`` without resending the whole notes.

    Reads the stored notes, appends ``text`` and writes back only the
    ``focus_notes`` column inside one write transaction, so ``current_focus``,
    ``week_start_day``, the goals and the retrospectives are never touched.
    The merged profile is appended to ``athlete_profile_versions`` like any
    other save (Issue #1468).

    Args:
        text: Text to append.
        section: Heading name of a ``【…】`` section. ``None`` appends ``text``
            as a new line at the end. When exactly one line-start heading is
            ``【section】`` or ``【section: …】``, ``text`` is appended to the
            end of that section's body (a ``。`` is added first when the body
            does not end with one, and no newline is inserted, so a section
            stays one line). When none matches, a new ``【section】text`` line
            is added at the end.
        user_id: Profile owner identifier (defaults to ``"default"``).
        db_path: Path to DuckDB database. If None, uses default.

    Returns:
        ``{status, user_id, section, section_created, chars_before,
        chars_after, version_id}``.

    Raises:
        ValueError: When ``text`` is blank or carries emoji or internal
            words (Issue #1847), or when ``section`` matches more than one heading.
    """
    text = (text or "").strip()
    if not text:
        raise ValueError("append_focus_notes: text must not be empty")
    if section is not None:
        section = section.strip().strip("【】").strip() or None
    # The profile prose is shown on the web Goal page.
    prose = {"text": text, "section": section}
    reject_pictographs(prose, where="append_focus_notes")
    reject_internal_words(prose, where="append_focus_notes")

    if db_path is None:
        from garmin_mcp.utils.paths import get_database_dir

        db_path = str(get_database_dir() / "garmin_performance.duckdb")

    from garmin_mcp.database.connection import get_write_connection

    user_id = user_id or "default"

    with get_write_connection(db_path) as conn:
        stored = _load_stored_profile(conn, user_id)
        notes = stored["focus_notes"] or ""
        new_notes, section_created = _append_to_notes(notes, text, section)

        # Only focus_notes changes; the other columns keep their stored value.
        conn.execute(
            """
            INSERT INTO athlete_profile (user_id, focus_notes, week_start_day)
            VALUES (?, ?, 0)
            ON CONFLICT (user_id) DO UPDATE SET
                focus_notes = EXCLUDED.focus_notes,
                updated_at = now()
            """,
            [user_id, new_notes],
        )

        stored["focus_notes"] = new_notes
        version_id = _append_profile_version(conn, user_id, stored)

        logger.info(
            "Appended focus_notes user_id=%s section=%s (%d -> %d chars)",
            user_id,
            section,
            len(notes),
            len(new_notes),
        )

    return {
        "status": "saved",
        "user_id": user_id,
        "section": section,
        "section_created": section_created,
        "chars_before": len(notes),
        "chars_after": len(new_notes),
        "version_id": version_id,
    }


def insert_weekly_review(review: dict[str, Any], db_path: str | None = None) -> int:
    """Insert a weekly review record, appending a new version (no overwrite).

    Every save inserts a fresh row: re-saving the same
    ``(user_id, week_start_date)`` appends a new version rather than overwriting
    the prior one, preserving the full review history. The reader returns the
    latest version (highest ``created_at``) per week as canonical. The free-form
    ``review_data`` payload is serialized to JSON and stored as a VARCHAR column.
    Surrogate keys are drawn from ``seq_weekly_reviews_id`` via ``nextval`` and
    ``created_at`` is left to the table DEFAULT (``CURRENT_TIMESTAMP``).

    The generated ``review_id`` is returned so the caller can link the weekly
    prescriptions it saves next to this exact review version (Issue #980).

    The per-day plan does **not** belong here: the prescribed sessions with
    their rating and comment live in ``weekly_prescriptions`` alone, and the
    readers derive ``review_data.verdict`` from that batch at read time. A
    payload that still carries its own ``verdict`` rows is rejected so the two
    stores cannot drift again (Issue #1021).

    Args:
        review: Review dict with keys ``user_id`` (defaults to ``"default"``),
            ``week_start_date``, ``week_end_date``, ``review_date``,
            ``review_data`` (dict, serialized to JSON), ``agent_name``, and
            ``agent_version``.
        db_path: Path to DuckDB database. If None, uses default.

    Returns:
        The new row's ``review_id``.

    Raises:
        ValueError: When ``review_data.verdict`` is non-empty, or when the
            prose carries emoji (Issue #1428) or internal words (Issue #1847).
    """
    review_data = review.get("review_data")
    if isinstance(review_data, dict) and review_data.get("verdict"):
        raise ValueError(
            "per-day plan rows belong in save_weekly_prescriptions "
            "(rating/rationale); verdict is derived"
        )
    # The review prose is rendered by the web app.
    reject_pictographs(review_data, where="save_weekly_review")
    reject_internal_words(
        review_data,
        where="save_weekly_review",
        exempt_keys=DEFAULT_EXEMPT_KEYS | _COPIED_GARMIN_KEYS,
    )

    if db_path is None:
        from garmin_mcp.utils.paths import get_database_dir

        db_path = str(get_database_dir() / "garmin_performance.duckdb")

    from garmin_mcp.database.connection import get_write_connection

    user_id = review.get("user_id") or "default"
    review_data_json = json.dumps(review.get("review_data"), ensure_ascii=False)

    with get_write_connection(db_path) as conn:
        # Draw the surrogate key first so it can be returned to the caller.
        id_row = conn.execute("SELECT nextval('seq_weekly_reviews_id')").fetchone()
        review_id = int(id_row[0]) if id_row is not None else 0

        # Always INSERT a new version; same-week re-saves append rather than
        # overwrite. created_at is left to the table DEFAULT (CURRENT_TIMESTAMP).
        conn.execute(
            """
            INSERT INTO weekly_reviews (
                review_id, user_id, week_start_date, week_end_date,
                review_date, review_data, agent_name, agent_version
            ) VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?
            )
            """,
            [
                review_id,
                user_id,
                review.get("week_start_date"),
                review.get("week_end_date"),
                review.get("review_date"),
                review_data_json,
                review.get("agent_name"),
                review.get("agent_version"),
            ],
        )

        logger.info(
            "Saved weekly review user_id=%s week_start_date=%s (review_id=%d)",
            user_id,
            review.get("week_start_date"),
            review_id,
        )

    return review_id


def insert_symptom(row: dict[str, Any], db_path: str | None = None) -> int:
    """Append one symptom report (pain / tightness) to ``athlete_symptoms``.

    Rows are append-only and one report covers one body region, so a day with
    two sore spots is two rows. A ``severity`` of 0 is stored like any other:
    it records that the question was asked and the answer was "clear", which a
    gate needs in order to tell "no pain" from "never asked" (issue #1220).

    Args:
        row: Symptom dict with keys ``user_id`` (defaults to ``"default"``),
            ``date`` (``YYYY-MM-DD``), ``body_region``, ``severity`` (0-10),
            ``phase``, and the optional ``side`` / ``activity_id`` / ``note``.
        db_path: Path to DuckDB database. If None, uses default.

    Returns:
        The new row's ``symptom_id``.

    Raises:
        ValueError: When ``note`` carries emoji (Issue #1428).
    """
    reject_pictographs(row.get("note"), where="save_symptom")

    if db_path is None:
        from garmin_mcp.utils.paths import get_database_dir

        db_path = str(get_database_dir() / "garmin_performance.duckdb")

    from garmin_mcp.database.connection import get_write_connection

    user_id = row.get("user_id") or "default"

    with get_write_connection(db_path) as conn:
        # Draw the surrogate key first so it can be returned to the caller.
        id_row = conn.execute("SELECT nextval('athlete_symptoms_seq')").fetchone()
        symptom_id = int(id_row[0]) if id_row is not None else 0

        # created_at is left to the table DEFAULT (current_timestamp).
        conn.execute(
            """
            INSERT INTO athlete_symptoms (
                symptom_id, user_id, date, body_region, side,
                severity, phase, activity_id, note
            ) VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?, ?
            )
            """,
            [
                symptom_id,
                user_id,
                row.get("date"),
                row.get("body_region"),
                row.get("side"),
                row.get("severity"),
                row.get("phase"),
                row.get("activity_id"),
                row.get("note"),
            ],
        )

        logger.info(
            "Saved symptom user_id=%s date=%s region=%s severity=%s (symptom_id=%d)",
            user_id,
            row.get("date"),
            row.get("body_region"),
            row.get("severity"),
            symptom_id,
        )

    return symptom_id


def _resolve_db_path(db_path: str | None) -> str:
    """Return ``db_path`` or the default DuckDB file path."""
    if db_path is not None:
        return db_path
    from garmin_mcp.utils.paths import get_database_dir

    return str(get_database_dir() / "garmin_performance.duckdb")


def insert_activity_context(row: dict[str, Any], db_path: str | None = None) -> int:
    """Append one athlete-stated fact about an activity to ``activity_context``.

    Rows are append-only. A single-valued kind (``SINGLE_VALUED_KINDS``) is
    superseded by its newest row on read; every other kind accumulates, so a
    second ``other`` row adds a fact instead of hiding the first. To correct or
    merge earlier rows, pass their ``context_id``s in ``replaces``; the reader
    then hides them (issue #1596).

    Args:
        row: Dict with ``activity_id``, ``kind`` and the optional ``user_id``
            (defaults to ``"default"``), ``value``, ``load_kg``, ``source``
            (defaults to ``"athlete_stated"``), ``note`` and ``replaces``
            (``context_id``s of earlier rows of the same activity).
        db_path: Path to DuckDB database. If None, uses default.

    Returns:
        The new row's ``context_id``.

    Raises:
        ValueError: When ``value`` or ``note`` carries emoji (Issue #1428), or
            when ``replaces`` names a ``context_id`` that is not a row of the
            same user and activity.
    """
    reject_pictographs(row.get("value"), where="save_activity_context")
    reject_pictographs(row.get("note"), where="save_activity_context")

    from garmin_mcp.database.connection import get_write_connection

    user_id = row.get("user_id") or "default"
    source = row.get("source") or "athlete_stated"
    replaces = sorted({int(c) for c in row.get("replaces") or []}) or None

    with get_write_connection(_resolve_db_path(db_path)) as conn:
        if replaces:
            placeholders = ", ".join("?" for _ in replaces)
            found = {
                int(r[0])
                for r in conn.execute(
                    "SELECT context_id FROM activity_context "
                    f"WHERE context_id IN ({placeholders}) "
                    "AND user_id = ? AND activity_id = ?",
                    [*replaces, user_id, row.get("activity_id")],
                ).fetchall()
            }
            missing = [c for c in replaces if c not in found]
            if missing:
                raise ValueError(
                    "save_activity_context: replaces names context_ids that are "
                    f"not rows of activity {row.get('activity_id')}: {missing}"
                )
        id_row = conn.execute("SELECT nextval('activity_context_seq')").fetchone()
        context_id = int(id_row[0]) if id_row is not None else 0
        conn.execute(
            """
            INSERT INTO activity_context (
                context_id, user_id, activity_id, kind, value, load_kg,
                source, note, replaces_context_ids
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                context_id,
                user_id,
                row.get("activity_id"),
                row.get("kind"),
                row.get("value"),
                row.get("load_kg"),
                source,
                row.get("note"),
                replaces,
            ],
        )
        logger.info(
            "Saved activity context user_id=%s activity_id=%s kind=%s "
            "(context_id=%d)",
            user_id,
            row.get("activity_id"),
            row.get("kind"),
            context_id,
        )

    return context_id


def insert_coaching_rule(row: dict[str, Any], db_path: str | None = None) -> int:
    """Append one athlete-specific coaching rule to ``coaching_rules``.

    Args:
        row: Dict with ``scope``, ``rule_text`` and the optional ``user_id``
            (defaults to ``"default"``), ``rationale`` and ``origin_date``
            (``YYYY-MM-DD``).
        db_path: Path to DuckDB database. If None, uses default.

    Returns:
        The new row's ``rule_id``.

    Raises:
        ValueError: When ``rule_text`` or ``rationale`` carries emoji
            (Issue #1428).
    """
    reject_pictographs(row.get("rule_text"), where="save_coaching_rule")
    reject_pictographs(row.get("rationale"), where="save_coaching_rule")

    from garmin_mcp.database.connection import get_write_connection

    user_id = row.get("user_id") or "default"

    with get_write_connection(_resolve_db_path(db_path)) as conn:
        id_row = conn.execute("SELECT nextval('coaching_rules_seq')").fetchone()
        rule_id = int(id_row[0]) if id_row is not None else 0
        conn.execute(
            """
            INSERT INTO coaching_rules (
                rule_id, user_id, scope, rule_text, rationale, origin_date
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            [
                rule_id,
                user_id,
                row.get("scope"),
                row.get("rule_text"),
                row.get("rationale"),
                row.get("origin_date"),
            ],
        )
        logger.info(
            "Saved coaching rule user_id=%s scope=%s (rule_id=%d)",
            user_id,
            row.get("scope"),
            rule_id,
        )

    return rule_id


def deactivate_coaching_rule(rule_id: int, db_path: str | None = None) -> bool:
    """Retire a coaching rule: set ``active = false`` and ``deactivated_at``.

    The row itself is kept (so the rule's history stays readable through
    ``include_inactive``). Deactivating an already inactive rule keeps its
    original ``deactivated_at``.

    Args:
        rule_id: Identifier returned by :func:`insert_coaching_rule`.
        db_path: Path to DuckDB database. If None, uses default.

    Returns:
        ``True`` when the rule exists, ``False`` for an unknown ``rule_id``.
    """
    from garmin_mcp.database.connection import get_write_connection

    with get_write_connection(_resolve_db_path(db_path)) as conn:
        exists = conn.execute(
            "SELECT 1 FROM coaching_rules WHERE rule_id = ?", [rule_id]
        ).fetchone()
        if exists is None:
            return False
        conn.execute(
            "UPDATE coaching_rules SET active = FALSE, "
            "deactivated_at = COALESCE(deactivated_at, current_timestamp) "
            "WHERE rule_id = ?",
            [rule_id],
        )
        logger.info("Deactivated coaching rule rule_id=%d", rule_id)
    return True


_INTAKE_CONFIRMATION_STATUSES = frozenset({"complete", "incomplete"})


def insert_intake_confirmation(
    date: str,
    status: str,
    note: str | None = None,
    user_id: str = "default",
    db_path: str | None = None,
) -> dict[str, Any]:
    """Upsert the athlete's confirmation of one day's intake log.

    One row per ``(user_id, date)``: a second confirmation for the same day
    replaces the first, and ``confirmed_at`` is refreshed to the local time of
    the save (the same naive-local convention as ``daily_energy.fetched_at``,
    so the reader can tell whether the intake changed afterwards). Issue #1434.

    Args:
        date: Day the confirmation is about (``YYYY-MM-DD``).
        status: ``"complete"`` (the log holds everything eaten) or
            ``"incomplete"`` (food is missing; the day is excluded).
        note: Optional free-form note in the athlete's own words.
        user_id: Profile owner identifier (defaults to ``"default"``).
        db_path: Path to DuckDB database. If None, uses default.

    Returns:
        ``{"date", "status", "note", "user_id", "confirmed_at"}``.

    Raises:
        ValueError: When ``status`` is not ``complete`` / ``incomplete`` or
            ``note`` carries emoji (Issue #1428).
    """
    from datetime import date as date_cls
    from datetime import datetime

    if status not in _INTAKE_CONFIRMATION_STATUSES:
        raise ValueError(
            f"save_intake_confirmation: status must be 'complete' or "
            f"'incomplete', got {status!r}"
        )
    date_cls.fromisoformat(date)
    reject_pictographs(note, where="save_intake_confirmation")

    if db_path is None:
        from garmin_mcp.utils.paths import get_database_dir

        db_path = str(get_database_dir() / "garmin_performance.duckdb")

    from garmin_mcp.database.connection import get_write_connection

    user_id = user_id or "default"
    confirmed_at = datetime.now().replace(microsecond=0)

    with get_write_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO intake_confirmations (
                user_id, date, status, note, confirmed_at
            ) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (user_id, date) DO UPDATE SET
                status = EXCLUDED.status,
                note = EXCLUDED.note,
                confirmed_at = EXCLUDED.confirmed_at
            """,
            [user_id, date, status, note, confirmed_at],
        )
        logger.info(
            "Saved intake confirmation user_id=%s date=%s status=%s",
            user_id,
            date,
            status,
        )

    return {
        "date": date,
        "status": status,
        "note": note,
        "user_id": user_id,
        "confirmed_at": confirmed_at.isoformat(),
    }
