"""Tests for the catch-up ingest orchestrator (issue #463).

The three per-domain ingest primitives are mocked (no Garmin / no real ingest):
each delegate is patched at its source module so the lazy imports inside
``catch_up`` resolve to the mock. Per-domain window resolution is exercised
against a seeded DuckDB (activities + strength_sessions rows, body_composition
empty) so the #460 ``get_latest_*_date`` readers return the seeded cursors.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from unittest.mock import patch

import pytest

from garmin_mcp.database.connection import get_write_connection
from garmin_mcp.ingest.catch_up import catch_up_ingest
from tests.support.schema import init_schema


def _seed(db_path: Path) -> None:
    """Seed activities (latest 2026-06-18) and strength (latest 2026-06-10).

    body_composition is left empty so weight falls back to the 30-day floor.
    """
    init_schema(db_path)
    with get_write_connection(str(db_path)) as conn:
        conn.execute(
            "INSERT INTO activities (activity_id, activity_date, total_distance_km) "
            "VALUES (?, ?, ?)",
            [1001, "2026-06-15", 5.0],
        )
        conn.execute(
            "INSERT INTO activities (activity_id, activity_date, total_distance_km) "
            "VALUES (?, ?, ?)",
            [1002, "2026-06-18", 8.0],
        )
        conn.execute(
            "INSERT INTO strength_sessions (activity_id, activity_date) VALUES (?, ?)",
            [2001, "2026-06-05"],
        )
        conn.execute(
            "INSERT INTO strength_sessions (activity_id, activity_date) VALUES (?, ?)",
            [2002, "2026-06-10"],
        )


@pytest.mark.integration
def test_catch_up_resolves_per_domain_window(temp_db_path: Path) -> None:
    """Each domain resolves its own start from its latest stored date, and the
    weight domain (empty body_composition) falls back to end - 30 days."""
    _seed(temp_db_path)

    with (
        patch(
            "garmin_mcp.ingest.running_ingest.ingest_running_activities",
            return_value={"discovered": 0, "ingested": 0},
        ) as run_mock,
        patch(
            "garmin_mcp.ingest.weight_ingest.ingest_weight_range",
            return_value={"ingested_days": 0, "with_data": 0},
        ) as weight_mock,
        patch(
            "garmin_mcp.ingest.strength_ingest.ingest_strength_sessions",
            return_value={"discovered": 0, "ingested": 0, "skipped_existing": 0},
        ) as strength_mock,
        patch(
            "garmin_mcp.ingest.hiking_ingest.ingest_hiking_sessions",
            return_value={"discovered": 0, "ingested": 0, "skipped_existing": 0},
        ),
        patch(
            "garmin_mcp.ingest.wellness_ingest.ingest_wellness_range",
            return_value={"ingested_days": 0, "with_data": 0, "dates": []},
        ) as wellness_mock,
        patch(
            "garmin_mcp.ingest.energy_ingest.ingest_energy_range",
            return_value={"ingested_days": 0, "with_intake": 0, "dates": []},
        ),
    ):
        result = catch_up_ingest(end_date="2026-06-20", db_path=str(temp_db_path))

    assert result["window"] == {
        "running": {"start": "2026-06-18", "end": "2026-06-20"},
        "strength": {"start": "2026-06-10", "end": "2026-06-20"},
        "hiking": {"start": "2026-05-21", "end": "2026-06-20"},
        "weight": {"start": "2026-05-21", "end": "2026-06-20"},
        "wellness": {"start": "2026-05-21", "end": "2026-06-20"},
        "energy": {"start": "2026-05-21", "end": "2026-06-20"},
    }

    run_mock.assert_called_once_with(
        "2026-06-18", "2026-06-20", db_path=str(temp_db_path)
    )
    weight_mock.assert_called_once_with(
        "2026-05-21", "2026-06-20", db_path=str(temp_db_path)
    )
    strength_mock.assert_called_once_with(
        "2026-06-10", "2026-06-20", db_path=str(temp_db_path)
    )
    wellness_mock.assert_called_once_with(
        "2026-05-21", "2026-06-20", db_path=str(temp_db_path)
    )


@pytest.mark.unit
def test_catch_up_end_defaults_today(temp_db_path: Path) -> None:
    """Omitting end_date resolves the shared window end to today."""
    # Create the (empty) schema so the latest-date readers can open the DB.
    init_schema(temp_db_path)
    today = date.today().isoformat()

    with (
        patch(
            "garmin_mcp.ingest.running_ingest.ingest_running_activities",
            return_value={},
        ),
        patch(
            "garmin_mcp.ingest.weight_ingest.ingest_weight_range",
            return_value={},
        ),
        patch(
            "garmin_mcp.ingest.strength_ingest.ingest_strength_sessions",
            return_value={},
        ),
        patch(
            "garmin_mcp.ingest.hiking_ingest.ingest_hiking_sessions",
            return_value={},
        ),
        patch(
            "garmin_mcp.ingest.wellness_ingest.ingest_wellness_range",
            return_value={},
        ),
        patch(
            "garmin_mcp.ingest.energy_ingest.ingest_energy_range",
            return_value={},
        ),
    ):
        result = catch_up_ingest(db_path=str(temp_db_path))

    for domain in ("running", "weight", "strength", "hiking", "wellness", "energy"):
        assert result["window"][domain]["end"] == today


@pytest.mark.integration
def test_catch_up_domains_subset(temp_db_path: Path) -> None:
    """domains=['weight'] runs only weight; running/strength are never called."""
    _seed(temp_db_path)

    with (
        patch(
            "garmin_mcp.ingest.running_ingest.ingest_running_activities",
        ) as run_mock,
        patch(
            "garmin_mcp.ingest.weight_ingest.ingest_weight_range",
            return_value={"ingested_days": 0, "with_data": 0},
        ) as weight_mock,
        patch(
            "garmin_mcp.ingest.strength_ingest.ingest_strength_sessions",
        ) as strength_mock,
    ):
        result = catch_up_ingest(
            end_date="2026-06-20",
            domains=["weight"],
            db_path=str(temp_db_path),
        )

    weight_mock.assert_called_once()
    run_mock.assert_not_called()
    strength_mock.assert_not_called()

    # Only the requested domain appears; the others are skipped entirely. A clean
    # run may additionally carry a best-effort ``trend_pending`` (issue #810), so
    # assert on the domain keys rather than an exact result-key set.
    assert "weight" in result
    assert "running" not in result
    assert "strength" not in result
    assert set(result["window"]) == {"weight"}


@pytest.mark.integration
def test_catch_up_domain_error_isolated(temp_db_path: Path) -> None:
    """A failure in running is isolated: its entry carries an error while
    weight and strength complete normally."""
    _seed(temp_db_path)

    with (
        patch(
            "garmin_mcp.ingest.running_ingest.ingest_running_activities",
            side_effect=RuntimeError("garmin boom"),
        ),
        patch(
            "garmin_mcp.ingest.weight_ingest.ingest_weight_range",
            return_value={"ingested_days": 1, "with_data": 1},
        ),
        patch(
            "garmin_mcp.ingest.strength_ingest.ingest_strength_sessions",
            return_value={"discovered": 2, "ingested": 2, "skipped_existing": 0},
        ),
        patch(
            "garmin_mcp.ingest.hiking_ingest.ingest_hiking_sessions",
            return_value={"discovered": 0, "ingested": 0, "skipped_existing": 0},
        ),
        patch(
            "garmin_mcp.ingest.wellness_ingest.ingest_wellness_range",
            return_value={"ingested_days": 0, "with_data": 0, "dates": []},
        ),
        patch(
            "garmin_mcp.ingest.energy_ingest.ingest_energy_range",
            return_value={"ingested_days": 0, "with_intake": 0, "dates": []},
        ),
    ):
        result = catch_up_ingest(end_date="2026-06-20", db_path=str(temp_db_path))

    # Only the exception TYPE is recorded: this dict is printed to stdout and
    # persisted into sync_runs.results by scheduled_sync (#1007).
    assert result["running"] == {"error": "RuntimeError"}
    assert "garmin boom" not in json.dumps(result, default=str)
    # The goal read beside the weigh-ins fails alone (no Garmin in tests).
    assert result["weight"] == {
        "ingested_days": 1,
        "with_data": 1,
        "goal": {"error": "RuntimeError"},
    }
    assert result["strength"] == {
        "discovered": 2,
        "ingested": 2,
        "skipped_existing": 0,
    }
    # Window is still recorded for the failed domain.
    assert result["window"]["running"] == {"start": "2026-06-18", "end": "2026-06-20"}


@pytest.mark.unit
def test_catch_up_unknown_domain_message_preserved(temp_db_path: Path) -> None:
    """Our own error strings stay verbatim -- only caught exceptions are typed.

    Boundary guard for #1007: the redaction must not creep into messages this
    module authors itself, which carry no third-party content and are the only
    hint the caller gets about a typo'd domain.
    """
    result = catch_up_ingest(
        end_date="2026-06-20",
        domains=["bogus"],
        db_path=str(temp_db_path),
    )

    assert result["bogus"] == {"error": "unknown domain: bogus"}


# ---------------------------------------------------------------------------
# prescription reconciliation (issue #980)
# ---------------------------------------------------------------------------


def _seed_prescriptions(db_path: Path) -> None:
    """Prescribe the two seeded runs (2026-06-15 easy 5km, 2026-06-18 long 8km)."""
    from garmin_mcp.database.inserters.plan import insert_weekly_prescriptions

    insert_weekly_prescriptions(
        "2026-06-15",
        [
            {
                "date": "2026-06-15",
                "session_type": "easy",
                "title": "イージー5km",
                "target_km": 5.0,
            },
            {
                "date": "2026-06-18",
                "session_type": "long",
                "title": "ロング8km",
                "target_km": 8.0,
            },
        ],
        db_path=str(db_path),
    )


@pytest.mark.integration
def test_catch_up_ingest_calls_reconcile_for_range(temp_db_path: Path) -> None:
    """After running ingests, the same window's prescriptions are reconciled."""
    from garmin_mcp.analysis import prescription_reconcile

    _seed(temp_db_path)
    _seed_prescriptions(temp_db_path)

    with (
        patch(
            "garmin_mcp.ingest.running_ingest.ingest_running_activities",
            return_value={"discovered": 2, "ingested": 2},
        ),
        patch(
            "garmin_mcp.analysis.prescription_reconcile.reconcile_prescriptions",
            wraps=prescription_reconcile.reconcile_prescriptions,
        ) as reconcile_spy,
    ):
        result = catch_up_ingest(
            start_date="2026-06-14",
            end_date="2026-06-20",
            domains=["running"],
            db_path=str(temp_db_path),
        )

    reconcile_spy.assert_called_once_with(
        "2026-06-14", "2026-06-20", db_path=str(temp_db_path)
    )
    # Both prescribed sessions match a seeded activity within tolerance.
    assert result["prescriptions_reconciled"] == {
        "updated": 2,
        "done": 2,
        "replaced": 0,
        "skipped": 0,
    }


