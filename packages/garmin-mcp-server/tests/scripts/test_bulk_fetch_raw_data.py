"""``bulk_fetch_raw_data --force`` keeps what is stored when Garmin gives nothing.

Runs the real fetcher on real cache files with a mocked Garmin client.
"""

import json
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import pytest

from garmin_mcp.scripts.bulk_fetch_raw_data import BulkRawDataFetcher

ACTIVITY_ID = 30000000003


def _threshold(
    heart_rate: int | None, speed: float | None, watts: int | None
) -> dict[str, Any]:
    """The shape garminconnect returns; "nothing" is every value None."""
    return {
        "speed_and_heart_rate": {
            "calendarDate": "2026-06-01T06:00:00.0" if heart_rate else None,
            "speed": speed,
            "heartRate": heart_rate,
        },
        "power": {"functionalThresholdPower": watts} if watts else {},
    }


STORED = _threshold(165, 0.33, 300)


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    mock = MagicMock()
    monkeypatch.setattr(
        "garmin_mcp.ingest.raw_data_fetcher.get_garmin_client", lambda: mock
    )
    monkeypatch.setattr("garmin_mcp.ingest.retry.time.sleep", lambda *_: None)
    return mock


@pytest.fixture
def lactate_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A stored run whose lactate threshold file holds STORED."""
    monkeypatch.setenv("GARMIN_DATA_DIR", str(tmp_path / "data"))
    from garmin_mcp.utils.paths import get_raw_dir

    directory = get_raw_dir() / "activity" / str(ACTIVITY_ID)
    assert directory.is_relative_to(tmp_path)
    directory.mkdir(parents=True)
    for name in ("activity", "splits", "weather", "gear", "hr_zones", "vo2_max"):
        (directory / f"{name}.json").write_text('{"stored": 1}', encoding="utf-8")
    (directory / "activity_details.json").write_text('{"stored": 1}', encoding="utf-8")
    path = directory / "lactate_threshold.json"
    path.write_text(json.dumps(STORED), encoding="utf-8")
    return path


def _force_fetch(client: MagicMock) -> None:
    fetcher = BulkRawDataFetcher(api_types=["lactate_threshold"], force=True)
    fetcher.fetch_single_activity(ACTIVITY_ID)
    client.get_lactate_threshold.assert_called()


@pytest.mark.integration
@pytest.mark.parametrize(
    "answer",
    [
        RuntimeError("garmin down"),
        None,
        {},
        _threshold(None, None, None),
        _threshold(None, None, 310),
        _threshold(168, 0.34, None),
        _threshold(None, 0.34, 310),
        _threshold(168, None, 310),
    ],
    ids=[
        "error",
        "none",
        "empty",
        "all-null",
        "only-power",
        "no-power",
        "no-heart-rate",
        "no-speed",
    ],
)
def test_force_keeps_stored_lactate_threshold(
    client: MagicMock, lactate_file: Path, answer: Any
) -> None:
    client.get_lactate_threshold.side_effect = [answer] * 10

    _force_fetch(client)

    assert json.loads(lactate_file.read_text(encoding="utf-8")) == STORED


@pytest.mark.integration
def test_force_replaces_lactate_threshold_with_a_real_answer(
    client: MagicMock, lactate_file: Path
) -> None:
    new = _threshold(168, 0.34, 310)
    client.get_lactate_threshold.return_value = new

    _force_fetch(client)

    assert json.loads(lactate_file.read_text(encoding="utf-8")) == new


@pytest.mark.integration
@pytest.mark.parametrize("broken", ["", "{bad"])
def test_force_repairs_an_unreadable_file(
    client: MagicMock, lactate_file: Path, broken: str
) -> None:
    lactate_file.write_text(broken, encoding="utf-8")
    client.get_lactate_threshold.return_value = STORED

    _force_fetch(client)

    assert json.loads(lactate_file.read_text(encoding="utf-8")) == STORED


@pytest.mark.integration
def test_failed_first_fetch_still_writes_the_placeholder(
    client: MagicMock, lactate_file: Path
) -> None:
    lactate_file.unlink()
    client.get_lactate_threshold.side_effect = RuntimeError("garmin down")

    _force_fetch(client)

    assert json.loads(lactate_file.read_text(encoding="utf-8")) == {
        "speed_and_heart_rate": None,
        "power": None,
    }
