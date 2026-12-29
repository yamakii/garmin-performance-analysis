"""Build a DuckDB of made-up runs that covers the thin and odd days.

The weekly look at the Web app (docs/maintenance-routines.md) opens every page
against this database. The fixture run of ``generate_verification_db.py`` is a
single complete run, and the pages that broke were the ones with little to show
(#1833) or a race on them (#1840), so each scenario here leaves something out.
Every value is made up; nothing comes from the athlete's data.

Usage:
    uv run --directory packages/garmin-web python tests/scenario_db.py \\
        --output /tmp/web-sweep/full/database/garmin_performance.duckdb \\
        [--kind full|sparse|empty]

Prints one ``name<TAB>activity_id`` line per scenario run.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import math
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import duckdb

STRUCTURE = [
    {"step_type": "warmup", "duration_minutes": 12, "hr_high": 150},
    {
        "repeat_count": 4,
        "steps": [
            {
                "step_type": "run",
                "duration_minutes": 5,
                "pace_low_s_per_km": 310,
                "pace_high_s_per_km": 316,
            },
            {"step_type": "recovery", "duration_seconds": 60},
        ],
    },
    {"step_type": "cooldown", "duration_minutes": 8, "hr_high": 150},
]


def insert(conn: duckdb.DuckDBPyConnection, table: str, **values: Any) -> None:
    """Insert one row, naming only the columns the scenario fills."""
    columns = ", ".join(values)
    marks = ", ".join("?" for _ in values)
    conn.execute(
        f"INSERT INTO {table} ({columns}) VALUES ({marks})", list(values.values())
    )


def row_id(activity_id: int) -> int:
    """A 32-bit id for the tables that number their own rows."""
    return activity_id // 1_000_000_000 * 1000 + activity_id % 1000


def add_form(conn: duckdb.DuckDBPyConnection, activity_id: int, off_pct: float) -> None:
    """Store the form evaluation, ground contact ``off_pct`` % off expected."""
    wobble = activity_id % 5 - 2  # the runner's ordinary spread, -2..2
    gct = 248.0 * (1 + (off_pct + wobble * 0.6) / 100)
    insert(
        conn,
        "form_evaluations",
        eval_id=row_id(activity_id),
        activity_id=activity_id,
        gct_ms_expected=248.0,
        gct_ms_actual=gct,
        gct_delta_pct=(gct / 248.0 - 1) * 100,
        vo_cm_expected=7.9,
        vo_cm_actual=7.9 + wobble * 0.05,
        vo_delta_cm=wobble * 0.05,
        vr_pct_expected=8.2,
        vr_pct_actual=8.2 + wobble * 0.05,
        vr_delta_pct=wobble * 0.6,
        cadence_expected=176.0,
        cadence_actual=176.0 + wobble,
        cadence_delta_pct=wobble / 1.76,
        power_efficiency_score=wobble * 0.01,
    )


def add_run(
    conn: duckdb.DuckDBPyConnection,
    activity_id: int,
    day: date,
    km: float,
    pace: int = 390,
    hr: int | None = 140,
    *,
    name: str = "戸田市 ランニング",
    gps: bool = True,
    form: bool = True,
    pod: bool = False,
    form_off_pct: float = 0.0,
    details: bool = True,
    hour: int = 6,
) -> None:
    """Insert one run; the flags leave out what a thin run has not recorded."""
    seconds = int(km * pace)
    start = datetime(day.year, day.month, day.day, hour, 10)
    insert(
        conn,
        "activities",
        activity_id=activity_id,
        activity_date=day,
        activity_name=name,
        start_time_local=start,
        location_name="戸田市" if gps else None,
        total_distance_km=km,
        total_time_seconds=seconds,
        avg_speed_ms=1000 / pace,
        avg_pace_seconds_per_km=pace,
        avg_heart_rate=hr,
        max_heart_rate=hr + 14 if hr else None,
        temp_celsius=12.0 if gps else None,
        relative_humidity_percent=55.0 if gps else None,
        wind_speed_kmh=9.0 if gps else None,
        # Two sensors that read differently; the pages keep them apart.
        dynamics_source=("pod" if pod else "wrist") if form else None,
    )
    if not details:
        return
    if form:
        add_form(conn, activity_id, form_off_pct)
    if hr:
        insert(
            conn,
            "performance_trends",
            activity_id=activity_id,
            hr_drift_percentage=3.0 + activity_id % 4,
        )
    for index in range(math.ceil(km)):
        length = min(1.0, km - index)
        lap_pace = pace + (index % 3 - 1) * 6
        insert(
            conn,
            "splits",
            activity_id=activity_id,
            split_index=index + 1,
            distance=length,
            duration_seconds=lap_pace * length,
            start_time_s=index * pace,
            end_time_s=int((index + length) * pace),
            intensity_type="ACTIVE",
            role_phase="run",
            pace_seconds_per_km=lap_pace,
            heart_rate=hr + index % 5 if hr else None,
            cadence=176.0,
            power=230.0 if form else None,
            ground_contact_time=248.0 if form else None,
            vertical_oscillation=7.9 if form else None,
            vertical_ratio=8.2 if form else None,
            elevation_gain=2.0,
            elevation_loss=2.0,
        )
    conn.execute(
        """
        INSERT INTO time_series_metrics (activity_id, seq_no, timestamp_s,
            sum_moving_duration, sum_duration, sum_elapsed_duration, sum_distance,
            heart_rate, speed, cadence, elevation, latitude, longitude,
            ground_contact_time)
        SELECT ?, i, i * 5, i * 5, i * 5, i * 5, i * 5 * 1000.0 / ?,
            ? + 4 * sin(i / 40.0), 1000.0 / ? + 0.1 * sin(i / 9.0), 176,
            6 + 2 * sin(i / 60.0), ?, ?, ?
        FROM range(?) t(i)
        """,
        [
            activity_id,
            pace,
            hr,
            pace,
            35.8 if gps else None,
            139.67 if gps else None,
            248.0 if form else None,
            seconds // 5,
        ],
    )
    if gps:
        conn.execute(
            "UPDATE time_series_metrics SET latitude = latitude + 0.004 * "
            "sin(seq_no / 90.0), longitude = longitude + 0.006 * cos(seq_no / 90.0) "
            "WHERE activity_id = ?",
            [activity_id],
        )
    if hr:
        shares = (10.0, 70.0, 15.0, 5.0, 0.0) if hr < 150 else (3.0, 12, 35, 45, 5)
        for zone, share in enumerate(shares, start=1):
            insert(
                conn,
                "heart_rate_zones",
                activity_id=activity_id,
                zone_number=zone,
                zone_low_boundary=100 + zone * 14,
                zone_high_boundary=113 + zone * 14,
                time_in_zone_seconds=seconds * share / 100,
                zone_percentage=share,
            )
        insert(
            conn,
            "hr_efficiency",
            activity_id=activity_id,
            primary_zone="Zone 2" if hr < 150 else "Zone 4",
            training_type="aerobic_base" if hr < 150 else "lactate_threshold",
        )


def add_note(conn: duckdb.DuckDBPyConnection, activity_id: int, day: date) -> None:
    """Store a coach's note on the run."""
    note = {
        "story": "最後まで同じリズムで走れました。" * 4,
        "good_points": [{"text": "心拍が落ち着いていました。", "evidence": "plan"}],
        "growth_points": [],
        "next_challenge": "次も入りを抑えていきましょう。",
        "timeline": [],
        "notes": [],
        "question": "脚の重さはありましたか。",
    }
    insert(
        conn,
        "section_analyses",
        analysis_id=row_id(activity_id),
        activity_id=activity_id,
        activity_date=day,
        section_type="run_note",
        analysis_data=json.dumps(note, ensure_ascii=False),
        agent_name="run-note-analyst",
        run_id=activity_id,
    )