@pytest.mark.integration
def test_catch_up_ingest_reconcile_failure_is_isolated(temp_db_path: Path) -> None:
    """A reconciliation failure nulls its key without failing the ingest."""
    _seed(temp_db_path)

    with (
        patch(
            "garmin_mcp.ingest.running_ingest.ingest_running_activities",
            return_value={"discovered": 0, "ingested": 0},
        ),
        patch(
            "garmin_mcp.analysis.prescription_reconcile.reconcile_prescriptions",
            side_effect=RuntimeError("ledger boom"),
        ),
    ):
        result = catch_up_ingest(
            start_date="2026-06-14",
            end_date="2026-06-20",
            domains=["running"],
            db_path=str(temp_db_path),
        )

    assert result["running"] == {"discovered": 0, "ingested": 0}
    assert result["prescriptions_reconciled"] is None


@pytest.mark.integration
def test_catch_up_skips_reconcile_when_running_failed(temp_db_path: Path) -> None:
    """A failed running ingest means nothing new to match: no reconcile call."""
    _seed(temp_db_path)

    with (
        patch(
            "garmin_mcp.ingest.running_ingest.ingest_running_activities",
            side_effect=RuntimeError("garmin boom"),
        ),
        patch(
            "garmin_mcp.analysis.prescription_reconcile.reconcile_prescriptions",
        ) as reconcile_mock,
    ):
        result = catch_up_ingest(
            end_date="2026-06-20",
            domains=["running"],
            db_path=str(temp_db_path),
        )

    reconcile_mock.assert_not_called()
    assert "prescriptions_reconciled" not in result


