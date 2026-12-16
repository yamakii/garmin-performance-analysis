"""Single-run report tool definition (#1250).

``get_run_report`` is the one deterministic answer to "how did this run go?":
the plan verdict, every metric against the athlete's own normal range, the
turning points of the run and the conditions it was run in. The Web page, the
run-note agent and the coaching skills all read this same payload, so the tool
is a thin delegation to ``GarminDBReader.get_run_report`` -- no statistics live
here.
"""

from __future__ import annotations

import logging
from typing import Any

from pydantic import BaseModel, Field

from garmin_mcp.database.db_reader import GarminDBReader
from garmin_mcp.tools.registry import ToolDef

logger = logging.getLogger(__name__)


class GetRunReportParams(BaseModel):
    """Arguments for ``get_run_report``."""

    activity_id: int = Field(
        description="Activity ID to build the deterministic run report for.",
    )


def _get_run_report(reader: GarminDBReader, p: GetRunReportParams) -> Any:
    return reader.get_run_report(p.activity_id)


def _get_run_note_inputs(reader: GarminDBReader, p: GetRunReportParams) -> Any:
    # The run-note agent fetches its two inputs itself in one call instead of
    # the workflow's fetch stage re-typing both JSON payloads into its prompt
    # (#1362): that transcription was ~40 s of every analysis.
    from garmin_mcp.scripts.prefetch_activity_context import (
        build_run_note_context,
        prefetch_activity_context,
    )

    report = reader.get_run_report(p.activity_id)
    if report is None:
        return {
            "error": f"activity {p.activity_id} has no run report",
            "activity_id": p.activity_id,
        }
    return {
        "activity_id": p.activity_id,
        "report": report,
        "context": build_run_note_context(prefetch_activity_context(p.activity_id)),
    }


