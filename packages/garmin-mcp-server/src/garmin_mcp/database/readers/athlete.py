"""Athlete profile DB reader.

Weekly reviews carry a derived per-day plan: ``review_data.verdict`` is not
read from the stored payload but projected from the week's canonical
``weekly_prescriptions`` batch (Issue #1021), so a mid-week revision of the
prescriptions can never leave a stale plan behind in the review prose.
"""

from __future__ import annotations

import json
import logging
from typing import Any

import duckdb

from garmin_mcp.database.readers.base import BaseDBReader
from garmin_mcp.database.readers.plan import (
    prescription_row_to_dict,
    verdict_from_prescriptions,
)

logger = logging.getLogger(__name__)

#: Prescription columns needed to render a review's per-day verdict rows.
_VERDICT_PRESCRIPTION_COLUMNS = (
    "prescription_id, batch_id, date, session_type, title, target_minutes, "
    "target_km, hr_low, hr_high, strides, purpose, allowances, structure, "
    "rationale, rating, status"
)


class AthleteReader(BaseDBReader):
    """Reads the athlete profile (focus + goals + retrospectives) from DuckDB."""

    def get_athlete_profile(self, user_id: str = "default") -> dict[str, Any]:
        """Get the merged athlete profile for a user.

        Args:
            user_id: Profile owner identifier (defaults to ``"default"``).

        Returns:
            Dict with ``user_id``, ``current_focus``, ``focus_notes``,
            ``week_start_day`` (int, 0=Monday … 6=Sunday), ``updated_at`` (str),
            ``goals`` (list) and ``retrospectives`` (list). When no profile row
            exists, ``current_focus``/``focus_notes``/``updated_at`` are ``None``,
            ``week_start_day`` is ``0`` and the lists are empty. All
            date/timestamp values are converted to ``str``.
        """
        with self._get_connection() as conn:
            profile_row = conn.execute(
                "SELECT current_focus, focus_notes, week_start_day, updated_at "
                "FROM athlete_profile WHERE user_id = ?",
                [user_id],
            ).fetchone()

            if profile_row is None:
                result: dict[str, Any] = {
                    "user_id": user_id,
                    "current_focus": None,
                    "focus_notes": None,
                    "week_start_day": 0,
                    "updated_at": None,
                }
            else:
                result = {
                    "user_id": user_id,
                    "current_focus": profile_row[0],
                    "focus_notes": profile_row[1],
                    "week_start_day": (
                        profile_row[2] if profile_row[2] is not None else 0
                    ),
                    "updated_at": (
                        str(profile_row[3]) if profile_row[3] is not None else None
                    ),
                }

            goal_rows = conn.execute(
                "SELECT goal_id, race_name, race_date, priority, goal_type, "
                "distance_km, target_time_seconds, status, notes, "
                "official_net_seconds, official_gross_seconds, "
                "official_announced_seconds, official_status "
                "FROM athlete_goals WHERE user_id = ? ORDER BY goal_id",
                [user_id],
            ).fetchall()
            goal_columns = [desc[0] for desc in conn.description]
            result["goals"] = [
                self._row_to_dict(goal_columns, row) for row in goal_rows
            ]

            retro_rows = conn.execute(
                "SELECT retro_id, season_label, period_start, period_end, "
                "narrative, key_learnings "
                "FROM season_retrospectives WHERE user_id = ? ORDER BY retro_id",
                [user_id],
            ).fetchall()
            retro_columns = [desc[0] for desc in conn.description]
            result["retrospectives"] = [
                self._row_to_dict(retro_columns, row) for row in retro_rows
            ]

            return result

    def list_athlete_profile_versions(
        self, user_id: str = "default", limit: int = 5
    ) -> list[dict[str, Any]]:
        """List recent athlete profile snapshots (metadata only), newest first.

        Every ``save_athlete_profile`` appends a JSON snapshot of the whole
        profile to ``athlete_profile_versions``; the normalized tables keep the
        latest canonical state. This exposes the overwritten history as a
        lightweight index: the snapshots themselves are large (tens of thousands
        of characters), so ``profile_data`` is deliberately not returned here.
        Fetch one version in full via :meth:`get_athlete_profile_version`.

        Args:
            user_id: Profile owner identifier (defaults to ``"default"``).
            limit: Maximum number of versions to return (default 5).

        Returns:
            A list of ``{version_id, user_id, created_at, current_focus,
            focus_notes_chars, n_goals, n_retrospectives}`` dicts ordered
            ``created_at`` DESC (ties broken by ``version_id`` DESC).
            ``created_at`` is converted to ``str``; the summary fields are
            derived from the decoded snapshot and fall back to ``0``/``None``
            when a key is missing. Empty when no version exists.
        """
        with self._get_connection() as conn:
            rows = conn.execute(
                "SELECT version_id, user_id, created_at, profile_data "
                "FROM athlete_profile_versions WHERE user_id = ? "
                "ORDER BY created_at DESC, version_id DESC LIMIT ?",
                [user_id, limit],
            ).fetchall()
            return [self._profile_version_summary(row) for row in rows]

    def get_athlete_profile_version(
        self, version_id: int, user_id: str = "default"
    ) -> dict[str, Any] | None:
        """Get one athlete profile snapshot in full.

        Args:
            version_id: Version identifier from
                :meth:`list_athlete_profile_versions`.
            user_id: Profile owner identifier (defaults to ``"default"``).

        Returns:
            ``{version_id, user_id, created_at, profile_data}`` where
            ``profile_data`` is the snapshot JSON-decoded back into a dict and
            ``created_at`` is converted to ``str``, or ``None`` when no such
            version exists for the user.
        """
        with self._get_connection() as conn:
            row = conn.execute(
                "SELECT version_id, user_id, created_at, profile_data "
                "FROM athlete_profile_versions "
                "WHERE version_id = ? AND user_id = ?",
                [version_id, user_id],
            ).fetchone()

            if row is None:
                return None

            columns = [desc[0] for desc in conn.description]
            return self._profile_version_row_to_dict(columns, row)

    def get_weekly_review(
        self, week_start_date: str | None = None, user_id: str = "default"
    ) -> dict[str, Any] | None:
        """Get the latest version of a single weekly review record.

        Weekly reviews are versioned: each save appends a new row, so a given
        week may have several rows. This returns the latest version (highest
        ``created_at``).

        Args:
            week_start_date: Week start (``YYYY-MM-DD``). When ``None``, the
                latest version of the most recent week (highest
                ``week_start_date``) is returned.
            user_id: Profile owner identifier (defaults to ``"default"``).

        Returns:
            A dict with the review columns (date/timestamp values converted to
            ``str``) where ``review_data`` is JSON-decoded back into a dict, or
            ``None`` when no matching review exists. ``review_data.verdict`` is
            derived from the week's prescriptions (see :meth:`_attach_verdict`).
        """
        with self._get_connection() as conn:
            select_cols = (
                "review_id, user_id, week_start_date, week_end_date, review_date, "
                "review_data, created_at, agent_name, agent_version "
                "FROM weekly_reviews WHERE user_id = ?"
            )
            if week_start_date is None:
                row = conn.execute(
                    f"SELECT {select_cols} "
                    "ORDER BY week_start_date DESC, created_at DESC LIMIT 1",
                    [user_id],
                ).fetchone()
            else:
                row = conn.execute(
                    f"SELECT {select_cols} AND week_start_date = ? "
                    "ORDER BY created_at DESC LIMIT 1",
                    [user_id, week_start_date],
                ).fetchone()

            if row is None:
                return None

            columns = [desc[0] for desc in conn.description]
            return self._attach_verdict(conn, self._review_row_to_dict(columns, row))

    def list_weekly_reviews(
        self, limit: int = 8, user_id: str = "default"
    ) -> list[dict[str, Any]]:
        """List recent weekly reviews (latest version per week) in week order.

        Weekly reviews are versioned (multiple rows per week). This deduplicates
        to the latest version per week before applying the limit.

        Args:
            limit: Maximum number of reviews to return (default 8).
            user_id: Profile owner identifier (defaults to ``"default"``).

        Returns:
            A list of review dicts (newest week first, latest version per week).
            Each ``review_data`` is JSON-decoded back into a dict and its
            ``verdict`` is derived from the week's prescriptions.
        """
        with self._get_connection() as conn:
            rows = conn.execute(
                "SELECT review_id, user_id, week_start_date, week_end_date, "
                "review_date, review_data, created_at, agent_name, agent_version "
                "FROM weekly_reviews WHERE user_id = ? "
                "QUALIFY ROW_NUMBER() OVER ("
                "PARTITION BY week_start_date ORDER BY created_at DESC) = 1 "
                "ORDER BY week_start_date DESC LIMIT ?",
                [user_id, limit],
            ).fetchall()
            columns = [desc[0] for desc in conn.description]
            return [
                self._attach_verdict(conn, self._review_row_to_dict(columns, row))
                for row in rows
            ]

    def list_weekly_review_versions(
        self, week_start_date: str, user_id: str = "default"
    ) -> list[dict[str, Any]]:
        """List all versions of a weekly review for a given week.

        Args:
            week_start_date: Week start (``YYYY-MM-DD``).
            user_id: Profile owner identifier (defaults to ``"default"``).

        Returns:
            A list of every version saved for the week, newest first
            (``created_at`` DESC). Each ``review_data`` is JSON-decoded back into
            a dict and carries the verdict of *its own* prescription batch (the
            week's canonical batch when the version has none). Empty when no
            review exists for the week.
        """
        with self._get_connection() as conn:
            rows = conn.execute(
                "SELECT review_id, user_id, week_start_date, week_end_date, "
                "review_date, review_data, created_at, agent_name, agent_version "
                "FROM weekly_reviews WHERE user_id = ? AND week_start_date = ? "
                "ORDER BY created_at DESC",
                [user_id, week_start_date],
            ).fetchall()
            columns = [desc[0] for desc in conn.description]
            return [
                self._attach_verdict(conn, self._review_row_to_dict(columns, row))
                for row in rows
            ]

    def get_symptoms(
        self,
        start_date: str,
        end_date: str,
        user_id: str = "default",
        body_region: str | None = None,
    ) -> list[dict[str, Any]]:
        """List the symptom (pain / niggle) reports in a date range.

        Rows with ``severity`` 0 are returned like any other: they record that
        the athlete was asked and reported nothing, which is what distinguishes
        "no pain" from "not asked" (issue #1220).

        Args:
            start_date: Range start, inclusive (``YYYY-MM-DD``).
            end_date: Range end, inclusive (``YYYY-MM-DD``).
            user_id: Profile owner identifier (defaults to ``"default"``).
            body_region: Optional region filter (e.g. ``"calf"``). When None,
                every region is returned.

        Returns:
            Row dicts ordered by ``date`` ascending (then ``symptom_id``), with
            date/timestamp values converted to ``str``. Empty when nothing
            matches or the table is missing (databases older than the
            migration).
        """
        where = "user_id = ? AND date BETWEEN ? AND ?"
        params: list[Any] = [user_id, start_date, end_date]
        if body_region is not None:
            where += " AND body_region = ?"
            params.append(body_region)

        with self._get_connection() as conn:
            try:
                result = conn.execute(
                    "SELECT symptom_id, user_id, date, body_region, side, "
                    "severity, phase, activity_id, note, created_at "
                    f"FROM athlete_symptoms WHERE {where} "
                    "ORDER BY date, symptom_id",
                    params,
                )
                rows = result.fetchall()
            except duckdb.Error:
                logger.debug("athlete_symptoms unavailable; returning no symptoms")
                return []
            columns = [desc[0] for desc in result.description]
            return [self._row_to_dict(columns, row) for row in rows]

    def get_activity_context(
        self,
        activity_ids: list[int] | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
        user_id: str = "default",
        said_only: bool = False,
    ) -> list[dict[str, Any]]:
        """List the athlete-stated facts about activities.

        ``activity_context`` is append-only (issue #1596). Rows listed in a
        newer row's ``replaces_context_ids`` are hidden. Of the rest, a
        single-valued kind (``SINGLE_VALUED_KINDS``: one answer per run, so a
        restatement is a correction) returns only its newest row per
        ``(activity_id, kind)``; every other kind returns all its rows, because
        one run can carry several distinct facts of that kind. Each row carries
        ``activity_date`` joined from ``activities`` (``None`` when the activity
        is not ingested).

        Args:
            activity_ids: Optional activity filter.
            start_date: Optional range start on ``activity_date``, inclusive.
            end_date: Optional range end on ``activity_date``, inclusive.
            user_id: Profile owner identifier (defaults to ``"default"``).
            said_only: Leave inferred rows out before the newest row is picked,
                so that a later guess does not hide what the athlete said.

        Returns:
            Row dicts ordered by ``activity_date``, ``activity_id``, ``kind``
            and save order, with date/timestamp values converted to ``str``.
            Empty when nothing matches or the table is missing (databases older
            than the migration).
        """
        from garmin_mcp.database.activity_context_kinds import SINGLE_VALUED_KINDS

        where = "c.user_id = ?"
        params: list[Any] = [user_id]
        if activity_ids is not None:
            if not activity_ids:
                return []
            placeholders = ", ".join("?" for _ in activity_ids)
            where += f" AND c.activity_id IN ({placeholders})"
            params.extend(activity_ids)
        if start_date is not None:
            where += " AND a.activity_date >= CAST(? AS DATE)"
            params.append(start_date)
        if end_date is not None:
            where += " AND a.activity_date <= CAST(? AS DATE)"
            params.append(end_date)
        if said_only:
            where += " AND c.source = 'athlete_stated'"

        singles = sorted(SINGLE_VALUED_KINDS)
        single_placeholders = ", ".join("?" for _ in singles)

        with self._get_connection() as conn:
            try:
                column_row = conn.execute(
                    "SELECT COUNT(*) FROM information_schema.columns "
                    "WHERE table_name = 'activity_context' "
                    "AND column_name = 'replaces_context_ids'"
                ).fetchone()
                has_replaces = bool(column_row and column_row[0])
                retired = (
                    " AND c.context_id NOT IN ("
                    "SELECT UNNEST(r.replaces_context_ids) FROM activity_context r "
                    "WHERE r.user_id = c.user_id "
                    "AND r.replaces_context_ids IS NOT NULL)"
                    if has_replaces
                    else ""
                )
                result = conn.execute(
                    "SELECT c.context_id, c.user_id, c.activity_id, "
                    "a.activity_date, c.kind, c.value, c.load_kg, c.source, "
                    "c.note, c.created_at "
                    "FROM activity_context c "
                    "LEFT JOIN activities a ON a.activity_id = c.activity_id "
                    f"WHERE {where}{retired} "
                    f"QUALIFY c.kind NOT IN ({single_placeholders}) "
                    "OR ROW_NUMBER() OVER ("
                    "PARTITION BY c.activity_id, c.kind "
                    "ORDER BY c.created_at DESC, c.context_id DESC) = 1 "
                    "ORDER BY a.activity_date NULLS LAST, c.activity_id, c.kind, "
                    "c.created_at, c.context_id",
                    [*params, *singles],
                )
                rows = result.fetchall()
            except duckdb.Error:
                logger.debug("activity_context unavailable; returning no context")
                return []
            columns = [desc[0] for desc in result.description]
            return [self._row_to_dict(columns, row) for row in rows]

    def get_coaching_rules(
        self,
        scopes: list[str] | None = None,
        user_id: str = "default",
        include_inactive: bool = False,
    ) -> list[dict[str, Any]]:
        """List the athlete-specific coaching rules.

        Args:
            scopes: Optional scope filter (e.g. ``["checkin"]``). Rules with
                scope ``"all"`` are always included when a filter is given.
                When None, every scope is returned.
            user_id: Profile owner identifier (defaults to ``"default"``).
            include_inactive: Also return deactivated rules.

        Returns:
            Row dicts ordered by ``rule_id``, with date/timestamp values
            converted to ``str``. Empty when nothing matches or the table is
            missing (databases older than the migration).
        """
        where = "user_id = ?"
        params: list[Any] = [user_id]
        if scopes is not None:
            wanted = sorted({*scopes, "all"})
            placeholders = ", ".join("?" for _ in wanted)
            where += f" AND scope IN ({placeholders})"
            params.extend(wanted)
        if not include_inactive:
            where += " AND active"

        with self._get_connection() as conn:
            try:
                result = conn.execute(
                    "SELECT rule_id, user_id, scope, rule_text, rationale, "
                    "origin_date, active, created_at, deactivated_at "
                    f"FROM coaching_rules WHERE {where} ORDER BY rule_id",
                    params,
                )
                rows = result.fetchall()
            except duckdb.Error:
                logger.debug("coaching_rules unavailable; returning no rules")
                return []
            columns = [desc[0] for desc in result.description]
            return [self._row_to_dict(columns, row) for row in rows]

    def _prescription_rows(
        self, conn: Any, where: str, params: list[Any]
    ) -> list[dict[str, Any]]:
        """Fetch the highest-batch prescription rows matching ``where``.

        Args:
            conn: Open connection (the caller's, so no extra file handle).
            where: Predicate after ``user_id = ?`` (``?`` placeholders).
            params: Parameters for the outer and the inner (MAX) query.

        Returns:
            Row dicts ordered by ``date``; empty when nothing matches or the
            table/column is missing (databases older than the migration).
        """
        try:
            result = conn.execute(
                f"SELECT {_VERDICT_PRESCRIPTION_COLUMNS} FROM weekly_prescriptions "
                f"WHERE user_id = ? AND {where} AND batch_id = ("
                "  SELECT MAX(batch_id) FROM weekly_prescriptions "
                f"  WHERE user_id = ? AND {where}"
                ") ORDER BY date, prescription_id",
                params,
            )
            rows = result.fetchall()
        except duckdb.Error:
            logger.debug("weekly_prescriptions unavailable; verdict stays stored")
            return []
        columns = [desc[0] for desc in result.description]
        return [prescription_row_to_dict(columns, row) for row in rows]

    def _attach_verdict(self, conn: Any, record: dict[str, Any]) -> dict[str, Any]:
        """Derive ``review_data.verdict`` from the week's prescriptions.

        The per-day plan lives in ``weekly_prescriptions`` only (Issue #1021),
        so the verdict is resolved in three steps: the batch linked to this
        review version, else the week's canonical batch (a prose-only revision
        appends a version without a new batch), else the stored payload for
        reviews written before the split.

        Args:
            conn: Open connection (the caller's).
            record: A decoded review row; mutated in place and returned.

        Returns:
            ``record`` with ``review_data.verdict``, ``verdict_source``
            (``"prescriptions"`` / ``"stored"``) and ``prescription_batch_id``
            set. A ``None`` ``review_data`` is left untouched.
        """
        review_data = record.get("review_data")
        if not isinstance(review_data, dict):
            return record

        user_id = record.get("user_id") or "default"
        rows: list[dict[str, Any]] = []
        review_id = record.get("review_id")
        if review_id is not None:
            rows = self._prescription_rows(
                conn, "review_id = ?", [user_id, review_id, user_id, review_id]
            )
        week_start_date = record.get("week_start_date")
        if not rows and week_start_date is not None:
            rows = self._prescription_rows(
                conn,
                "week_start_date = CAST(? AS DATE)",
                [user_id, week_start_date, user_id, week_start_date],
            )

        if rows:
            review_data["verdict"] = verdict_from_prescriptions(rows)
            review_data["verdict_source"] = "prescriptions"
            review_data["prescription_batch_id"] = rows[0].get("batch_id")
        else:
            review_data["verdict_source"] = "stored"
            review_data["prescription_batch_id"] = None
        return record

    @classmethod
    def _profile_version_row_to_dict(
        cls, columns: list[str], row: tuple
    ) -> dict[str, Any]:
        """Convert an athlete_profile_versions row, JSON-decoding the snapshot."""
        record = cls._row_to_dict(columns, row)
        raw = record.get("profile_data")
        record["profile_data"] = json.loads(raw) if raw is not None else None
        return record

    @classmethod
    def _profile_version_summary(cls, row: tuple) -> dict[str, Any]:
        """Summarize a ``(version_id, user_id, created_at, profile_data)`` row.

        The snapshot is decoded only to derive size/shape hints; sparse or
        unexpected payloads degrade to ``0``/``None`` instead of raising.
        """
        version_id, user_id, created_at, raw = row
        snapshot = json.loads(raw) if raw is not None else None
        if not isinstance(snapshot, dict):
            snapshot = {}

        focus_notes = snapshot.get("focus_notes")
        goals = snapshot.get("goals")
        retrospectives = snapshot.get("retrospectives")

        return {
            "version_id": version_id,
            "user_id": user_id,
            "created_at": str(created_at) if created_at is not None else None,
            "current_focus": snapshot.get("current_focus"),
            "focus_notes_chars": (
                len(focus_notes) if isinstance(focus_notes, str) else 0
            ),
            "n_goals": len(goals) if isinstance(goals, list) else 0,
            "n_retrospectives": (
                len(retrospectives) if isinstance(retrospectives, list) else 0
            ),
        }

    @classmethod
    def _review_row_to_dict(cls, columns: list[str], row: tuple) -> dict[str, Any]:
        """Convert a weekly_reviews row, JSON-decoding ``review_data``."""
        record = cls._row_to_dict(columns, row)
        raw = record.get("review_data")
        record["review_data"] = json.loads(raw) if raw is not None else None
        return record

    @staticmethod
    def _row_to_dict(columns: list[str], row: tuple) -> dict[str, Any]:
        """Zip a row into a dict, converting date/datetime values to str."""
        import datetime as _dt

        record: dict[str, Any] = {}
        for col, value in zip(columns, row, strict=False):
            if isinstance(value, _dt.date | _dt.datetime):
                record[col] = str(value)
            else:
                record[col] = value
        return record