# ---------------------------------------------------------------------------
# hiking domain (issue #921)
# ---------------------------------------------------------------------------


@pytest.mark.unit
def test_catch_up_hiking_domain_window(temp_db_path: Path) -> None:
    """domains=['hiking'] resolves its window from get_latest_hiking_date."""
    init_schema(temp_db_path)
    with get_write_connection(str(temp_db_path)) as conn:
        conn.execute(
            "INSERT INTO hiking_sessions (activity_id, activity_date) VALUES (?, ?)",
            [3001, "2026-08-11"],
        )

    with patch(
        "garmin_mcp.ingest.hiking_ingest.ingest_hiking_sessions",
        return_value={"discovered": 0, "ingested": 0, "skipped_existing": 0},
    ) as hiking_mock:
        result = catch_up_ingest(
            end_date="2026-08-16",
            domains=["hiking"],
            db_path=str(temp_db_path),
        )

    hiking_mock.assert_called_once_with(
        "2026-08-11", "2026-08-16", db_path=str(temp_db_path)
    )
    assert "hiking" in result
    assert result["window"]["hiking"] == {"start": "2026-08-11", "end": "2026-08-16"}


# ---------------------------------------------------------------------------
# wellness domain (issue #508)
# ---------------------------------------------------------------------------


def _insert_wellness(db_path: Path, *, wellness_id: int, date: str) -> None:
    """Insert one daily_wellness row (minimal columns)."""
    with get_write_connection(str(db_path)) as conn:
        conn.execute(
            "INSERT INTO daily_wellness (wellness_id, date) VALUES (?, ?)",
            [wellness_id, date],
        )


