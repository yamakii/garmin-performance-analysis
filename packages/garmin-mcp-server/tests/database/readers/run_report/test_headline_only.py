"""The headline on its own, for lists of runs (#1776).

The activity list shows one line per run. It has to be the line the run page
shows, without paying for the look-back over earlier runs.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.database.readers import run_report
from tests.database.readers.run_report._helpers import (
    ACTIVITY_ID,
    TODAY,
    _report,
    _seed_history,
    _seed_prescription,
    _seed_run,
)


def _seed(db_path: Path, *, hr_high: int) -> None:
    """Today's easy run at HR 140 after a dozen like it, under a ceiling."""
    _seed_history(db_path, count=12)
    _seed_run(db_path, activity_id=ACTIVITY_ID, activity_date=TODAY, split_hr=140)
    _seed_prescription(
        db_path,
        on_date=TODAY,
        session_type="easy",
        target_km=None,
        target_minutes=30,
        hr_low=None,
        hr_high=hr_high,
        prescription_id=1,
    )


@pytest.mark.integration
@pytest.mark.parametrize("hr_high", [135, 150])
def test_headline_equals_the_reports_own(reader_db_path: Path, hr_high: int) -> None:
    _seed(reader_db_path, hr_high=hr_high)

    report = _report(reader_db_path)
    headline = GarminDBReader(str(reader_db_path)).get_run_headline(ACTIVITY_ID)

    assert report is not None
    assert headline == report["headline"]


@pytest.mark.integration
def test_headline_follows_a_changed_prescription(reader_db_path: Path) -> None:
    """Nothing is kept between reads, so a new plan shows at once."""
    _seed_history(reader_db_path, count=12)
    _seed_run(reader_db_path, activity_id=ACTIVITY_ID, activity_date=TODAY)
    reader = GarminDBReader(str(reader_db_path))
    before = reader.get_run_headline(ACTIVITY_ID)
    _seed_prescription(reader_db_path, on_date=TODAY, prescription_id=1)

    after = reader.get_run_headline(ACTIVITY_ID)

    assert before is not None and before["plan_label"] == run_report.NO_PLAN_LABEL
    assert after is not None and after["plan_label"] != run_report.NO_PLAN_LABEL


@pytest.mark.integration
def test_headline_reads_no_earlier_time_series(
    reader_db_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _seed(reader_db_path, hr_high=150)
    read: list[int] = []

    def record(_conn: object, activity_id: int) -> list[dict[str, object]]:
        read.append(activity_id)
        return []

    monkeypatch.setattr(run_report, "_fetch_hr_samples", record)

    GarminDBReader(str(reader_db_path)).get_run_headline(ACTIVITY_ID)

    assert read == [ACTIVITY_ID]


@pytest.mark.integration
def test_headline_of_an_unknown_run_is_none(reader_db_path: Path) -> None:
    assert GarminDBReader(str(reader_db_path)).get_run_headline(1) is None
