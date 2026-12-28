"""API tests for GET /api/trends/narration[/versions]."""

import json
from datetime import datetime
from pathlib import Path

import duckdb
import pytest
from fastapi.testclient import TestClient
from garmin_mcp.database.db_writer import GarminDBWriter
from scenario_db import insert

from garmin_web.api import trends as trends_api
from garmin_web.app import create_app

_CREATE_TREND_ANALYSES = """
    CREATE TABLE trend_analyses (
        analysis_id INTEGER PRIMARY KEY,
        user_id VARCHAR DEFAULT 'default',
        granularity VARCHAR NOT NULL,
        period_start DATE NOT NULL,
        period_end DATE NOT NULL,
        analysis_data VARCHAR,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        agent_name VARCHAR,
        agent_version VARCHAR
    )
"""


def _seed(
    conn: duckdb.DuckDBPyConnection,
    *,
    analysis_id: int,
    period_start: str,
    period_end: str,
    created_at: str,
    marker: str,
) -> None:
    conn.execute(
        "INSERT INTO trend_analyses ("
        "analysis_id, user_id, granularity, period_start, period_end,"
        " analysis_data, created_at, agent_name, agent_version"
        ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            analysis_id,
            "default",
            "week",
            period_start,
            period_end,
            json.dumps({"narrative": marker}, ensure_ascii=False),
            created_at,
            "trend-narration",
            "1.0",
        ],
    )


@pytest.fixture
def narration_db_path(tmp_path: Path) -> Path:
    """trend_analyses with two versions of a single week."""
    db_path = tmp_path / "trends_narration_api.duckdb"
    conn = duckdb.connect(str(db_path))
    try:
        conn.execute(_CREATE_TREND_ANALYSES)
        _seed(
            conn,
            analysis_id=1,
            period_start="2025-10-06",
            period_end="2025-10-12",
            created_at="2025-10-13 10:00:00",
            marker="v1",
        )
        _seed(
            conn,
            analysis_id=2,
            period_start="2025-10-06",
            period_end="2025-10-12",
            created_at="2025-10-14 10:00:00",
            marker="v2",
        )
    finally:
        conn.close()
    return db_path


@pytest.fixture
def empty_narration_db_path(tmp_path: Path) -> Path:
    """Empty trend_analyses table."""
    db_path = tmp_path / "trends_narration_api_empty.duckdb"
    conn = duckdb.connect(str(db_path))
    try:
        conn.execute(_CREATE_TREND_ANALYSES)
    finally:
        conn.close()
    return db_path


@pytest.mark.integration
def test_api_trend_narration_returns_latest(narration_db_path):
    client = TestClient(create_app(db_path=narration_db_path))
    response = client.get("/api/trends/narration", params={"granularity": "week"})

    assert response.status_code == 200
    payload = response.json()
    assert payload["period_start"] == "2025-10-06"
    # latest version wins
    assert payload["analysis_data"]["narrative"] == "v2"


@pytest.mark.integration
def test_api_trend_narration_404_when_missing(empty_narration_db_path):
    client = TestClient(create_app(db_path=empty_narration_db_path))
    response = client.get("/api/trends/narration", params={"granularity": "week"})

    assert response.status_code == 404


@pytest.mark.integration
def test_api_trend_narration_rejects_bad_granularity(narration_db_path):
    client = TestClient(create_app(db_path=narration_db_path))
    response = client.get("/api/trends/narration", params={"granularity": "day"})

    assert response.status_code == 422


@pytest.mark.integration
def test_api_trend_narration_versions_empty_returns_200(empty_narration_db_path):
    client = TestClient(create_app(db_path=empty_narration_db_path))
    response = client.get(
        "/api/trends/narration/versions",
        params={"granularity": "week", "period_start": "2099-01-01"},
    )

    assert response.status_code == 200
    assert response.json() == []


@pytest.mark.integration
@pytest.mark.parametrize(
    ("now", "expected"),
    [
        (datetime(2025, 10, 15, 12, 0), None),  # 10/6 is narrated
        (datetime(2025, 10, 22, 11, 59), None),  # 10/13 may still come
        (
            datetime(2025, 10, 22, 12, 0),
            {
                "period_start": "2025-10-13",
                "period_end": "2025-10-19",
                "reason": "sync",
            },
        ),
    ],
)
def test_api_trend_narration_notice(narration_db_path, monkeypatch, now, expected):
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now

    monkeypatch.setattr(trends_api, "datetime", Clock)
    client = TestClient(create_app(db_path=narration_db_path))

    response = client.get("/api/trends/narration/notice")

    assert response.status_code == 200
    assert response.json() == expected


@pytest.mark.integration
def test_api_narration_weeks_lists_each_week_once(narration_db_path):
    conn = duckdb.connect(str(narration_db_path))
    try:
        _seed(
            conn,
            analysis_id=3,
            period_start="2025-10-20",
            period_end="2025-10-26",
            created_at="2025-10-27 10:00:00",
            marker="later week",
        )
    finally:
        conn.close()
    client = TestClient(create_app(db_path=narration_db_path))

    response = client.get("/api/trends/narration/weeks")

    assert response.status_code == 200
    assert response.json() == [
        {"period_start": "2025-10-20", "period_end": "2025-10-26"},
        {"period_start": "2025-10-06", "period_end": "2025-10-12"},
    ]


