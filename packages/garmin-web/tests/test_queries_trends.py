"""Unit tests for garmin_web.queries.trends."""

import pytest

from garmin_web.queries.trends import (
    get_easy_pace_trend,
    get_form_trend,
    get_heat_adjusted_trend,
    get_intensity_trend,
    get_physiology_trend,
    get_volume_trend,
)

_INSERT_ACTIVITY = (
    "INSERT INTO activities (activity_id, activity_date, activity_name, "
    "total_distance_km, total_time_seconds, avg_pace_seconds_per_km, "
    "avg_heart_rate) VALUES (?, ?, ?, ?, ?, ?, ?)"
)


@pytest.mark.unit
def test_volume_trend_bucket_is_week_start_date(trends_conn):
    """Monday-start weeks key on the week's start date (YYYY-MM-DD).

    2025-10-06 (Mon) and 2025-10-09 (Thu) share the week starting 2025-10-06;
    2025-10-13 (Mon) starts the next week.
    """
    trends_conn.executemany(
        _INSERT_ACTIVITY,
        [
            (9000001101, "2025-10-06", "Run A", 10.0, 3600, 360.0, 140),
            (9000001102, "2025-10-09", "Run B", 5.0, 1800, 360.0, 145),
            (9000001103, "2025-10-13", "Run C", 8.0, 2400, 300.0, 150),
        ],
    )

    result = get_volume_trend(trends_conn, granularity="week", week_start_day=0)

    assert [bucket["bucket"] for bucket in result] == ["2025-10-06", "2025-10-13"]
    first = result[0]
    assert first["distance_km"] == pytest.approx(15.0)
    assert first["duration_seconds"] == 5400
    assert first["run_count"] == 2
    second = result[1]
    assert second["distance_km"] == pytest.approx(8.0)
    assert second["run_count"] == 1


@pytest.mark.unit
def test_volume_trend_sunday_start(trends_conn):
    """week_start_day=6 buckets on the preceding Sunday.

    Sunday-start weeks shift 2025-10-06 (Mon) / 2025-10-09 (Thu) into the week
    starting 2025-10-05, and 2025-10-13 (Mon) into the week starting 2025-10-12.
    """
    trends_conn.executemany(
        _INSERT_ACTIVITY,
        [
            (9000001101, "2025-10-06", "Run A", 10.0, 3600, 360.0, 140),
            (9000001102, "2025-10-09", "Run B", 5.0, 1800, 360.0, 145),
            (9000001103, "2025-10-13", "Run C", 8.0, 2400, 300.0, 150),
        ],
    )

    result = get_volume_trend(trends_conn, granularity="week", week_start_day=6)

    assert [bucket["bucket"] for bucket in result] == ["2025-10-05", "2025-10-12"]
    assert result[0]["run_count"] == 2
    assert result[1]["run_count"] == 1


@pytest.mark.unit
def test_volume_trend_month_unchanged(trends_conn):
    """Monthly granularity still keys on "YYYY-MM" regardless of week settings."""
    trends_conn.executemany(
        _INSERT_ACTIVITY,
        [
            (9000001111, "2025-10-06", "Run A", 10.0, 3600, 360.0, 140),
            (9000001112, "2025-10-20", "Run B", 5.0, 1800, 360.0, 145),
            (9000001113, "2025-11-03", "Run C", 8.0, 2400, 300.0, 150),
        ],
    )

    result = get_volume_trend(trends_conn, granularity="month")

    assert [bucket["bucket"] for bucket in result] == ["2025-10", "2025-11"]
    assert result[0]["distance_km"] == pytest.approx(15.0)
    assert result[0]["run_count"] == 2
    assert result[1]["run_count"] == 1


@pytest.mark.unit
def test_volume_trend_invalid_granularity_raises(trends_conn):
    with pytest.raises(ValueError, match="granularity"):
        get_volume_trend(trends_conn, granularity="day")


@pytest.mark.unit
def test_physiology_series_sorted(trends_conn):
    """vo2_max rows inserted in reverse date order come back date-ascending."""
    trends_conn.executemany(
        "INSERT INTO vo2_max VALUES (?, ?, ?, ?, ?)",
        [
            (9000001121, 50.2, 50.0, "2025-10-15", 5),
            (9000001122, 49.8, 50.0, "2025-10-10", 5),
            (9000001123, 49.1, 49.0, "2025-10-05", 5),
        ],
    )
    trends_conn.execute(
        "INSERT INTO lactate_threshold VALUES (?, ?, ?, ?)",
        (9000001121, 168, 3.2, "2025-10-15 06:30:00"),
    )

    result = get_physiology_trend(trends_conn)

    dates = [point["date"] for point in result["vo2max"]]
    assert dates == ["2025-10-05", "2025-10-10", "2025-10-15"]
    assert all(isinstance(date, str) for date in dates)
    assert result["vo2max"][0]["value"] == pytest.approx(49.1)
    lt = result["lactate_threshold"]
    assert lt == [{"date": "2025-10-15", "heart_rate": 168, "speed_mps": 3.2}]