@pytest.mark.unit
def test_catch_up_includes_wellness_by_default(temp_db_path: Path) -> None:
    """Omitting domains runs wellness too: results and window carry it."""
    init_schema(temp_db_path)

    with (
        patch(
            "garmin_mcp.ingest.running_ingest.ingest_running_activities",
            return_value={},
        ),
        patch(
            "garmin_mcp.ingest.weight_ingest.ingest_weight_range",
            return_value={},
        ),
        patch(
            "garmin_mcp.ingest.strength_ingest.ingest_strength_sessions",
            return_value={},
        ),
        patch(
            "garmin_mcp.ingest.wellness_ingest.ingest_wellness_range",
            return_value={"ingested_days": 0, "with_data": 0, "dates": []},
        ) as wellness_mock,
        patch(
            "garmin_mcp.ingest.energy_ingest.ingest_energy_range",
            return_value={"ingested_days": 0, "with_intake": 0, "dates": []},
        ),
    ):
        result = catch_up_ingest(end_date="2026-06-25", db_path=str(temp_db_path))

    wellness_mock.assert_called_once()
    assert "wellness" in result
    assert "wellness" in result["window"]


@pytest.mark.unit
def test_catch_up_wellness_window_from_latest(temp_db_path: Path) -> None:
    """start_date omitted -> wellness start resolves to its latest stored date."""
    init_schema(temp_db_path)
    _insert_wellness(temp_db_path, wellness_id=1, date="2026-06-20")

    with (
        patch(
            "garmin_mcp.ingest.wellness_ingest.ingest_wellness_range",
            return_value={"ingested_days": 0, "with_data": 0, "dates": []},
        ),
    ):
        result = catch_up_ingest(
            end_date="2026-06-25",
            domains=["wellness"],
            db_path=str(temp_db_path),
        )

    assert result["window"]["wellness"]["start"] == "2026-06-20"


