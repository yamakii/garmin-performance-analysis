"""
Workflow Planner for Garmin Performance Analysis

This module orchestrates the full analysis workflow from data collection
to report generation, with DuckDB integration for activity date resolution.
"""

import json
import logging
from datetime import datetime
from typing import Any

from garmin_mcp.database.db_reader import GarminDBReader

logger = logging.getLogger(__name__)


class WorkflowPlanner:
    """
    Orchestrates the full analysis workflow.

    Workflow:
    1. Data collection (GarminIngestWorker)
    2. Data validation
    3. Section analyses (5 agents in parallel)
    4. Report generation
    """

    def __init__(self, db_path: str | None = None):
        """Initialize workflow planner with optional DuckDB path."""
        if db_path is None:
            from garmin_mcp.utils.paths import get_default_db_path

            db_path = get_default_db_path()

        self.db_path = db_path
        self.db_reader = GarminDBReader(self.db_path)

    def execute_full_workflow(
        self, date: str, force_refetch: list[str] | None = None
    ) -> dict[str, Any]:
        """
        Execute the full analysis workflow.

        Args:
            date: Activity date YYYY-MM-DD format
            force_refetch: List of API file names to re-read from Garmin

        Returns:
            Workflow result: activity_id, date, form_evaluation_status, files,
            timestamp

        Raises:
            ValueError: If no activity found for date
            ValueError: If multiple activities found (user must specify activity_id)
        """
        from garmin_mcp.form_baseline.evaluator import evaluate_form_safely
        from garmin_mcp.ingest.garmin_worker import GarminIngestWorker
        from garmin_mcp.ingest.raw_data_fetcher import RUN_REFETCH_FILES

        logger.info(f"Starting workflow for date: {date}")

        worker = GarminIngestWorker(db_path=self.db_path)

        # Step 1: Data collection and DuckDB insertion (via save_data)
        logger.info(f"Processing activity by date: {date}")
        ingest_result = worker.process_activity_by_date(
            date, force_refetch=force_refetch
        )
        activity_id = ingest_result["activity_id"]
        date = ingest_result["date"]

        # Step 2: Form evaluation (shared with the catch-up ingest path, #1600)
        logger.info(f"Evaluating form metrics for activity {activity_id}")
        form_evaluation_status = evaluate_form_safely(
            activity_id, date, str(self.db_path)
        )

        # Raised after the evaluation, so what was stored is evaluated too.
        if ingest_result["status"] != "success":
            # The summary is called activity in refetch, activity_basic internally.
            missing = [
                "activity" if name == "activity_basic" else name
                for name in ingest_result["completeness"]["missing"]
            ]
            message = (
                f"Garmin did not return: {', '.join(missing)}. The rest of the run is "
                "stored, and data already saved for these is unchanged."
            )
            retry = [name for name in missing if name in RUN_REFETCH_FILES]
            if retry:
                message += (
                    f" To try again, call ingest_activity with refetch={retry}; "
                    "without refetch the saved data is reused."
                )
            raise ValueError(message)

        result = {
            "activity_id": activity_id,
            "date": date,
            "form_evaluation_status": form_evaluation_status,
            "files": ingest_result["files"],
            "timestamp": datetime.now().isoformat(),
        }

        logger.info(f"Workflow completed: form_evaluation={form_evaluation_status}")
        return result


def main():
    """Main entry point for workflow planner."""
    import sys

    if len(sys.argv) < 2:
        print("Usage: python -m tools.planner.workflow_planner <date>")
        print("Example: python -m tools.planner.workflow_planner 2025-10-05")
        sys.exit(1)

    date = sys.argv[1]

    planner = WorkflowPlanner()
    result = planner.execute_full_workflow(date)

    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