@pytest.mark.unit
def test_form_trend_joins_dates(trends_conn):
    trends_conn.executemany(
        _INSERT_ACTIVITY,
        [
            (9000001131, "2025-10-06", "Run A", 10.0, 3600, 360.0, 140),
            (9000001132, "2025-10-09", "Run B", 5.0, 1800, 360.0, 145),
        ],
    )
    trends_conn.executemany(
        "INSERT INTO form_evaluations VALUES (?, ?, ?, ?, ?, ?)",
        [
            (1, 9000001131, 2.5, 0.4, 0.3, 4.2),
            (2, 9000001132, 1.8, 0.2, 0.1, 4.5),
        ],
    )

    result = get_form_trend(trends_conn)

    assert [(point["date"], point["overall_score"]) for point in result] == [
        ("2025-10-06", pytest.approx(4.2)),
        ("2025-10-09", pytest.approx(4.5)),
    ]
    first = result[0]
    assert first["gct_delta"] == pytest.approx(2.5)
    assert first["vo_delta"] == pytest.approx(0.4)
    assert first["vr_delta"] == pytest.approx(0.3)


@pytest.mark.unit
def test_form_trend_names_the_sensor(trends_conn):
    trends_conn.executemany(
        _INSERT_ACTIVITY,
        [
            (9000001135, "2025-10-06", "Run A", 10.0, 3600, 360.0, 140),
            (9000001136, "2025-10-09", "Run B", 5.0, 1800, 360.0, 145),
        ],
    )
    trends_conn.execute(
        "UPDATE activities SET dynamics_source = "
        "CASE activity_id WHEN 9000001135 THEN 'wrist' ELSE 'pod' END"
    )
    trends_conn.executemany(
        "INSERT INTO form_evaluations VALUES (?, ?, ?, ?, ?, ?)",
        [(1, 9000001135, 0.0, 0.0, 0.0, 4.0), (2, 9000001136, 0.0, 0.0, 0.0, 4.0)],
    )

    assert [p["dynamics_source"] for p in get_form_trend(trends_conn)] == [
        "wrist",
        "pod",
    ]


@pytest.mark.unit
def test_easy_pace_trend_scales_to_hr140(trends_conn):
    trends_conn.executemany(
        _INSERT_ACTIVITY,
        [
            (9000001141, "2025-10-09", "Easy", 10.0, 4200, 420.0, 154),
            (9000001142, "2025-10-06", "Easy", 10.0, 4200, 420.0, 140),
            (9000001143, "2025-10-07", "Tempo", 10.0, 3300, 330.0, 165),
            (9000001144, "2025-10-08", "Easy, no strap", 10.0, 4200, 420.0, None),
        ],
    )
    trends_conn.executemany(
        "INSERT INTO hr_efficiency (activity_id, training_type) VALUES (?, ?)",
        [
            (9000001141, "aerobic_base"),
            (9000001142, "aerobic_base"),
            (9000001143, "tempo"),
            (9000001144, "aerobic_base"),
        ],
    )

    assert get_easy_pace_trend(trends_conn) == [
        {"date": "2025-10-06", "pace_at_hr140": pytest.approx(420.0)},
        {"date": "2025-10-09", "pace_at_hr140": pytest.approx(462.0)},
    ]


@pytest.mark.unit
def test_intensity_trend_sums_seconds_per_month(trends_conn):
    trends_conn.executemany(
        _INSERT_ACTIVITY,
        [
            (9000001151, "2025-11-01", "Run C", 5.0, 1800, 360.0, 140),
            (9000001152, "2025-10-06", "Run A", 10.0, 3600, 360.0, 140),
            (9000001153, "2025-10-20", "Run B", 10.0, 3600, 360.0, 140),
        ],
    )
    trends_conn.executemany(
        "INSERT INTO heart_rate_zones VALUES (?, ?, ?)",
        [
            (9000001151, 1, 1800.0),
            (9000001152, 2, 3000.0),
            (9000001152, 3, 600.0),
            (9000001153, 2, 1000.0),
            (9000001153, 5, None),
        ],
    )

    # Run B ran 3600 s and only 1000 s of it is in a zone: the rest was below
    # Zone 1, so it counts as the easiest time.
    assert get_intensity_trend(trends_conn) == [
        {"month": "2025-10", "zone_seconds": [2600.0, 4000.0, 600.0, 0.0, 0.0]},
        {"month": "2025-11", "zone_seconds": [1800.0, 0.0, 0.0, 0.0, 0.0]},
    ]


@pytest.mark.integration
def test_queries_heat_adjusted_trend_happy(heat_conn_happy):
    """12 temp-varying runs fit the model and yield per-run neutral HR."""
    result = get_heat_adjusted_trend(heat_conn_happy, "2025-01-01", "2025-12-31")

    assert result["status"] == "ok"
    assert result["coefficients"]["ref_temp_c"] == pytest.approx(15.0)
    points = result["points"]
    assert len(points) == 12
    for point in points:
        # neutral HR is raw HR with the heat-induced uplift removed.
        assert point["neutral_hr"] == pytest.approx(
            point["raw_hr"] - point["heat_cost"]
        )


@pytest.mark.integration
def test_queries_heat_adjusted_trend_insufficient(heat_conn_insufficient):
    """A single run is below the model's fit minimum."""
    result = get_heat_adjusted_trend(heat_conn_insufficient, "2025-01-01", "2025-12-31")

    assert result["status"] == "insufficient_data"
