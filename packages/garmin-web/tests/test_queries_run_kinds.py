"""Unit tests for garmin_web.queries.run_kinds.attach_run_kinds (#1845)."""

from collections.abc import Iterator
from typing import Any

import duckdb
import pytest

from garmin_web.queries.run_kinds import attach_run_kinds

DAY = "2026-03-08"


@pytest.fixture
def conn() -> Iterator[duckdb.DuckDBPyConnection]:
    connection = duckdb.connect(":memory:")
    connection.execute("""
        CREATE TABLE weekly_prescriptions (
            prescription_id INTEGER, batch_id INTEGER, user_id VARCHAR,
            week_start_date DATE, date DATE, session_type VARCHAR,
            purpose VARCHAR, status VARCHAR, target_km DOUBLE,
            target_minutes INTEGER, actual_activity_id BIGINT
        )
        """)
    connection.execute("""
        CREATE TABLE athlete_goals (
            user_id VARCHAR, race_name VARCHAR, race_date DATE, distance_km DOUBLE,
            official_net_seconds INTEGER, official_gross_seconds INTEGER,
            official_announced_seconds INTEGER, official_status VARCHAR
        )
        """)
    connection.execute(
        "CREATE TABLE hr_efficiency (activity_id BIGINT, training_type VARCHAR)"
    )
    yield connection
    connection.close()


def _run(activity_id: int, km: float, minutes: float = 40.0) -> dict[str, Any]:
    return {
        "activity_id": activity_id,
        "activity_date": DAY,
        "activity_name": "Example City Running",
        "total_distance_km": km,
        "total_time_seconds": int(minutes * 60),
    }


def _prescribe(
    conn: duckdb.DuckDBPyConnection,
    session_type: str,
    *,
    batch_id: int = 1,
    purpose: str | None = None,
    status: str = "prescribed",
    target_km: float | None = None,
) -> None:
    conn.execute(
        "INSERT INTO weekly_prescriptions VALUES"
        " (?, ?, 'default', '2026-03-02', ?, ?, ?, ?, ?, NULL, NULL)",
        [batch_id, batch_id, DAY, session_type, purpose, status, target_km],
    )


@pytest.mark.unit
def test_list_names_a_run_after_the_prescription_it_answered(conn) -> None:
    # The older batch was replaced by the newer one and must not speak.
    _prescribe(conn, "easy", batch_id=1)
    _prescribe(conn, "long", batch_id=2, purpose="long_goal_pace", target_km=20.0)
    warmup, long_run = _run(1, 2.0, 12), _run(2, 20.0, 80)

    attach_run_kinds(conn, [warmup, long_run])

    assert (long_run["session_type"], long_run["purpose"]) == ("long", "long_goal_pace")
    assert warmup["session_type"] is None


@pytest.mark.unit
def test_list_names_a_registered_race(conn) -> None:
    conn.execute(
        "INSERT INTO athlete_goals (user_id, race_name, race_date, distance_km)"
        " VALUES ('default', '見本ハーフ', ?, 21.0975)",
        [DAY],
    )
    # The day's prescription loses to the race itself.
    _prescribe(conn, "easy", status="done")
    warmup, race = _run(1, 2.0, 12), _run(2, 21.2, 115)

    attach_run_kinds(conn, [race, warmup])

    assert (race["session_type"], race["race_name"]) == ("race", "見本ハーフ")
    assert warmup["race_name"] is None
    assert warmup["session_type"] != "race"


@pytest.mark.unit
@pytest.mark.parametrize(
    ("minutes", "training_type", "expected"),
    [
        (100, "aerobic_base", "long"),
        (40, "tempo", "tempo"),
        (20, "recovery", "recovery"),
        (40, "aerobic_base", "easy"),
        # Hard running whose shape only the laps could tell.
        (40, "vo2max", None),
        (40, None, None),
    ],
)
def test_list_reads_an_unprescribed_run_from_its_data(
    conn, minutes: float, training_type: str | None, expected: str | None
) -> None:
    if training_type is not None:
        conn.execute("INSERT INTO hr_efficiency VALUES (1, ?)", [training_type])
    run = _run(1, 7.0, minutes)

    attach_run_kinds(conn, [run])

    assert run["session_type"] == expected
    assert run["purpose"] is None


@pytest.mark.unit
@pytest.mark.parametrize(
    ("session_type", "status"),
    [("threshold", "replaced"), ("threshold", "skipped"), ("rest", "prescribed")],
)
def test_list_ignores_the_plan_of_a_replaced_session(
    conn, session_type: str, status: str
) -> None:
    _prescribe(conn, session_type, status=status)
    conn.execute("INSERT INTO hr_efficiency VALUES (1, 'aerobic_base')")
    run = _run(1, 7.0)

    attach_run_kinds(conn, [run])

    assert run["session_type"] == "easy"


@pytest.mark.unit
def test_list_survives_a_database_without_the_plan_tables() -> None:
    run = {**_run(1, 7.0), "total_distance_km": None, "total_time_seconds": None}
    with duckdb.connect(":memory:") as empty:
        attach_run_kinds(empty, [run])

    assert (run["session_type"], run["race_name"]) == (None, None)
