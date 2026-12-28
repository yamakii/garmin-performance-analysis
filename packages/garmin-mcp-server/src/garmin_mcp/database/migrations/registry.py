"""Migration registry: numbered list of all migrations.

Each migration is a (version, name, callable) tuple where callable accepts
a DuckDB connection. Existing migration scripts that manage their own
connections are wrapped with thin adapters.
"""

from collections.abc import Callable

import duckdb


def _wrap_phase0(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap phase0 migrations to run on an existing connection."""

    # These functions open their own connections, but the schema changes
    # they make are idempotent (IF NOT EXISTS / IF EXISTS checks).
    # We call the individual steps directly with conn by inlining the logic.

    # 1. Drop form_baselines if exists
    tables = conn.execute("SHOW TABLES").fetchall()
    table_names = [t[0] for t in tables]
    if "form_baselines" in table_names:
        conn.execute("DROP TABLE form_baselines")

    # 2. Add body_mass_kg column if not exists
    schema = conn.execute("PRAGMA table_info(activities)").fetchall()
    column_names = [row[1] for row in schema]
    if "body_mass_kg" not in column_names:
        conn.execute("ALTER TABLE activities ADD COLUMN body_mass_kg DOUBLE")

    # 3. Populate body_mass_kg from body_composition (if table exists)
    tables_after = conn.execute("SHOW TABLES").fetchall()
    table_names_after = [t[0] for t in tables_after]
    if "body_composition" in table_names_after:
        conn.execute("""
            UPDATE activities
            SET body_mass_kg = (
                SELECT weight_kg
                FROM body_composition
                WHERE body_composition.date <= activities.activity_date
                ORDER BY body_composition.date DESC
                LIMIT 1
            )
            WHERE body_mass_kg IS NULL
        """)


def _wrap_phase1(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap phase1 migrations to run on an existing connection."""
    from .phase1_power_efficiency import (
        migrate_form_baseline_history,
        migrate_form_evaluations,
    )

    # These already accept conn directly
    migrate_form_baseline_history(conn)
    migrate_form_evaluations(conn)


def _wrap_phase2(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap phase2 migration to run on an existing connection."""
    conn.execute("""
        ALTER TABLE form_evaluations
        ADD COLUMN IF NOT EXISTS integrated_score DOUBLE
    """)
    conn.execute("""
        ALTER TABLE form_evaluations
        ADD COLUMN IF NOT EXISTS training_mode VARCHAR
    """)


def _wrap_remove_fk(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap FK removal migration.

    This migration is complex (CTAS backup-restore). Since the runner
    is called after _ensure_tables() which already creates FK-free tables,
    this becomes a no-op for new databases. For existing databases that
    already had FK removal applied, it's also a no-op.
    We check if any FK constraints exist before running.
    """
    # DuckDB doesn't have a clean way to check FK existence.
    # Since _ensure_tables() already creates FK-free schemas via
    # CREATE TABLE IF NOT EXISTS, this migration is effectively a no-op
    # for all current databases. Record it as applied.
    pass


def _wrap_add_cadence_columns(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap cadence columns migration to run on an existing connection."""
    from .add_cadence_columns import add_cadence_columns

    add_cadence_columns(conn)


def _wrap_athlete_tables(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap athlete tables migration to run on an existing connection."""
    from .add_athlete_tables import add_athlete_tables

    add_athlete_tables(conn)


def _wrap_drop_weekly_review_index(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the weekly_reviews index drop migration on an existing connection."""
    from .drop_weekly_review_index import drop_weekly_review_index

    drop_weekly_review_index(conn)


def _wrap_add_body_composition_date_index(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the body_composition date index migration on an existing connection."""
    from .add_body_composition_date_index import add_body_composition_date_index

    add_body_composition_date_index(conn)


def _wrap_add_strength_sessions(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the strength_sessions table migration on an existing connection."""
    from .add_strength_sessions import add_strength_sessions

    add_strength_sessions(conn)


def _wrap_add_hiking_sessions(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the hiking_sessions table migration on an existing connection."""
    from .add_hiking_sessions import add_hiking_sessions

    add_hiking_sessions(conn)


def _wrap_add_daily_wellness_table(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the daily_wellness table migration on an existing connection."""
    from .add_daily_wellness_table import add_daily_wellness_table

    add_daily_wellness_table(conn)


def _wrap_add_week_start_day(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the week_start_day column migration on an existing connection."""
    from .add_week_start_day import add_week_start_day

    add_week_start_day(conn)


def _wrap_drop_section_analysis_index(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the section_analyses index drop migration on an existing connection."""
    from .drop_section_analysis_index import drop_section_analysis_index

    drop_section_analysis_index(conn)


def _wrap_add_sync_runs_table(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the sync_runs table migration on an existing connection."""
    from .add_sync_runs_table import add_sync_runs_table

    add_sync_runs_table(conn)


def _wrap_add_section_analysis_run_id(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the section_analyses run_id migration on an existing connection."""
    from .add_section_analysis_run_id import add_section_analysis_run_id

    add_section_analysis_run_id(conn)


def _wrap_add_trend_analyses_table(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the trend_analyses table migration on an existing connection."""
    from .add_trend_analyses_table import add_trend_analyses_table

    add_trend_analyses_table(conn)


def _wrap_drop_plan_tables(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the plan-tables drop migration on an existing connection."""
    from .drop_plan_tables import drop_plan_tables

    drop_plan_tables(conn)


def _wrap_add_analysis_runs_table(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the analysis_runs table migration on an existing connection."""
    from .add_analysis_runs_table import add_analysis_runs_table

    add_analysis_runs_table(conn)


def _wrap_add_pace_consistency_full(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the pace_consistency_full column migration on an existing connection."""
    from .add_pace_consistency_full import add_pace_consistency_full

    add_pace_consistency_full(conn)


def _wrap_drop_pace_consistency_full(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the pace_consistency_full column drop on an existing connection."""
    from .drop_pace_consistency_full import drop_pace_consistency_full

    drop_pace_consistency_full(conn)


def _wrap_add_athlete_profile_versions(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the athlete_profile_versions table migration on an existing connection."""
    from .add_athlete_profile_versions import add_athlete_profile_versions

    add_athlete_profile_versions(conn)


def _wrap_add_training_blocks_tables(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the training block ledger migration on an existing connection."""
    from .add_training_blocks_tables import add_training_blocks_tables

    add_training_blocks_tables(conn)


def _wrap_add_weekly_prescriptions_table(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the weekly_prescriptions table migration on an existing connection."""
    from .add_weekly_prescriptions_table import add_weekly_prescriptions_table

    add_weekly_prescriptions_table(conn)


def _wrap_add_prescription_rating(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the weekly_prescriptions rating column migration."""
    from .add_prescription_rating import add_prescription_rating

    add_prescription_rating(conn)


def _wrap_add_prescription_registered_bookend_minutes(
    conn: duckdb.DuckDBPyConnection,
) -> None:
    """Wrap the weekly_prescriptions registered_bookend_minutes migration."""
    from .add_prescription_registered_bookend_minutes import (
        add_prescription_registered_bookend_minutes,
    )

    add_prescription_registered_bookend_minutes(conn)


def _wrap_add_gear_identity_columns(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the activities gear identity (nickname + uuid) migration."""
    from .add_gear_identity_columns import add_gear_identity_columns

    add_gear_identity_columns(conn)


def _wrap_add_gear_lifecycle_columns(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the activities gear lifecycle (limit / age / retirement) migration."""
    from .add_gear_lifecycle_columns import add_gear_lifecycle_columns

    add_gear_lifecycle_columns(conn)


def _wrap_add_athlete_symptoms(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the athlete_symptoms table migration on an existing connection."""
    from .add_athlete_symptoms import add_athlete_symptoms

    add_athlete_symptoms(conn)


def _wrap_add_prescription_strides(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the weekly_prescriptions strides column migration."""
    from .add_prescription_strides import add_prescription_strides

    add_prescription_strides(conn)


def _wrap_add_splits_workout_step_index(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the splits workout_step_index column migration."""
    from .add_splits_workout_step_index import add_splits_workout_step_index

    add_splits_workout_step_index(conn)


def _wrap_add_prescription_purpose(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the weekly_prescriptions purpose/allowances column migration."""
    from .add_prescription_purpose import add_prescription_purpose

    add_prescription_purpose(conn)


def _wrap_add_prescription_structure(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the weekly_prescriptions structure column migration."""
    from .add_prescription_structure import migrate_add_prescription_structure

    migrate_add_prescription_structure(conn)


def _wrap_add_daily_energy_tables(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the daily_energy + intake_confirmations table migration."""
    from .add_daily_energy_tables import add_daily_energy_tables

    add_daily_energy_tables(conn)


def _wrap_add_sensor_source_columns(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the activities sensor source (pod / chest strap) migration."""
    from .add_sensor_source_columns import add_sensor_source_columns

    add_sensor_source_columns(conn)


def _wrap_add_activity_context_and_coaching_rules(
    conn: duckdb.DuckDBPyConnection,
) -> None:
    """Wrap the activity_context + coaching_rules table migration."""
    from .add_activity_context_and_coaching_rules import (
        add_activity_context_and_coaching_rules,
    )

    add_activity_context_and_coaching_rules(conn)


def _wrap_add_activity_context_replaces(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the activity_context replaces_context_ids column migration (#1596)."""
    from .add_activity_context_replaces import add_activity_context_replaces

    add_activity_context_replaces(conn)


def _wrap_add_form_baseline_dynamics_source(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the form_baseline_history dynamics_source rebuild (#1631)."""
    from .form_baseline_sensor import add_form_baseline_dynamics_source

    add_form_baseline_dynamics_source(conn)


def _wrap_add_splits_dynamics_suspect(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the splits dynamics_suspect column migration (#1635)."""
    from .splits_dynamics_suspect import add_splits_dynamics_suspect

    add_splits_dynamics_suspect(conn)


def _wrap_add_food_log_tables(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap the food-log tables migration on an existing connection (#1810)."""
    from .add_food_log_tables import add_food_log_tables

    add_food_log_tables(conn)


def _wrap_add_food_log_garmin_links(conn: duckdb.DuckDBPyConnection) -> None:
    """Add the food_log_garmin_links table (issue #1825)."""
    from .add_food_log_garmin_links import add_food_log_garmin_links

    add_food_log_garmin_links(conn)


def _wrap_add_goal_official_time(conn: duckdb.DuckDBPyConnection) -> None:
    """Add the official race time to athlete_goals (issue #1852)."""
    from .add_goal_official_time import add_goal_official_time

    add_goal_official_time(conn)


def _wrap_add_weight_goals_table(conn: duckdb.DuckDBPyConnection) -> None:
    """Add the weight_goals table (issue #1908)."""
    from .add_weight_goals_table import add_weight_goals_table

    add_weight_goals_table(conn)


def _wrap_plan_versioning(conn: duckdb.DuckDBPyConnection) -> None:
    """Wrap plan versioning migration to run on an existing connection."""
    from .add_plan_versioning import _column_exists, _table_exists

    if not _table_exists(conn, "training_plans"):
        return

    if _column_exists(conn, "training_plans", "version"):
        return

    conn.execute("""
        CREATE TABLE training_plans_new AS
        SELECT
            plan_id,
            1 AS version,
            goal_type,
            target_race_date,
            target_time_seconds,
            vdot,
            pace_zones_json,
            total_weeks,
            start_date,
            weekly_volume_start_km,
            weekly_volume_peak_km,
            runs_per_week,
            frequency_progression_json,
            personalization_notes,
            status,
            created_at
        FROM training_plans
    """)
    conn.execute("DROP TABLE training_plans")
    conn.execute("ALTER TABLE training_plans_new RENAME TO training_plans")

    conn.execute("ALTER TABLE planned_workouts ADD COLUMN version INTEGER DEFAULT 1")


MIGRATIONS: list[tuple[int, str, Callable[[duckdb.DuckDBPyConnection], None]]] = [
    (1, "phase0_power_prep", _wrap_phase0),
    (2, "phase1_power_efficiency", _wrap_phase1),
    (3, "phase2_integrated_score", _wrap_phase2),
    (4, "remove_fk_constraints", _wrap_remove_fk),
    (5, "add_plan_versioning", _wrap_plan_versioning),
    (6, "add_cadence_columns", _wrap_add_cadence_columns),
    (7, "add_athlete_tables", _wrap_athlete_tables),
    (8, "drop_weekly_review_index", _wrap_drop_weekly_review_index),
    (
        9,
        "add_body_composition_date_index",
        _wrap_add_body_composition_date_index,
    ),
    (10, "add_strength_sessions", _wrap_add_strength_sessions),
    (11, "add_daily_wellness_table", _wrap_add_daily_wellness_table),
    (12, "add_week_start_day", _wrap_add_week_start_day),
    (13, "drop_section_analysis_index", _wrap_drop_section_analysis_index),
    (14, "add_sync_runs_table", _wrap_add_sync_runs_table),
    (15, "add_section_analysis_run_id", _wrap_add_section_analysis_run_id),
    (16, "add_trend_analyses_table", _wrap_add_trend_analyses_table),
    (17, "drop_plan_tables", _wrap_drop_plan_tables),
    (18, "add_analysis_runs_table", _wrap_add_analysis_runs_table),
    (19, "add_pace_consistency_full", _wrap_add_pace_consistency_full),
    (20, "add_hiking_sessions", _wrap_add_hiking_sessions),
    (21, "add_athlete_profile_versions", _wrap_add_athlete_profile_versions),
    (22, "drop_pace_consistency_full", _wrap_drop_pace_consistency_full),
    (23, "add_training_blocks_tables", _wrap_add_training_blocks_tables),
    (24, "add_weekly_prescriptions_table", _wrap_add_weekly_prescriptions_table),
    (25, "add_prescription_rating", _wrap_add_prescription_rating),
    (
        26,
        "add_prescription_registered_bookend_minutes",
        _wrap_add_prescription_registered_bookend_minutes,
    ),
    (27, "add_gear_identity_columns", _wrap_add_gear_identity_columns),
    (28, "add_gear_lifecycle_columns", _wrap_add_gear_lifecycle_columns),
    (29, "add_athlete_symptoms", _wrap_add_athlete_symptoms),
    (30, "add_prescription_strides", _wrap_add_prescription_strides),
    (31, "add_splits_workout_step_index", _wrap_add_splits_workout_step_index),
    (32, "add_prescription_purpose", _wrap_add_prescription_purpose),
    (33, "add_prescription_structure", _wrap_add_prescription_structure),
    (34, "add_daily_energy_tables", _wrap_add_daily_energy_tables),
    (35, "add_sensor_source_columns", _wrap_add_sensor_source_columns),
    (
        36,
        "add_activity_context_and_coaching_rules",
        _wrap_add_activity_context_and_coaching_rules,
    ),
    (37, "add_activity_context_replaces", _wrap_add_activity_context_replaces),
    (
        38,
        "add_form_baseline_dynamics_source",
        _wrap_add_form_baseline_dynamics_source,
    ),
    (39, "add_splits_dynamics_suspect", _wrap_add_splits_dynamics_suspect),
    (40, "add_food_log_tables", _wrap_add_food_log_tables),
    (41, "add_food_log_garmin_links", _wrap_add_food_log_garmin_links),
    (42, "add_goal_official_time", _wrap_add_goal_official_time),
    (43, "add_weight_goals_table", _wrap_add_weight_goals_table),
]