def add_narrations(
    conn: duckdb.DuckDBPyConnection, monday: date, next_run: date
) -> None:
    """Two weekly narrations: last week's made of every block, the older text only."""
    last = monday - timedelta(days=7)
    run, day = conn.execute(
        "SELECT activity_id, activity_date FROM activities "
        "WHERE activity_date BETWEEN ? AND ? ORDER BY total_distance_km DESC LIMIT 1",
        [last, last + timedelta(days=6)],
    ).fetchall()[0]
    other = conn.execute(
        "SELECT activity_id FROM activities WHERE activity_date < ? "
        "ORDER BY total_distance_km DESC LIMIT 1",
        [last],
    ).fetchall()[0][0]
    words = "最後の坂で脚が重くなったけれど、止まらずに行けた"
    insert(
        conn,
        "activity_context",
        context_id=1,
        activity_id=run,
        kind="other",
        note=words,
    )
    comment = "前の週より落ち着いて入れました。" * 4
    page = {
        "headline": "長い距離のあとも、朝の数字は戻っています",
        "lead": comment,
        "blocks": [
            {"type": "mornings", "comment": comment},
            {
                "type": "run_compare",
                "activity_id": run,
                "other_activity_id": other,
                "comment": comment,
            },
            {"type": "quote", "context_id": 1, "text": words},
            {"type": "week_distance", "comment": comment},
            {"type": "text", "title": "補給", "text": comment},
            {"type": "next_session", "date": str(next_run), "comment": comment},
            # Records that are gone since the note was written.
            {
                "type": "run_compare",
                "activity_id": run,
                "other_activity_id": 1,
                "comment": comment,
            },
        ],
    }
    text = {
        "narrative": f"{comment}\n\n{comment}",
        "key_learnings": ["ロングの翌々日には戻る", comment],
        "recommendations": ["次の週は量を増やさない"],
    }
    for analysis_id, (start, data) in enumerate(
        ((last - timedelta(days=7), text), (last, text), (last, {"page": page})),
        start=1,
    ):
        insert(
            conn,
            "trend_analyses",
            analysis_id=analysis_id,
            user_id="default",
            granularity="week",
            period_start=start,
            period_end=start + timedelta(days=6),
            analysis_data=json.dumps(data, ensure_ascii=False),
            created_at=datetime.now() + timedelta(seconds=analysis_id),
            agent_name="weekly-narration",
        )


