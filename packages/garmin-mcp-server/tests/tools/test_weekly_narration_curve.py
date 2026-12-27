"""The narration inputs carry only the recent part of the fitness curve (#1880)."""

from __future__ import annotations

from typing import Any

import pytest

from garmin_mcp.tools.weekly_narration import _trim_curve


@pytest.mark.unit
def test_trim_curve_keeps_the_last_90_days() -> None:
    context: dict[str, Any] = {
        "period_end": "2026-12-27",
        "fitness_curve": {
            "objective_curve": [{"date": "2026-09-28"}, {"date": "2026-09-29"}],
            "garmin_vo2max": [{"date": "2025-01-01"}],
            "optimism_gap": None,
        },
    }
    _trim_curve(context)
    assert context["fitness_curve"] == {
        "objective_curve": [{"date": "2026-09-29"}],
        "garmin_vo2max": [],
        "optimism_gap": None,
    }


@pytest.mark.unit
def test_trim_curve_accepts_a_missing_curve() -> None:
    context: dict[str, Any] = {"period_end": "2026-12-27", "fitness_curve": None}
    _trim_curve(context)
    assert context["fitness_curve"] is None
