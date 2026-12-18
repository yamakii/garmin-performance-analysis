"""get_run_report on the fixture run, through the tool boundary (#1722)."""

import json

import pytest

from tests.generate_verification_db import FIXTURE_ACTIVITY_ID, RAW_DIR

_LAPS = json.loads(
    (RAW_DIR / "activity" / str(FIXTURE_ACTIVITY_ID) / "splits.json").read_text(
        encoding="utf-8"
    )
)["lapDTOs"]


@pytest.mark.integration
def test_run_report_is_deterministic(call_tool) -> None:
    first = call_tool("get_run_report", {"activity_id": FIXTURE_ACTIVITY_ID})
    second = call_tool("get_run_report", {"activity_id": FIXTURE_ACTIVITY_ID})

    assert first is not None
    assert first == second


@pytest.mark.integration
def test_run_report_core_numbers_match_fixture(call_tool) -> None:
    report = call_tool("get_run_report", {"activity_id": FIXTURE_ACTIVITY_ID})

    assert report["activity_id"] == FIXTURE_ACTIVITY_ID
    flow = report["flow"]
    assert flow["total_km"] == pytest.approx(
        sum(lap["distance"] for lap in _LAPS) / 1000
    )
    assert flow["total_s"] == pytest.approx(sum(lap["duration"] for lap in _LAPS))

    segments = flow["segments"]
    assert len(segments) == len(_LAPS)
    for seg, lap in zip(segments, _LAPS, strict=True):
        km = lap["distance"] / 1000
        assert seg["end_km"] - seg["start_km"] == pytest.approx(km)
        assert seg["pace_s_per_km"] == pytest.approx(lap["duration"] / km, abs=0.5)
        assert seg["avg_hr"] == pytest.approx(lap["averageHR"], abs=0.5)
        assert seg["max_hr"] == pytest.approx(lap["maxHR"], abs=0.5)