def build_full(
    conn: duckdb.DuckDBPyConnection, today: date, history_days: int = 180
) -> dict[str, int]:
    """Ordinary training up to 15 days ago, then one run per thin or odd case."""
    runs: dict[str, int] = {}
    prescription_id = 0

    def prescribe(day: date, activity_id: int | None = None, **values: Any) -> None:
        nonlocal prescription_id
        prescription_id += 1
        week = day - timedelta(days=day.weekday())
        row: dict[str, Any] = {
            "batch_id": week.toordinal(),
            "user_id": "default",
            "title": "イージー",
            "session_type": "easy",
            "status": "done" if activity_id else "prescribed",
        }
        insert(
            conn,
            "weekly_prescriptions",
            **{
                **row,
                "prescription_id": prescription_id,
                "week_start_date": week,
                "date": day,
                "actual_activity_id": activity_id,
                **values,
            },
        )

    # Ordinary weeks: Tue/Thu/Sat easy, Wed threshold, Sun long.
    for back in range(history_days, 14, -1):
        day = today - timedelta(days=back)
        activity_id = 7_000_000_000 + back
        weekday = day.weekday()
        if weekday in (1, 3, 5):
            add_run(conn, activity_id, day, 8.0, 385 + back % 9)
            prescribe(day, activity_id, purpose="easy", target_minutes=50, hr_high=145)
        elif weekday == 2:
            # The recent ones stay on the wrist, whose usual range needs them.
            add_run(conn, activity_id, day, 10.0, 330, 158, pod=back > 30)
            prescribe(
                day,
                activity_id,
                session_type="threshold",
                purpose="intervals",
                title="5分×4",
                target_minutes=20,
                structure=json.dumps(STRUCTURE),
            )
        elif weekday == 6:
            add_run(conn, activity_id, day, 22.3, 395, 143)
            prescribe(
                day,
                activity_id,
                session_type="long",
                purpose="long_easy",
                title="ロング",
                target_km=22.0,
                hr_high=150,
            )
            add_note(conn, activity_id, day)
        elif weekday == 0:
            prescribe(day, session_type="rest", title="休み", status="done")

    def scenario(label: str, days: int, km: float, **kwargs: Any) -> int:
        activity_id = 8_000_000_000 + len(runs)
        add_run(conn, activity_id, today - timedelta(days=days), km, **kwargs)
        runs[label] = activity_id
        return activity_id

    ago = timedelta
    scenario("no_heart_rate", 13, 6.0, hr=None)
    scenario("no_form_sensor", 12, 7.4, form=False)
    scenario("indoor_no_gps", 11, 5.0, gps=False, name="トレッドミル")
    scenario("very_short", 10, 0.42)
    scenario("summary_only", 9, 5.2, details=False)
    first = scenario("two_runs_morning", 8, 4.0, hour=6)
    scenario("two_runs_evening", 8, 6.1, hour=19)
    prescribe(today - ago(8), first, purpose="easy", target_km=4.0)
    scenario(
        "long_name", 7, 8.0, name="とても長い名前のランニング大会前の調整走と流し" * 2
    )
    race = scenario("race_full", 6, 21.3, pace=318, hr=168, name="レース", pod=True)
    prescribe(
        today - ago(6),
        race,
        session_type="long",
        purpose="race",
        title="ハーフ",
        target_km=21.1,
    )
    add_note(conn, race, today - ago(6))
    scenario("race_no_heart_rate", 4, 10.1, pace=300, hr=None, form=False)
    scenario("very_long", 3, 43.0, pace=420)
    scenario("form_outside", 5, 8.0, form_off_pct=12.0)
    skipped_type = {"session_type": "tempo", "purpose": "tempo", "title": "テンポ走"}
    off_plan = scenario("off_plan", 2, 3.0, pace=450, hr=128)
    prescribe(today - ago(2), off_plan, target_km=12.0, hr_high=165, **skipped_type)
    prescribe(today - ago(1), status="skipped", purpose="easy", target_km=8.0)
    prescribe(
        today,
        session_type="threshold",
        purpose="intervals",
        title="5分×4",
        target_minutes=20,
        structure=json.dumps(STRUCTURE),
        rationale="脚が重ければ3本で止めてください。",
    )
    prescribe(today + ago(1))

    for goal_id, (name, days, priority, km, target, official) in enumerate(
        (
            ("秋のハーフ", -6, "B", 21.0975, 6600, 6760),
            ("記録の無い10キロ", -4, "C", 10.0, None, None),
            ("春のフルマラソン", 60, "A", 42.195, 14400, None),
        ),
        start=1,
    ):
        insert(
            conn,
            "athlete_goals",
            goal_id=goal_id,
            user_id="default",
            race_name=name,
            race_date=today + ago(days),
            priority=priority,
            goal_type="race",
            distance_km=km,
            target_time_seconds=target,
            status="completed" if days < 0 else "active",
            official_net_seconds=official,
        )
    insert(
        conn,
        "athlete_profile",
        user_id="default",
        current_focus="春のフルに向けて土台を作る。",
        focus_notes="イージーは心拍145以下。",
        week_start_day=0,
        updated_at=datetime(today.year, today.month, today.day),
    )
    for block_id, (phase, start, end) in enumerate(
        (("base", -120, -20), ("build", -19, 40), ("taper", 41, 60)), start=1
    ):
        insert(
            conn,
            "training_blocks",
            block_id=block_id,
            user_id="default",
            sequence=block_id,
            phase=phase,
            title=f"{phase} 期",
            start_date=today + ago(start),
            end_date=today + ago(end),
            purpose="距離に慣れる",
        )
    # Wellness with a gap of missed nights, and none for last night.
    for index in range(1, history_days):
        if 20 <= index <= 26:
            continue
        thin = index % 11 == 0
        insert(
            conn,
            "daily_wellness",
            wellness_id=index,
            date=today - ago(index),
            resting_hr=46 + index % 4,
            hrv_overnight_ms=None if thin else 58.0 + index % 9,
            hrv_baseline_low=54.0,
            hrv_baseline_high=70.0,
            sleep_seconds=None if thin else 24000 + index % 7 * 600,
            sleep_score=None if thin else 78,
            training_readiness=None if thin else 65,
            body_battery_high=82,
            body_battery_low=20,
        )
        if index % 5 == 0:
            insert(
                conn,
                "body_composition",
                measurement_id=index,
                date=today - ago(index),
                weight_kg=62.0 + index / 100,
                body_fat_percentage=None if thin else 14.0,
            )
    insert(
        conn,
        "weight_goals",
        first_seen=today - ago(30),
        last_seen=today,
        target_weight_kg=58.0,
        target_date=today + ago(120),
        weekly_change_kg=0.25,
    )
    # Food against expenditure: close to nothing, large both ways, a day nobody
    # logged, a day the watch was off, and today still running.
    day_seconds = 24 * 3600
    for back, eaten, burned in (
        (0, 600, 1100),
        (1, 2395, 2400),
        (2, None, 2300),
        (3, 1500, 4900),
        (4, 3300, 2350),
        (5, 2100, None),
        *((back, 2200 + back * 10, 2400) for back in range(6, 28)),
    ):
        insert(
            conn,
            "daily_energy",
            date=today - ago(back),
            consumed_kcal=eaten,
            includes_consumed=eaten is not None,
            total_kcal=burned,
            bmr_kcal=1500,
            coverage_seconds=day_seconds if back else day_seconds // 3,
            awake_seconds=57600 if burned else 3600,
            asleep_seconds=25200 if burned else 0,
            fetched_at=datetime.now(),
            consumed_changed_at=datetime.now() - ago(max(0, back - 1)),
        )
    monday = today - ago(today.weekday())
    add_narrations(conn, monday, today + ago(1))
    for review_id, weeks in enumerate((3, 2, 0), start=1):
        week = monday - ago(7 * weeks)
        insert(
            conn,
            "weekly_reviews",
            review_id=review_id,
            user_id="default",
            week_start_date=week,
            week_end_date=week + ago(6),
            review_date=week,
            review_data=json.dumps(
                {"overall": "落ち着いた良い週でした。"} if weeks else {},
                ensure_ascii=False,
            ),
            agent_name="weekly-review",
        )
    return runs


def build(path: Path, kind: str = "full", history_days: int = 180) -> dict[str, int]:
    """Create the database at ``path``; return the scenario runs by name.

    ``kind`` is ``full``, ``sparse`` (a single bare run) or ``empty`` (no rows).
    """
    from garmin_mcp.database.db_writer import GarminDBWriter

    path.parent.mkdir(parents=True, exist_ok=True)
    # The migrations print; stdout is for the run list.
    with contextlib.redirect_stdout(sys.stderr):
        GarminDBWriter(db_path=str(path))
    conn = duckdb.connect(str(path))
    try:
        if kind == "full":
            return build_full(conn, date.today(), history_days)
        if kind == "sparse":
            add_run(conn, 8_100_000_000, date.today(), 3.2, hr=None, form=False)
            return {"only_run": 8_100_000_000}
        return {}
    finally:
        conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--kind", choices=("full", "sparse", "empty"), default="full")
    args = parser.parse_args()
    if args.output.exists():
        parser.error(f"{args.output} exists; give a new path")
    for name, activity_id in build(args.output, args.kind).items():
        print(f"{name}\t{activity_id}")


if __name__ == "__main__":
    main()