@pytest.mark.unit
def test_catch_up_wellness_empty_db_floor(temp_db_path: Path) -> None:
    """Empty daily_wellness + no start_date -> floor at end - 30 days."""
    init_schema(temp_db_path)

    with (
        patch(
            "garmin_mcp.ingest.wellness_ingest.ingest_wellness_range",
            return_value={"ingested_days": 0, "with_data": 0, "dates": []},
        ),
    ):
        result = catch_up_ingest(
            end_date="2026-06-25",
            domains=["wellness"],
            db_path=str(temp_db_path),
        )

    assert result["window"]["wellness"]["start"] == "2026-05-26"


@pytest.mark.unit
def test_catch_up_wellness_explicit_start_backfill(temp_db_path: Path) -> None:
    """Explicit start_date -> wellness window uses it (backfill path)."""
    init_schema(temp_db_path)

    with (
        patch(
            "garmin_mcp.ingest.wellness_ingest.ingest_wellness_range",
            return_value={"ingested_days": 0, "with_data": 0, "dates": []},
        ),
    ):
        result = catch_up_ingest(
            start_date="2025-01-01",
            end_date="2025-01-03",
            domains=["wellness"],
            db_path=str(temp_db_path),
        )

    assert result["window"]["wellness"]["start"] == "2025-01-01"


@pytest.mark.integration
def test_catch_up_wellness_ingests_range(tmp_path: Path) -> None:
    """domains=['wellness'] backfill ingests every cached day into daily_wellness
    and the result is JSON-serializable."""
    import json

    from garmin_mcp.database.connection import get_connection

    db_path = tmp_path / "test.duckdb"
    wellness_dir = tmp_path / "wellness"
    wellness_dir.mkdir(parents=True, exist_ok=True)

    init_schema(db_path)

    dates = ["2026-06-20", "2026-06-21", "2026-06-22"]
    payload = {
        "stats": {"restingHeartRate": 48, "averageStressLevel": 30},
        "hrv": {
            "hrvSummary": {
                "lastNightAvg": 60,
                "status": "BALANCED",
                "baseline": {"lowUpper": 55, "balancedUpper": 75},
            }
        },
        "sleep": {
            "dailySleepDTO": {
                "sleepTimeSeconds": 26000,
                "sleepScores": {"overall": {"value": 80}},
            }
        },
        "training_readiness": [{"score": 70}],
    }
    for date_str in dates:
        with open(wellness_dir / f"{date_str}.json", "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)

    with (
        patch(
            "garmin_mcp.ingest.wellness_ingest.get_wellness_raw_dir",
            return_value=wellness_dir,
        ),
        patch("garmin_mcp.ingest.wellness_ingest.time.sleep"),
    ):
        result = catch_up_ingest(
            start_date="2026-06-20",
            end_date="2026-06-22",
            domains=["wellness"],
            db_path=str(db_path),
        )

    assert result["wellness"]["ingested_days"] == 3
    # Result must survive the MCP serialization boundary.
    json.dumps(result, default=str)

    with get_connection(str(db_path)) as conn:
        count_row = conn.execute("SELECT COUNT(*) FROM daily_wellness").fetchone()
    assert count_row is not None and count_row[0] == 3


# ---------------------------------------------------------------------------
# energy domain (issue #1433)
# ---------------------------------------------------------------------------


@pytest.mark.integration
def test_energy_window_refetches_settle_days(temp_db_path: Path) -> None:
    """Today's partial row is the latest energy date, yet the window still
    reaches back SETTLE_DAYS so the still-settling days are re-fetched."""
    init_schema(temp_db_path)
    with get_write_connection(str(temp_db_path)) as conn:
        conn.execute(
            "INSERT INTO daily_energy (date, coverage_seconds) VALUES (?, ?)",
            ["2026-09-26", 37_260],
        )

    with patch(
        "garmin_mcp.ingest.energy_ingest.ingest_energy_range",
        return_value={"ingested_days": 8, "with_intake": 0, "dates": []},
    ) as energy_mock:
        result = catch_up_ingest(
            end_date="2026-09-26",
            domains=["energy"],
            db_path=str(temp_db_path),
        )

    energy_mock.assert_called_once_with(
        "2026-09-19", "2026-09-26", db_path=str(temp_db_path)
    )
    assert result["window"]["energy"] == {"start": "2026-09-19", "end": "2026-09-26"}
