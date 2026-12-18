"""Tests for the physiology tools (dispatched via the single-source registry)."""

import json
from unittest.mock import MagicMock

import pytest

from garmin_mcp.tools import ALL_DEFS_BY_NAME
from tests.handlers.conftest import dispatch_tool

# ---------------------------------------------------------------------------
# registry membership tests
# ---------------------------------------------------------------------------

EXPECTED_TOOL_NAMES = [
    "get_form_evaluations",
    "get_hr_efficiency_analysis",
    "get_heart_rate_zones_detail",
    "get_vo2_max_data",
    "get_lactate_threshold_data",
]


@pytest.mark.unit
class TestToolRegistration:
    """Physiology tools are registered in the single-source registry."""

    @pytest.mark.parametrize("tool_name", EXPECTED_TOOL_NAMES)
    def test_physiology_tool_registered(self, tool_name: str) -> None:
        assert tool_name in ALL_DEFS_BY_NAME


# ---------------------------------------------------------------------------
# Simple method tests (5 methods, all same db_reader delegation pattern)
# ---------------------------------------------------------------------------

SIMPLE_METHODS = [
    ("get_form_evaluations", "get_form_evaluations"),
    ("get_hr_efficiency_analysis", "get_hr_efficiency_analysis"),
    ("get_heart_rate_zones_detail", "get_heart_rate_zones_detail"),
    ("get_vo2_max_data", "get_vo2_max_data"),
    ("get_lactate_threshold_data", "get_lactate_threshold_data"),
]

SAMPLE_DATA = {
    "get_form_evaluations": {
        "activity_id": 12345,
        "evaluations": [
            {"metric": "GCT", "score": 4, "stars": "****"},
        ],
    },
    "get_hr_efficiency_analysis": {
        "activity_id": 12345,
        "training_type": "base_run",
        "zone_distribution": {"zone1": 10, "zone2": 50, "zone3": 30},
    },
    "get_heart_rate_zones_detail": {
        "activity_id": 12345,
        "zones": [
            {"zone": 1, "low": 100, "high": 130, "time_seconds": 120},
        ],
    },
    "get_vo2_max_data": {
        "activity_id": 12345,
        "vo2_max": 52.3,
        "fitness_age": 28,
    },
    "get_lactate_threshold_data": {
        "activity_id": 12345,
        "lt_heart_rate": 168,
        "lt_speed": 3.8,
        "lt_power": 320,
    },
}


@pytest.mark.unit
class TestSimpleMethods:
    """Test the 5 simple delegation methods that call db_reader and return JSON."""

    @pytest.mark.asyncio
    @pytest.mark.parametrize("tool_name,reader_method", SIMPLE_METHODS)
    async def test_returns_data(
        self,
        mock_db_reader: MagicMock,
        tool_name: str,
        reader_method: str,
    ) -> None:
        expected = SAMPLE_DATA[tool_name]
        getattr(mock_db_reader, reader_method).return_value = expected

        result = dispatch_tool(mock_db_reader, tool_name, {"activity_id": 12345})

        assert len(result) == 1
        parsed = json.loads(result[0].text)
        assert parsed == expected
        getattr(mock_db_reader, reader_method).assert_called_once_with(12345)

    @pytest.mark.asyncio
    @pytest.mark.parametrize("tool_name,reader_method", SIMPLE_METHODS)
    async def test_returns_none(
        self,
        mock_db_reader: MagicMock,
        tool_name: str,
        reader_method: str,
    ) -> None:
        getattr(mock_db_reader, reader_method).return_value = None

        result = dispatch_tool(mock_db_reader, tool_name, {"activity_id": 99999})

        assert len(result) == 1
        parsed = json.loads(result[0].text)
        assert parsed is None

    @pytest.mark.asyncio
    @pytest.mark.parametrize("tool_name,reader_method", SIMPLE_METHODS)
    async def test_returns_empty_dict(
        self,
        mock_db_reader: MagicMock,
        tool_name: str,
        reader_method: str,
    ) -> None:
        getattr(mock_db_reader, reader_method).return_value = {}

        result = dispatch_tool(mock_db_reader, tool_name, {"activity_id": 12345})

        assert len(result) == 1
        parsed = json.loads(result[0].text)
        assert parsed == {}
