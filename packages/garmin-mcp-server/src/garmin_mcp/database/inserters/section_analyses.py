"""
SectionAnalysisInserter - Insert section analysis data to DuckDB

Inserts section analysis data into section_analyses table.
Supports both file-based and dict-based insertion.
"""

import json
import logging
from pathlib import Path
from typing import TYPE_CHECKING, Any

from garmin_mcp.database.db_writer import GarminDBWriter

if TYPE_CHECKING:
    from garmin_mcp.database.db_reader import GarminDBReader

logger = logging.getLogger(__name__)


def insert_section_analysis(
    activity_id: int,
    activity_date: str,
    section_type: str,
    analysis_file: str | None = None,
    analysis_data: dict[str, Any] | None = None,
    agent_name: str | None = None,
    agent_version: str = "1.0",
    db_path: str | None = None,
) -> bool:
    """
    Insert section analysis data into DuckDB with auto-generated metadata.

    Supports two modes:
    1. File-based: Load from analysis_file JSON
    2. Dict-based: Use analysis_data directly (RECOMMENDED - no file creation)

    Metadata will be auto-generated if not present in the data.

    Args:
        activity_id: Activity ID
        activity_date: Activity date (YYYY-MM-DD)
        section_type: Section type (``run_note``; a legacy type only when
            repairing a historical row)
        analysis_file: Optional path to section analysis JSON file
        analysis_data: Optional dict containing analysis data
        agent_name: Optional agent name (defaults to run-note-analyst for
            ``run_note``, else {section_type}-section-analyst)
        agent_version: Agent version (defaults to "1.0")
        db_path: Optional DuckDB path (default: data/database/garmin_performance.duckdb)

    Returns:
        True if successful, False otherwise
    """
    try:
        # Validate inputs
        if analysis_file is None and analysis_data is None:
            logger.error("Either analysis_file or analysis_data must be provided")
            return False

        if analysis_file is not None and analysis_data is not None:
            logger.error("Cannot provide both analysis_file and analysis_data")
            return False

        # Load analysis data
        if analysis_file is not None:
            # File-based mode
            analysis_path = Path(analysis_file)
            if not analysis_path.exists():
                logger.error(f"Analysis file not found: {analysis_file}")
                return False

            with open(analysis_path, encoding="utf-8") as f:
                data = json.load(f)
        else:
            # Dict-based mode (RECOMMENDED)
            data = analysis_data

        # Initialize DB writer
        writer = GarminDBWriter(db_path=db_path) if db_path else GarminDBWriter()

        # Insert section analysis (metadata will be auto-generated)
        success = writer.insert_section_analysis(
            activity_id=activity_id,
            activity_date=activity_date,
            section_type=section_type,
            analysis_data=data,
            agent_name=agent_name,
            agent_version=agent_version,
        )

        if not success:
            logger.error(
                f"Failed to insert section analysis for {activity_id} ({section_type})"
            )
            return False

        logger.info(
            f"Successfully inserted section analysis for activity {activity_id} ({section_type})"
        )
        return True

    except Exception as e:
        logger.error(f"Error inserting section analysis: {e}")
        return False


#: ``analysis_data`` key under which a run_note keeps the report scenes it was
#: written against (#1328). Only the gated insert writes it; the web page renders
#: these scenes when present and falls back to the live report's otherwise.
REPORT_MOMENTS_KEY = "report_moments"


def insert_gated_section_analysis(
    activity_id: int,
    activity_date: str,
    section_type: str,
    analysis_data: dict[str, Any],
    *,
    reader: "GarminDBReader",
    writer: GarminDBWriter,
    run_id: int | None = None,
) -> str | None:
    """Insert one section only if it passes the merge gates (#1687).

    The single gate both the merge script and the ``insert_section_analysis_dict``
    tool go through, so a section reaching the page from home or from the remote
    MCP has been checked the same way:

    1. the section schema (the JSON may differ from what the analyst
       validated, and a stray legacy section type is refused);
    2. no emoji (the web app shows none, #1428) and no internal words (#1847)
       in the prose;
    3. for ``run_note``: the run report exists and every claim resolves against
       it (grounding gate, #1253). The report's scenes are stored with the note
       under :data:`REPORT_MOMENTS_KEY`, overriding any agent-supplied value.

    Args:
        activity_id: Activity ID.
        activity_date: Activity date (YYYY-MM-DD).
        section_type: Section type (only ``run_note`` passes the schema gate).
        analysis_data: The section's ``analysis_data``.
        reader: Reader used to fetch the run report for the grounding gate.
        writer: Writer the row is appended with.
        run_id: Analysis run id shared by the sections of one run; ``None``
            allocates a fresh one.

    Returns:
        ``None`` when the row was inserted, otherwise the reason it was not
        (nothing is written in that case).
    """
    from garmin_mcp.validation.internal_words import (
        find_internal_words,
        internal_words_message,
    )
    from garmin_mcp.validation.pictographs import find_pictographs
    from garmin_mcp.validation.section_schemas import validate_section_data
    from garmin_mcp.validation.validators import check_run_note_grounding

    valid, schema_errors = validate_section_data(section_type, analysis_data)
    if not valid:
        return f"{section_type}: schema validation failed: {schema_errors}"

    emoji_paths = find_pictographs(analysis_data)
    if emoji_paths:
        return (
            f"{section_type}: emoji in prose at {', '.join(emoji_paths)}; "
            "write the word instead"
        )

    word_hits = find_internal_words(analysis_data)
    if word_hits:
        return f"{section_type}: {internal_words_message(word_hits)}"

    if section_type == "run_note":
        report = reader.get_run_report(activity_id)
        if not report:
            return (
                f"{section_type}: no run report for activity "
                f"{activity_id}; cannot verify the claims"
            )
        ok, reason = check_run_note_grounding(analysis_data, report)
        if not ok:
            return f"{section_type}: {reason}"
        analysis_data = {
            **analysis_data,
            REPORT_MOMENTS_KEY: report.get("moments") or [],
        }

    success = writer.insert_section_analysis(
        activity_id=activity_id,
        activity_date=activity_date,
        section_type=section_type,
        analysis_data=analysis_data,
        run_id=run_id if run_id is not None else writer.next_run_id(),
    )
    if not success:
        return f"{section_type}: insert returned False"
    return None
