"""Training-load (ACWR) DB reader.

Computes the Acute:Chronic Workload Ratio (ACWR), an established injury-risk
proxy, directly from ``activities``. The load metric is **distance only** in v1:
the daily load is the sum of ``total_distance_km`` for that day.

Why distance, not HR/TRIMP: ``avg_heart_rate`` is null for many older-device
activities, and HR/TRIMP weighting depends on max/rest HR (which clashes with the
project's "no HR formulas" stance). Distance-based ACWR needs only
``total_distance_km`` + ``activity_date``, so it is robust and HR-independent.
HR/duration weighting (TRIMP-style) is a deliberate follow-up.

ACWR = acute (last-7-day load sum) / chronic (last-28-day load sum / 4 = weekly
average). Status thresholds: <0.8 ``undertraining`` / 0.8-1.3 ``optimal`` /
1.3-1.5 ``caution`` / >1.5 ``high_risk``; chronic == 0 -> ``insufficient_data``
with ``acwr = None``.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, timedelta
from typing import Any

from garmin_mcp.analysis.build_baseline import (
    compute_build_baseline,
    window_composition,
)
from garmin_mcp.database.readers.base import BaseDBReader
from garmin_mcp.database.readers.plan import PlanReader
from garmin_mcp.utils.week import get_week_start_day, week_start

logger = logging.getLogger(__name__)

LOAD_METRIC = "distance_km"

# Completed weeks searched for registered build weeks (Issue #1567).
_BASELINE_LOOKBACK_WEEKS = 26

# Status thresholds on the ACWR value (acute / chronic-weekly).
_UNDERTRAINING_MAX = 0.8
_OPTIMAL_MAX = 1.3
_CAUTION_MAX = 1.5


_SAFE_BAND_JA = f"{_UNDERTRAINING_MAX}〜{_OPTIMAL_MAX}"

# Japanese label per chronic-window week kind (``window_composition``).
_WEEK_KIND_JA: dict[str, str] = {
    "recovery": "回復期",
    "taper": "テーパー",
    "cutback": "カットバック",
    "race": "レース",
    "base": "基礎期",
    "peak": "ピーク期",
    "unregistered": "未登録",
}
_BUILD_KIND = "build"


def _phase_sentence(
    build_baseline: dict[str, Any] | None, composition: list[dict[str, Any]]
) -> str | None:
    """One sentence on the window composition and the build-baseline ratio.

    Issue #1571: the ACWR reason says why to hold back; this sentence adds what
    the 28-day denominator is made of and how the acute load compares with the
    registered build weeks. ``None`` unless ``build_baseline.status == "ok"``.
    """
    if not isinstance(build_baseline, dict) or build_baseline.get("status") != "ok":
        return None
    ratio = build_baseline.get("ratio")
    if ratio is None:
        return None
    others = [
        str(w.get("kind") or "unregistered")
        for w in composition
        if str(w.get("kind") or "") != _BUILD_KIND
    ]
    tail = f"ビルド期の基準比では {float(ratio):.2f} 倍です。"
    if not others:
        return f"28日の分母はすべてビルド週で、{tail}"
    labels: list[str] = []
    for kind in others:
        label = _WEEK_KIND_JA.get(kind, kind)
        if label not in labels:
            labels.append(label)
    return f"28日の分母のうち{len(others)}週は{'・'.join(labels)}で、{tail}"


def _classify(
    acwr: float | None,
    build_baseline: dict[str, Any] | None = None,
    composition: list[dict[str, Any]] | None = None,
) -> tuple[str, str | None]:
    """Map an ACWR value to its injury-risk status and the reason it applies.

    The reason (Issue #1524) lets a conservative gate say why it applies now:
    the ratio, the safe band and what would move it back. ``None`` for
    ``optimal`` (no gate) and ``insufficient_data`` (no chronic load to judge).
    When the build baseline is ``ok`` the reason gains one sentence with the
    chronic-window composition and the build-baseline ratio (Issue #1571); the
    status never depends on it.

    Returns:
        ``(status, reason_ja)`` where status is undertraining / optimal /
        caution / high_risk / insufficient_data.
    """
    if acwr is None:
        return "insufficient_data", None
    if _UNDERTRAINING_MAX <= acwr <= _OPTIMAL_MAX:
        return "optimal", None
    ratio = f"{acwr:.2f}"
    phase = _phase_sentence(build_baseline, composition or [])
    if acwr < _UNDERTRAINING_MAX:
        status = "undertraining"
        reason = (
            f"直近7日の距離が過去28日の週平均の {ratio} 倍で、安全域 "
            f"{_SAFE_BAND_JA} を下回っています。週平均に近い距離に戻すと比が "
            f"{_UNDERTRAINING_MAX} 以上に戻ります。"
        )
    else:
        status = "caution" if acwr <= _CAUTION_MAX else "high_risk"
        reason = (
            f"直近7日の距離が過去28日の週平均の {ratio} 倍で、安全域 "
            f"{_SAFE_BAND_JA} を超えています。急な距離の増加は故障リスクを上げるため、"
            f"次の7日の距離を抑えて比が {_OPTIMAL_MAX} 以下に戻れば解除されます。"
        )
    return status, reason + phase if phase else reason


def _acwr_from_loads(acute_7d: float, chronic_28d_total: float) -> float | None:
    """Compute ACWR from a 7-day acute sum and a 28-day chronic total.

    Chronic is normalized to a weekly average (28-day total / 4). Returns
    ``None`` when the chronic weekly average is zero (no baseline).
    """
    chronic_weekly = chronic_28d_total / 4.0
    if chronic_weekly == 0:
        return None
    return acute_7d / chronic_weekly


class TrainingLoadReader(BaseDBReader):
    """Reads distance-based training load (ACWR) from DuckDB ``activities``."""

    def get_acwr(self, end_date: str | None = None) -> dict[str, Any]:
        """Compute the ACWR as of ``end_date`` (inclusive).

        The daily load is the sum of ``total_distance_km`` for that day (days
        with no activity contribute 0). Acute = the last-7-day load sum (the 7
        days ending on ``end_date``); chronic = the last-28-day load sum divided
        by 4 (the weekly average).

        Args:
            end_date: ``YYYY-MM-DD`` reference day. Defaults to the latest
                ``activity_date`` in ``activities`` (None when the table is
                empty, which yields ``insufficient_data``).

        Returns:
            Dict with keys:
            - ``end_date``: ``YYYY-MM-DD`` | None
            - ``acute_load_7d``: float (km in the last 7 days)
            - ``chronic_load_28d_weekly``: float (last-28-day km / 4)
            - ``acwr``: float | None (None when chronic weekly == 0)
            - ``status``: undertraining | optimal | caution | high_risk |
              insufficient_data
            - ``reason_ja``: str | None -- the ratio, the safe band and what
              would move it back; None for optimal / insufficient_data
            - ``load_metric``: ``"distance_km"``
            - ``build_baseline``: dict | None -- the mean weekly km of the most
              recent registered build weeks and ``acute / that`` (Issue
              #1567, see ``analysis.build_baseline``). Reported beside the ACWR;
              ``acwr`` / ``status`` never use it. None when there is no data.
            - ``window_composition``: list of {week_start, load_km, kind} for
              the 4 calendar weeks inside the chronic window (kind = build /
              cutback / taper / race / recovery / ... / unregistered)
        """
        resolved_end = self._resolve_end_date(end_date)
        if resolved_end is None:
            return {
                "end_date": None,
                "acute_load_7d": 0.0,
                "chronic_load_28d_weekly": 0.0,
                "acwr": None,
                "status": "insufficient_data",
                "reason_ja": None,
                "load_metric": LOAD_METRIC,
                "build_baseline": None,
                "window_composition": [],
            }

        # 28-day window ending on resolved_end (inclusive): 28 days total.
        chronic_start = resolved_end - timedelta(days=27)
        acute_start = resolved_end - timedelta(days=6)

        daily = self._daily_loads(chronic_start, resolved_end)
        chronic_total = sum(daily.values())
        acute_total = sum(km for day, km in daily.items() if day >= acute_start)

        acwr = _acwr_from_loads(acute_total, chronic_total)
        build_baseline, composition = self._phase_context(resolved_end, acute_total)
        status, reason_ja = _classify(acwr, build_baseline, composition)

        return {
            "end_date": resolved_end.strftime("%Y-%m-%d"),
            "acute_load_7d": round(acute_total, 2),
            "chronic_load_28d_weekly": round(chronic_total / 4.0, 2),
            "acwr": round(acwr, 2) if acwr is not None else None,
            "status": status,
            "reason_ja": reason_ja,
            "load_metric": LOAD_METRIC,
            "build_baseline": build_baseline,
            "window_composition": composition,
        }

    def _phase_context(
        self, resolved_end: date, acute_total: float
    ) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        """Build baseline and chronic-window composition (Issue #1567).

        Reported beside the raw ACWR, never folded into it. Weekly loads are
        calendar weeks aligned to ``athlete_profile.week_start_day``; the
        newest (partial, current) week is left out of the baseline because it
        overlaps the acute window, and is the last row of the composition.
        """
        with self._get_connection() as conn:
            start_day = get_week_start_day(conn)

        current_week_start = week_start(resolved_end, start_day)
        n_weeks = _BASELINE_LOOKBACK_WEEKS + 1
        oldest_week_start = current_week_start - timedelta(days=7 * (n_weeks - 1))
        daily = self._daily_loads(oldest_week_start, resolved_end)

        weekly_loads: list[dict[str, Any]] = []
        for i in range(n_weeks - 1, -1, -1):
            bucket_start = current_week_start - timedelta(days=7 * i)
            bucket_end = min(bucket_start + timedelta(days=6), resolved_end)
            load = sum(
                km for day, km in daily.items() if bucket_start <= day <= bucket_end
            )
            weekly_loads.append(
                {
                    "week_start": bucket_start.strftime("%Y-%m-%d"),
                    "load_km": round(load, 2),
                }
            )

        blocks = PlanReader(str(self.db_path)).get_training_blocks()
        baseline = compute_build_baseline(
            weekly_loads[:-1],
            blocks,
            acute_total,
            lookback_weeks=_BASELINE_LOOKBACK_WEEKS,
        )
        return baseline, window_composition(weekly_loads, blocks)

    def get_load_trend(
        self, lookback_weeks: int = 12, end_date: str | None = None
    ) -> dict[str, Any]:
        """Return the weekly load and ACWR over the trailing ``lookback_weeks``.

        Buckets are **calendar weeks** aligned to the configured week-start day
        (``athlete_profile.week_start_day``; Monday by default). The most recent
        bucket runs from its week-start through ``end_date`` and is therefore a
        partial week when ``end_date`` is not the last day of the week. Older
        buckets are full 7-day calendar weeks. The ACWR of a week is the one
        :meth:`get_acwr` gives on that bucket's last day: the 7 days ending there
        over the weekly average of the 28 days ending there. For a full week
        those 7 days are the week itself; for the partial one they reach back
        into the week before, so a Wednesday is not read as undertraining.
        ``load_km`` stays the calendar week's own distance.

        Each bucket also carries ``longest_run_sec``: that week's longest run
        (``max(total_time_seconds)``, ``None`` when the week has no run). It is
        the long-run axis of the cutback cycle (Issue #927) -- the long run is
        extended even in light weeks, so the volume series alone under-counts
        the accumulated long-run stress.

        Args:
            lookback_weeks: Number of trailing weekly buckets (default 12).
            end_date: ``YYYY-MM-DD`` reference day. Defaults to the latest
                ``activity_date`` in ``activities``.

        Returns:
            Dict with keys:
            - ``weeks``: list of {week_start (YYYY-MM-DD), load_km, acwr
              (float | None), status, longest_run_sec (int | None)} ordered
              oldest -> newest
            - ``load_metric``: ``"distance_km"``
        """
        resolved_end = self._resolve_end_date(end_date)
        if resolved_end is None or lookback_weeks <= 0:
            return {"weeks": [], "load_metric": LOAD_METRIC}

        with self._get_connection() as conn:
            start_day = get_week_start_day(conn)

        # Newest bucket starts on the week-start day of resolved_end; older
        # buckets step back 7 days each.
        current_week_start = week_start(resolved_end, start_day)
        oldest_week_start = current_week_start - timedelta(
            days=7 * (lookback_weeks - 1)
        )
        # Pull every daily load once: from 27 days before the oldest bucket's
        # last day (for that bucket's chronic window) through resolved_end.
        history_start = oldest_week_start - timedelta(days=27)
        daily = self._daily_loads(history_start, resolved_end)
        # Long-run axis (Issue #927): only the buckets themselves need it, so
        # this window starts at the oldest bucket (no chronic prelude).
        daily_longest = self._daily_longest_run_sec(oldest_week_start, resolved_end)

        weeks: list[dict[str, Any]] = []
        # Iterate oldest -> newest so the array reads chronologically.
        for i in range(lookback_weeks - 1, -1, -1):
            bucket_start = current_week_start - timedelta(days=7 * i)
            # The newest bucket is capped at resolved_end (a partial week);
            # older buckets are full calendar weeks.
            bucket_end = min(bucket_start + timedelta(days=6), resolved_end)
            chronic_start = bucket_end - timedelta(days=27)
            acute_start = bucket_end - timedelta(days=6)

            week_total = sum(
                km for day, km in daily.items() if bucket_start <= day <= bucket_end
            )
            acute_total = sum(
                km for day, km in daily.items() if acute_start <= day <= bucket_end
            )
            chronic_total = sum(
                km for day, km in daily.items() if chronic_start <= day <= bucket_end
            )
            acwr = _acwr_from_loads(acute_total, chronic_total)

            bucket_longest = [
                sec
                for day, sec in daily_longest.items()
                if bucket_start <= day <= bucket_end
            ]

            weeks.append(
                {
                    "week_start": bucket_start.strftime("%Y-%m-%d"),
                    "load_km": round(week_total, 2),
                    "acwr": round(acwr, 2) if acwr is not None else None,
                    # Per-week buckets carry the status only; the reason is
                    # the current snapshot's (get_acwr) to quote.
                    "status": _classify(acwr)[0],
                    "longest_run_sec": max(bucket_longest) if bucket_longest else None,
                }
            )

        return {"weeks": weeks, "load_metric": LOAD_METRIC}

    def get_proven_long_run(
        self, before_date: str, lookback_days: int = 180
    ) -> dict[str, Any] | None:
        """The longest run already run in the window before ``before_date``.

        The long-run cutback streak counts only extensions beyond this run
        (Issue #1568): a ladder climbing back inside a distance the athlete has
        already run is not new stress. The window is ``[before_date -
        lookback_days, before_date)``, so a distance proven more than about six
        months ago no longer exempts a step. Races are included.

        Args:
            before_date: ``YYYY-MM-DD``; the run must be strictly earlier.
            lookback_days: Window length in days (default 180).

        Returns:
            ``{"duration_sec", "distance_km", "activity_date"}`` of the run
            with the longest ``total_time_seconds`` (ties: the later date), or
            ``None`` when the window holds no run with a duration.
        """
        end = datetime.strptime(before_date, "%Y-%m-%d").date()
        start = end - timedelta(days=lookback_days)
        with self._get_connection() as conn:
            row = conn.execute(
                """
                SELECT total_time_seconds, total_distance_km, activity_date
                FROM activities
                WHERE activity_date >= ? AND activity_date < ?
                  AND total_time_seconds IS NOT NULL
                  AND total_time_seconds > 0
                ORDER BY total_time_seconds DESC, activity_date DESC
                LIMIT 1
                """,
                [start.strftime("%Y-%m-%d"), end.strftime("%Y-%m-%d")],
            ).fetchone()
        if row is None:
            return None
        duration_sec, distance_km, activity_date = row
        return {
            "duration_sec": int(duration_sec),
            "distance_km": (
                round(float(distance_km), 2) if distance_km is not None else None
            ),
            "activity_date": str(activity_date)[:10],
        }

    def _resolve_end_date(self, end_date: str | None) -> date | None:
        """Return the reference end date as a ``date``.

        When ``end_date`` is given, parse it. Otherwise fall back to the latest
        ``activity_date`` in ``activities`` (None when the table is empty).
        """
        if end_date is not None:
            return datetime.strptime(end_date, "%Y-%m-%d").date()

        with self._get_connection() as conn:
            row = conn.execute("SELECT max(activity_date) FROM activities").fetchone()
        if row is None or row[0] is None:
            return None
        latest = row[0]
        # DuckDB returns datetime.date for a DATE column.
        return (
            latest
            if isinstance(latest, date)
            else datetime.strptime(str(latest), "%Y-%m-%d").date()
        )

    def _daily_loads(self, start: date, end: date) -> dict[date, float]:
        """Sum ``total_distance_km`` per day in ``[start, end]`` (single query).

        Days with no activity are simply absent from the mapping (treated as 0
        load by callers). HR-independent: never reads ``avg_heart_rate``.
        """
        with self._get_connection() as conn:
            rows = conn.execute(
                """
                SELECT activity_date, COALESCE(sum(total_distance_km), 0.0)
                FROM activities
                WHERE activity_date BETWEEN ? AND ?
                GROUP BY activity_date
                """,
                [start.strftime("%Y-%m-%d"), end.strftime("%Y-%m-%d")],
            ).fetchall()

        loads: dict[date, float] = {}
        for activity_date, total_km in rows:
            day = (
                activity_date
                if isinstance(activity_date, date)
                else datetime.strptime(str(activity_date), "%Y-%m-%d").date()
            )
            loads[day] = float(total_km or 0.0)
        return loads

    def _daily_longest_run_sec(self, start: date, end: date) -> dict[date, int]:
        """Longest run duration (seconds) per day in ``[start, end]``.

        ``max(total_time_seconds)`` per ``activity_date`` (single query). Days
        with no run -- and days whose runs all have a null duration -- are
        absent from the mapping, so callers report ``None`` for that week.
        """
        with self._get_connection() as conn:
            rows = conn.execute(
                """
                SELECT activity_date, max(total_time_seconds)
                FROM activities
                WHERE activity_date BETWEEN ? AND ?
                GROUP BY activity_date
                """,
                [start.strftime("%Y-%m-%d"), end.strftime("%Y-%m-%d")],
            ).fetchall()

        longest: dict[date, int] = {}
        for activity_date, max_seconds in rows:
            if max_seconds is None:
                continue
            day = (
                activity_date
                if isinstance(activity_date, date)
                else datetime.strptime(str(activity_date), "%Y-%m-%d").date()
            )
            longest[day] = int(max_seconds)
        return longest
