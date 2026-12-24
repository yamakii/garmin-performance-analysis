"""
Tests for Form Efficiency Inserter

Test coverage:
- Unit tests for insert_form_efficiency function
- Integration tests with DuckDB
"""

import json

import duckdb
import pytest

from garmin_mcp.database.inserters.form_efficiency import insert_form_efficiency


class TestFormEfficiencyInserter:
    """Test suite for Form Efficiency Inserter."""

    @pytest.mark.unit
    def test_insert_form_efficiency_success(
        self, sample_splits_file, initialized_db_path
    ):
        """Test insert_form_efficiency inserts data successfully."""
        db_path = initialized_db_path
        conn = duckdb.connect(str(db_path))

        result = insert_form_efficiency(
            activity_id=20636804823,
            conn=conn,
            raw_splits_file=str(sample_splits_file),
        )
        conn.close()

        assert result is True
        assert db_path.exists()

    @pytest.mark.unit
    def test_insert_form_efficiency_missing_file(self, tmp_path):
        """Test insert_form_efficiency handles missing file."""
        conn = duckdb.connect(":memory:")

        result = insert_form_efficiency(
            activity_id=12345,
            conn=conn,
            raw_splits_file="/nonexistent/splits.json",
        )
        conn.close()

        assert result is False

    @pytest.mark.unit
    def test_insert_form_efficiency_no_data(self, tmp_path):
        """Test insert_form_efficiency handles missing form metrics."""
        splits_data = {
            "activityId": 12345,
            "lapDTOs": [
                {
                    "distance": 1000.0,
                    # No form metrics
                }
            ],
        }
        splits_file = tmp_path / "splits.json"
        with open(splits_file, "w", encoding="utf-8") as f:
            json.dump(splits_data, f)

        conn = duckdb.connect(":memory:")

        result = insert_form_efficiency(
            activity_id=12345,
            conn=conn,
            raw_splits_file=str(splits_file),
        )
        conn.close()

        assert result is False

    @pytest.mark.integration
    def test_insert_form_efficiency_db_integration(
        self, sample_splits_file, initialized_db_path
    ):
        """Test insert_form_efficiency actually writes to DuckDB."""
        db_path = initialized_db_path
        conn = duckdb.connect(str(db_path))

        result = insert_form_efficiency(
            activity_id=20636804823,
            conn=conn,
            raw_splits_file=str(sample_splits_file),
        )

        assert result is True

        # Check form_efficiency table exists
        tables = conn.execute("SHOW TABLES").fetchall()
        table_names = [t[0] for t in tables]
        assert "form_efficiency" in table_names

        # Check form_efficiency data
        form_eff = conn.execute(
            "SELECT * FROM form_efficiency WHERE activity_id = 20636804823"
        ).fetchall()
        assert len(form_eff) == 1

        # Verify calculated statistics
        row = form_eff[0]
        assert row[0] == 20636804823  # activity_id

        # GCT stats: mean([251.4, 249.3, 249.3, 249.5]) = 249.875
        assert abs(row[1] - 249.875) < 0.01  # gct_average
        assert abs(row[2] - 249.3) < 0.01  # gct_min
        assert abs(row[3] - 251.4) < 0.01  # gct_max
        assert row[4] is not None  # gct_std

        # VO stats: mean([7.22, 7.07, 7.16, 7.09]) = 7.135
        assert abs(row[8] - 7.135) < 0.01  # vo_average
        assert abs(row[9] - 7.07) < 0.01  # vo_min
        assert abs(row[10] - 7.22) < 0.01  # vo_max
        assert row[11] is not None  # vo_std

        # VR stats: mean([8.78, 8.68, 8.64, 8.68]) = 8.695
        assert abs(row[15] - 8.695) < 0.01  # vr_average
        assert abs(row[16] - 8.64) < 0.01  # vr_min
        assert abs(row[17] - 8.78) < 0.01  # vr_max
        assert row[18] is not None  # vr_std

        conn.close()

    @pytest.fixture
    def sample_splits_file(self, tmp_path):
        """Create sample splits.json file with form metrics."""
        splits_data = {
            "activityId": 20636804823,
            "lapDTOs": [
                {
                    "groundContactTime": 251.4,
                    "verticalOscillation": 7.22,
                    "verticalRatio": 8.78,
                    "distance": 1000.0,
                },
                {
                    "groundContactTime": 249.3,
                    "verticalOscillation": 7.07,
                    "verticalRatio": 8.68,
                    "distance": 1000.0,
                },
                {
                    "groundContactTime": 249.3,
                    "verticalOscillation": 7.16,
                    "verticalRatio": 8.64,
                    "distance": 1000.0,
                },
                {
                    "groundContactTime": 249.5,
                    "verticalOscillation": 7.09,
                    "verticalRatio": 8.68,
                    "distance": 1000.0,
                },
            ],
        }

        splits_file = tmp_path / "splits.json"
        with open(splits_file, "w", encoding="utf-8") as f:
            json.dump(splits_data, f, ensure_ascii=False, indent=2)

        return splits_file

    @pytest.mark.integration
    def test_insert_form_efficiency_raw_data_db_integration(
        self, sample_splits_file, initialized_db_path
    ):
        """Test insert_form_efficiency with raw data actually writes to DuckDB."""
        db_path = initialized_db_path
        conn = duckdb.connect(str(db_path))

        result = insert_form_efficiency(
            activity_id=20636804823,
            conn=conn,
            raw_splits_file=str(sample_splits_file),
        )

        assert result is True

        # Check form_efficiency data
        form_eff = conn.execute(
            "SELECT * FROM form_efficiency WHERE activity_id = 20636804823"
        ).fetchall()
        assert len(form_eff) == 1

        # Verify calculated statistics
        row = form_eff[0]
        assert row[0] == 20636804823  # activity_id

        # GCT stats: mean([251.4, 249.3, 249.3, 249.5]) = 249.875
        assert abs(row[1] - 249.875) < 0.01  # gct_average
        assert abs(row[2] - 249.3) < 0.01  # gct_min
        assert abs(row[3] - 251.4) < 0.01  # gct_max
        assert row[4] is not None  # gct_std

        # VO stats: mean([7.22, 7.07, 7.16, 7.09]) = 7.135
        assert abs(row[8] - 7.135) < 0.01  # vo_average
        assert abs(row[9] - 7.07) < 0.01  # vo_min
        assert abs(row[10] - 7.22) < 0.01  # vo_max
        assert row[11] is not None  # vo_std

        # VR stats: mean([8.78, 8.68, 8.64, 8.68]) = 8.695
        assert abs(row[15] - 8.695) < 0.01  # vr_average
        assert abs(row[16] - 8.64) < 0.01  # vr_min
        assert abs(row[17] - 8.78) < 0.01  # vr_max
        assert row[18] is not None  # vr_std

        conn.close()