@pytest.mark.integration
def test_api_narration_weeks_empty(empty_narration_db_path):
    client = TestClient(create_app(db_path=empty_narration_db_path))

    response = client.get("/api/trends/narration/weeks")

    assert (response.status_code, response.json()) == (200, [])


@pytest.mark.integration
def test_api_mornings_returns_the_days_asked_for(empty_recovery_db_path):
    conn = duckdb.connect(str(empty_recovery_db_path))
    try:
        conn.executemany(
            "INSERT INTO daily_wellness (wellness_id, date, resting_hr,"
            " hrv_overnight_ms, hrv_baseline_low, hrv_baseline_high)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            [
                (1, "2025-10-05", 50, 60.0, 55.0, 80.0),
                (2, "2025-10-12", 48, None, 55.0, 80.0),
                (3, "2025-10-06", 49, 52.0, 54.0, 79.0),
                (4, "2025-10-13", 51, 61.0, 55.0, 80.0),
            ],
        )
    finally:
        conn.close()
    client = TestClient(create_app(db_path=empty_recovery_db_path))

    response = client.get(
        "/api/trends/mornings?start_date=2025-10-06&end_date=2025-10-12"
    )

    assert response.status_code == 200
    assert response.json() == [
        {
            "date": "2025-10-06",
            "resting_hr": 49,
            "hrv_overnight_ms": 52.0,
            "hrv_baseline_low": 54.0,
            "hrv_baseline_high": 79.0,
        },
        {
            "date": "2025-10-12",
            "resting_hr": 48,
            "hrv_overnight_ms": None,
            "hrv_baseline_low": 55.0,
            "hrv_baseline_high": 80.0,
        },
    ]


@pytest.fixture
def page_db_path(tmp_path: Path) -> Path:
    """A week told in blocks, saved between two versions of the next plan."""
    path = tmp_path / "page.duckdb"
    GarminDBWriter(db_path=str(path))
    page = {
        "headline": "見出し",
        "lead": "ひとこと",
        "blocks": [
            {
                "type": "run_compare",
                "activity_id": 2,
                "other_activity_id": 1,
                "comment": "比べて。",
            },
            {
                "type": "run_compare",
                "activity_id": 2,
                "other_activity_id": 99,
                "comment": "もう無いラン。",
            },
            {"type": "quote", "context_id": 7, "text": "楽だった"},
            {"type": "next_session", "date": "2025-10-18", "comment": "次は。"},
        ],
    }
    conn = duckdb.connect(str(path))
    try:
        for activity_id, day, km, temp in (
            (1, "2025-09-28", 20.0, 22.0),
            (3, "2025-10-07", 8.0, 18.0),
            (2, "2025-10-12", 20.4, None),
        ):
            insert(
                conn,
                "activities",
                activity_id=activity_id,
                activity_date=day,
                start_time_local=f"{day} 07:00:00",
                total_distance_km=km,
                avg_pace_seconds_per_km=400.04,
                avg_heart_rate=140,
                temp_celsius=temp,
                wind_speed_kmh=9.0,
            )
        for index, (km, pace) in enumerate(((1.0, 401.2), (1.0, 399.0), (0.01, 90))):
            insert(
                conn,
                "splits",
                activity_id=2,
                split_index=index + 1,
                distance=km,
                pace_seconds_per_km=pace,
            )
        insert(conn, "activity_context", context_id=7, activity_id=2, kind="other")
        for batch, saved, title in (
            (1, "2025-10-13 08:00:00", "ロング18km"),
            (2, "2025-10-15 08:00:00", "休み"),
        ):
            insert(
                conn,
                "weekly_prescriptions",
                prescription_id=batch,
                batch_id=batch,
                week_start_date="2025-10-13",
                date="2025-10-18",
                session_type="long",
                title=title,
                created_at=saved,
            )
        insert(
            conn,
            "trend_analyses",
            analysis_id=1,
            user_id="default",
            granularity="week",
            period_start="2025-10-06",
            period_end="2025-10-12",
            analysis_data=json.dumps({"page": page}, ensure_ascii=False),
            created_at="2025-10-13 09:30:00",
        )
    finally:
        conn.close()
    return path


@pytest.mark.integration
def test_api_versions_carry_the_records_the_blocks_name(page_db_path: Path) -> None:
    client = TestClient(create_app(db_path=page_db_path))

    response = client.get(
        "/api/trends/narration/versions", params={"period_start": "2025-10-06"}
    )

    assert response.status_code == 200
    records = response.json()[0]["page_records"]
    assert records["runs"].keys() == {"1", "2"}
    assert records["runs"]["2"] == {
        "activity_id": 2,
        "activity_date": "2025-10-12",
        "name": None,
        "distance_km": 20.4,
        "pace_s_per_km": 400.0,
        "heart_rate": 140,
        "temp_c": None,
        "wind_mps": 2.5,
        "week_km_before": 8.0,
        # The ten metres after the last full lap are not a lap.
        "laps": [
            {"end_km": 1.0, "pace_s_per_km": 401},
            {"end_km": 2.0, "pace_s_per_km": 399},
        ],
    }
    assert records["quotes"]["7"]["activity_date"] == "2025-10-12"
    # The plan the coach wrote about, not the one it became two days later.
    assert records["sessions"] == {"2025-10-18": {"title": "ロング18km"}}