RUN_REPORT_TOOLS: list[ToolDef] = [
    ToolDef(
        name="get_run_report",
        remote=True,
        description=(
            "Get the deterministic report for one run: everything the "
            "single-run page and the run note are built from, in one call. "
            "Returns activity_id, activity_date, intensity_category, purpose "
            "({id, label_ja, source}: what the run was for -- declared on the "
            "prescription, the session_type default, inferred from the run's "
            "own data, or unknown; hedge an inferred one), headline "
            "(plan_label, flag_count, flag_labels -- adverse signals plus the "
            "label_ja of concern moments), "
            "plan (verdict ✅/🟡/🔴 against the day's prescription -- the worst "
            "of every check -- its title, checks and hr_ceiling "
            "{bpm, seconds_over, pct_over}. Each check is {axis, label_ja, "
            "target, actual, status, on_plan, verdict, segments}: intensity "
            "and volume, then the axes derived from what the prescription's "
            "steps asked for, judged on the laps matched to each step -- "
            "hr_ceiling, stages, hr_band/hr_band_2..., pace_band, "
            "reps/reps_2..., strides, continuity (a legacy easy/long/recovery "
            "row keeps hr_ceiling, continuity and strides as before); status "
            "is on_plan/off_plan/short/missing or insufficient (the laps could "
            "not be matched to the steps: not judged, verdict '-'), segments "
            "the per-step detail; with a time series the ceiling "
            "row, seconds_over and pct_over cover steady running only -- "
            "stops, auto-pause resumes, bursts and stride/recovery laps are "
            "left out together with the HR recovery after each, detected from "
            "the HR trace (back to the pre-event baseline, a new plateau, or "
            "180 s at most); without one the zone totals stand; null when the "
            "day had no prescription), judged_share ({hr, form}: the share of "
            "the run's time the ceiling and the form signals were judged on, "
            "null without a time series), signals (per metric: today, "
            "expected, the athlete's own normal_low/normal_high, z, status "
            "within/edge/outside/insufficient, adverse, streak, n, reason; "
            "form signals are insufficient with reason low_judged_share when "
            "less than half of the run was steady running), "
            "zones (HR zone percentages), moments (2-5 deterministic turning "
            "points, each with a label_ja and a unit of km or step, real "
            "positions km_from/km_to + t_from_s/t_to_s, facts, and policy "
            "{verdict, reason} judging the scene against the purpose: concern "
            "(a deviation from what the run was for -- the only moments a "
            "growth point may rest on), acceptable (expected or allowed, e.g. "
            "a walk break on an aerobic long run) or neutral (descriptive; "
            "step scenes are always neutral); a block of "
            "strides and their jogs is one strides moment with facts reps, "
            "fastest_pace_s_per_km, median_pace_s_per_km, median_cadence_spm, "
            "peak_hr and hr_at_next_start per rep), flow (the "
            "series the chart draws: axis distance/time, total_km, total_s, "
            "segments -- each with pace, avg/max HR and elevation_gain_m / "
            "elevation_loss_m -- steps and the fragment count), recurrence (moment "
            "kinds that keep happening at the same point of the run), phases "
            "(warmup/run/recovery/cooldown pace and HR), conditions "
            "(temp_c, humidity_pct, "
            "wind_mps, terrain, elevation_gain_m), athlete_context (what the "
            "athlete said about the run: items [{kind, value, load_kg, "
            "source, note}], load_kg, and inferred {commute} -- a read-time "
            "guess from a weekday start at or after 17:00 whose start and end "
            "points are over 1.5 km apart, null when a commute row is "
            "stated; never written back), vs_previous (delta chips "
            "against the previous run of the same kind -- a tempo / threshold "
            "/ interval prescription the run reached (>= 25 % of its time in "
            "zone 3+) counts as that session, otherwise the intensity family; "
            "previous_session_title names what it was prescribed as; "
            "conditions {temp_c, hr_source, z3_plus_pct} sets the pair side "
            "by side; comparability "
            "{excluded_metrics, reasons} names the deltas dropped because the "
            "dynamics sensor, the HR sensor or the stated load differs), "
            "sensors {dynamics_source, hr_source}, provenance (each metric "
            "measured / device_derived / computed: GCT and VO are measured "
            "only by a pod, stride length is device-derived), "
            "next_run_target (what the "
            "next run of this kind should look like) and next_session (what "
            "the athlete actually does next: date, days_ahead, session_type, "
            "title, target_km/target_minutes, hr_low/hr_high and whether it "
            "came from the plan, the long-run ladder or a projection). "
            "Returns null when the activity does not exist."
        ),
        params=GetRunReportParams,
        handler=_get_run_report,
        cli_group="analysis",
        cli_name="run-report",
    ),
    ToolDef(
        name="get_run_note_inputs",
        remote=True,
        description=(
            "Get everything the run-note (coach review) agent writes from, in "
            "one call: report (exactly get_run_report) and context (the coach "
            "subset of prefetch_activity_context: training_type, "
            "week_position, prescription_for_run {title, session_type, "
            "target_km, target_minutes, hr_low, hr_high, rationale, "
            "structure, purpose, strides}, "
            "morning_wellness, vs_previous, previous_same_type, the top 3 "
            "similar_workouts, gear, long_run_gate, athlete_context (as in "
            "the report) and coaching_rules (the athlete's active rules of "
            "scope all / run_note: rule_id, scope, rule_text, rationale) and "
            "standing (get_current_standing as of the activity date: goals "
            "[race_name, race_date, priority, distance_km, "
            "goal_pace_sec_per_km, run_avg_pace_vs_goal_s_per_km, "
            "weeks_to_race], block {phase, purpose, "
            "week_position, current_step} or null, proven {longest_run, "
            "build_baseline_km}; null on error); "
            "null when the bundle failed). Returns {error, activity_id} when the activity has no "
            "run report."
        ),
        params=GetRunReportParams,
        handler=_get_run_note_inputs,
        cli_group="analysis",
        cli_name="run-note-inputs",
    ),
]


RUN_REPORT_TOOLS_BY_NAME: dict[str, ToolDef] = {d.name: d for d in RUN_REPORT_TOOLS}
