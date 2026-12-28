# DuckDB Schema Mapping Specification

**Version**: 2.21
**Last Updated**: 2026-12-28
**Database**: `garmin_performance.duckdb`
**Total Tables**: 36 domain tables (+ `schema_version` migration bookkeeping)

This document provides comprehensive schema documentation for all DuckDB tables in the Garmin performance analysis system. Every column name, type, and primary key below is verified against the live schema (`PRAGMA table_info`). Where prose describes derived/calculated logic, that logic lives in the inserters / form-baseline modules and is documented here because it is not otherwise discoverable from the column definitions.

> **Half-generated**: the per-table `| Column | Type |` tables (PK marked `(PK)`) between
> `<!-- BEGIN GENERATED: schema:<table> -->` / `<!-- END GENERATED: schema:<table> -->`
> markers are rendered from the live schema by
> `garmin_mcp.scripts.generate_schema_doc`. Do not edit them by hand. The surrounding
> prose (units, sources, calculation logic, change history) is hand-written and preserved
> verbatim. Regenerate with:
> ```bash
> uv run --directory packages/garmin-mcp-server \
>   python -m garmin_mcp.scripts.generate_schema_doc
> ```
> A drift test (`tests/scripts/test_generate_schema_doc.py`) fails CI if a schema change
> lands without regenerating.

> **Schema bookkeeping**: a 33rd table, `schema_version` (`version INTEGER PK`, `name`, `applied_at`), tracks applied migrations and is **not** a domain table. The migration runner (`database/migrations/registry.py`) applies numbered migrations after `_ensure_tables()` and records them there.

## Change History

### Version 2.21 (2026-12-28)
- **`weight_goals` table added** (migration `add_weight_goals_table`, version 43). The target weight the athlete set in Garmin, read once in the weight part of each sync (issue #1908).

### Version 2.20 (2026-12-22)
- **`food_log_garmin_links` table added** (migration `add_food_log_garmin_links`, version 41; also created in `_ensure_tables()`). Which food-log items were sent to the Garmin nutrition log, so edits and deletes can follow (issue #1825, Epic #1824).

### Version 2.19 (2026-12-22)
- **`food_log_items` and `my_foods` tables added** (migration `add_food_log_tables`, version 40; also created in `_ensure_tables()`). The athlete's own food log becomes the source of truth for intake (Epic #1809): one row per food with kcal and PFC, written from chat through `log_meal` / `update_food_item` / `delete_food_item`, with soft deletes and replacement rows instead of removal. `my_foods` holds registered foods for M3 (issue #1810).

### Version 2.18 (2026-11-28)
- **`splits.dynamics_suspect` added** (migration `add_splits_dynamics_suspect`, version 39; also in the `_ensure_tables()` DDL), `BOOLEAN DEFAULT FALSE`. A pod that collapses mid-run (GCT 30-50 ms short, VO 2-5 cm large at the same pace and cadence) leaves splits that are measurement artifacts. `form_baseline/dynamics_quality.flag_suspect_dynamics` flags them at ingest, right after the splits insert: a pod split is scored `S = max(-z_gct, 0) + max(z_vo, 0)` against the median / 1.4826*MAD of every prior same-sensor split in its 30 s/km pace bin (bins under 30 samples are skipped), and `S >= 5` sets the flag. Wrist dynamics are derived, not measured, and are never flagged. The rows are kept; `split_filter.form_split_sql` (formerly `running_split_sql`) drops them from model training, `form_evaluations`, `n_valid_splits` and the baselines. Backfill with `garmin_mcp.scripts.backfill_dynamics_suspect` (issue #1635).

### Version 2.17 (2026-11-15)
- **`activity_context.replaces_context_ids` added** (migration `add_activity_context_replaces`, version 37; also in the `_ensure_tables()` DDL). The reader used to keep only the newest row per `(activity_id, kind)`, so a second `other` row about one run hid the first. Now only the single-valued kinds (`commute`, `load`, `strides_carried`) keep their newest row; the other kinds return every row, and a save retires earlier rows of the same activity only by listing their `context_id`s in `replaces` (issue #1596).

### Version 2.16 (2026-11-07)
- **`activity_context` and `coaching_rules` tables added** (migration `add_activity_context_and_coaching_rules`, version 36; also created in `_ensure_tables()`). Facts the athlete states about a run (commute, carried load, carried-over strides, walk reasons, apparel, sensor mounting) and coaching rules that apply only to this athlete had no home except the public repository's rules and memory. Both are append-only athlete input kept in the local DB only, written by `save_activity_context` / `save_coaching_rule` and read by `get_activity_context` / `get_coaching_rules`; `deactivate_coaching_rule` retires a rule without deleting it (issue #1520, Epic #1519).

### Version 2.15 (2026-09-26)
- **`daily_energy` and `intake_confirmations` tables added** (migration `add_daily_energy_tables`, version 34; also created in `_ensure_tables()`). The daily user summary's intake (MyFitnessPal via Garmin) and expenditure fields had no home, and a single fetch cannot tell a partial or still-edited day from a real one. `daily_energy` stores them per date with `coverage_seconds`, first / latest fetch times and `post_close_revisions` (intake changes after the day had closed); each date is re-fetched until it is 7 days old. `intake_confirmations` holds the athlete's confirmation that a day's log is complete; it is athlete input and is lost if the DB is regenerated from raw files (issue #1433, Epic #1432).

### Version 2.14 (2026-09-26)
- **`weekly_prescriptions.structure` added** (migration `add_prescription_structure`, version 33). A prescription only described its body (one target, one HR band) while the watch workout, the bookend accounting and the judging each rebuilt the steps on their own, so a hand-built build-up or interval session could not be stored or judged as prescribed. `structure` holds the ordered step list (`warmup | run | recovery | rest | cooldown` steps, each with exactly one of `duration_minutes` / `duration_seconds` / `distance_m` and optional `hr_low` / `hr_high` in **bpm only**, plus repeat groups `{repeat_count, steps}` nested at most two deep), JSON in `VARCHAR`, validated by `analysis/workout_structure.validate_structure`. A row may carry `strides` or `structure`, never both; when `target_minutes` is omitted and every step is timed it is derived from the structure (the body only for threshold / tempo, the total otherwise), while `hr_low` / `hr_high` are never derived. `update_prescription_status(structure=...)` records the steps of a hand-built registration. Legacy rows stay NULL and are synthesized from their columns (issue #1401, Epic #1398).

### Version 2.13 (2026-09-22)
- **`splits.workout_step_index` added** (migration `add_splits_workout_step_index`, version 31; also created in `_ensure_tables()`), from the raw lap field `wktStepIndex`. [MCP] run steps record `intensityType = ACTIVE`, so a 20 s stride looked like the jog around it and an easy run with strides was classified as `interval`. Repeat iterations reuse the same step index, so short laps of a recurring step are now `role_phase = 'stride'` and the longer laps of the repeat are `recovery`; `performance_trends` keeps both out of the run phase. No backfill: past runs had no stride steps (issue #1296, Epic #1294).

### Version 2.12 (2026-09-22)
- **`weekly_prescriptions.strides` added** (migration `add_prescription_strides`, version 30). Strides used to be a `session_type` of their own: no jog body, no intensity class, matched against any run of the day, and never used. They are a neuromuscular stimulus inside an easy run, so they now ride on the easy row as a structured add-on (`{reps, run_seconds, recovery_seconds}`, JSON in `VARCHAR`), `strides` is no longer an accepted `session_type`, and `schedule_weekly_prescriptions` registers the row as an opening easy step, a repeat group of strides and a final 5 min easy step that together equal `target_minutes` (issue #1295, Epic #1294).

### Version 2.11 (2026-09-18)
- **`athlete_symptoms` table added** (migration `add_athlete_symptoms`, version 29; also created in `_ensure_tables()`). The athlete's pain / tightness reports had no home, so the profile's rule that pain governs long-run progression could not be checked against anything and a stall (the March-2021 collapse 43 → 20 → 9.6 → 5.7 km/week) stayed unclassifiable after the fact. Rows are append-only, one per (date, `body_region`), written by `save_symptom` and read by `get_symptoms`. A `severity` of 0 is kept deliberately: it records "asked and clear", which is what separates "no pain" from "not asked" (issue #1220, Epic #1217).

### Version 2.10 (2026-09-07)
- **`weekly_prescriptions.rating` added** (migration `add_prescription_rating`, version 25). The per-day plan used to live in two stores that drifted: the prescription rows and `weekly_reviews.review_data.verdict`. The rating now sits on the prescription row next to its `rationale`, `weekly_reviews` rejects a stored `verdict`, and the readers derive it from the week's canonical batch, so a mid-week revision cannot leave a stale plan behind (issue #1021).

### Version 2.9 (2026-09-05)
- **Plan storage tables added**: `training_blocks` + `training_block_versions` (migration `add_training_blocks_tables`, version 23) and `weekly_prescriptions` (migration `add_weekly_prescriptions_table`, version 24). The mesocycle plan (phase, date range, quality density, long-run ladder, cutback rule) and the weekly prescriptions it produces used to live only as prose in `athlete_profile.focus_notes` and in each weekly-review narrative, so "what was planned" could not be queried or compared against what happened. The ledger is 洗い替え + snapshot (like `athlete_profile`), prescriptions are append-only per `batch_id` (latest batch per week wins), and `reconcile_prescriptions` links prescriptions to activities deterministically (issue #977, Epic #976). DDL is owned exclusively by the migrations (not `_ensure_tables()`).

### Version 2.8 (2026-08-18)
- **`athlete_profile_versions` table added** (migration `add_athlete_profile_versions`, version 21). Append-only JSON snapshots of the whole athlete profile: `save_athlete_profile` overwrote the canonical state (profile UPSERT + goals/retrospectives DELETE→INSERT), so previous `focus_notes` content was lost on every save. The normalized tables still hold the latest canonical state (all readers unchanged) and each save now appends a version, readable via `list_athlete_profile_versions`. The migration seeds the profile that exists at migration time as version 1, so the pre-versioning state is preserved (issue #934).

### Version 2.7 (2026-08-16)
- **`hiking_sessions` table added** (migration `add_hiking_sessions`, version 20; also created in `_ensure_tables()`). Persists hiking (山行) summaries at session granularity, kept out of `activities` so a hike's distance/elevation never distorts run-centric aggregations (ACWR, load trend, form baselines). Populated by `ingest_hiking_sessions` and read by the weekly-review bundle or `query_db` (issue #921; the read tool was dropped in #1733).

### Version 2.6 (2026-07-03)
- **`sync_runs` table added** (migration `add_sync_runs_table`, version 14). Records one row per scheduled catch-up sync run (requested domains, `catch_up_ingest` result payload, and overall `success`/`partial`/`error` status), written by `garmin_mcp.scripts.scheduled_sync:run_sync`. Makes the previously manual catch-up/backfill flows callable unattended from cron/systemd with an auditable trail (issue #712, parent #701). DDL is owned exclusively by the migration (not `_ensure_tables()`).

### Version 2.5 (2026-06-24)
- **`daily_wellness` table added** (migration `add_daily_wellness_table`, version 11; also created in `_ensure_tables()`). Daily physiological / recovery metrics (resting HR, overnight HRV, sleep, training readiness, body battery, stress) keyed by date, collected cache-first by `ingest_wellness_range`. Backs the recovery analysis layer (Epic #497, issue #498).

### Version 2.4 (2026-06-21)
- **`strength_sessions` table added** (migration `add_strength_sessions`, version 10; also created in `_ensure_tables()`). Persists strength-training (補強) summaries at session granularity with a `category_counts` JSON map, kept out of `activities` to avoid polluting run aggregations. Populated by `ingest_strength_sessions` and read via `get_strength_sessions` (issue #450).

### Version 2.3 (2026-06-20)
- **`form_baselines` table dropped** (migration `phase0_power_prep`, schema version 1). Pace-corrected baselines now live solely in `form_baseline_history`, and `activities.body_mass_kg` was backfilled in the same migration.
- **All FOREIGN KEY constraints removed** (migration `remove_fk_constraints`, version 4, 2025-11-01). No table declares FK constraints; `_ensure_tables()` creates FK-free schemas. Referential integrity is maintained by the ingest pipeline, not the database.
- **Power-efficiency columns added** to `form_evaluations` (migration `phase1_power_efficiency`, version 2) and `integrated_score` / `training_mode` (migration `phase2_integrated_score`, version 3).
- **Cadence evaluation columns added** to `form_evaluations` (migration `add_cadence_columns`, version 6).
- **Plan tables dropped**: `training_plans` and `planned_workouts` removed (migration `drop_plan_tables`, version 17; Epic #781 removed the in-app plan-creation feature).
- **Athlete-centric tables added**: `athlete_profile`, `athlete_goals`, `season_retrospectives`, `weekly_reviews` (migration `add_athlete_tables`, version 7). These back the `/set-goal`, `/plan-training`, and `/weekly-review` features. DDL for these tables is owned exclusively by the migration (not `_ensure_tables()`) to keep a single source of truth (issue #342).
- **`weekly_reviews` UNIQUE index dropped** (migration `drop_weekly_review_index`, version 8) to allow multiple revisions per week.
- **`body_composition` date index added** as a UNIQUE index (migration `add_body_composition_date_index`, version 9; also created in `_ensure_tables()`).
- **`form_baseline_history` extended** with `model_type` and power-model coefficients (`power_a`, `power_b`, `power_rmse`) alongside the existing `coef_alpha/d/a/b`.
- **`form_baseline_history.dynamics_source` added** (migration `add_form_baseline_dynamics_source`, version 38, #1631) and put in the UNIQUE key via a CTAS backup/recreate; existing rows are kept as `'all'`.

### Version 2.2 (2025-10-28)
- Introduced the unified pace-corrected form evaluation system (`form_baseline_history`, `form_evaluations`, plus the now-dropped `form_baselines`) and MCP tools `get_form_evaluations()`, `get_form_baseline_trend()`.

### Version 2.1 (2025-10-24)
- Simplified `time_series_metrics` cadence to a single `cadence` column holding `directDoubleCadence` (both feet, ~180 spm), removing single-foot/total/fractional variants.

### Version 2.0 (2025-10-20)
- Removed device-unprovided NULL fields (`vo2_max.fitness_age`; `body_composition` metabolic fields) and added derived/evaluation fields across `splits`, `form_efficiency`, `hr_efficiency`, `performance_trends`.

---

## Table of Contents (32 domain tables by category)

| # | Table | Category | Primary Key | Row scale |
|---|-------|----------|-------------|-----------|
| 1 | [activities](#1-activities) | Metadata | `activity_id` | ~520 activities |
| 2 | [body_composition](#2-body_composition) | Metadata | `measurement_id` (UNIQUE on `date`) | daily measurements |
| 3 | [splits](#3-splits) | Performance | `(activity_id, split_index)` | ~9 splits/activity |
| 4 | [time_series_metrics](#4-time_series_metrics) | Performance | `(activity_id, seq_no)` | ~1,000–2,000 rows/activity |
| 5 | [performance_trends](#5-performance_trends) | Performance | `activity_id` | 1/activity |
| 6 | [form_efficiency](#6-form_efficiency) | Physiology | `activity_id` | 1/activity |
| 7 | [form_evaluations](#7-form_evaluations) | Physiology | `eval_id` | ~340/520 (fixable ceiling) |
| 8 | [form_baseline_history](#8-form_baseline_history) | Physiology | `history_id` | monthly × metrics |
| 9 | [hr_efficiency](#9-hr_efficiency) | Physiology | `activity_id` | 1/activity |
| 10 | [heart_rate_zones](#10-heart_rate_zones) | Physiology | `(activity_id, zone_number)` | 5 zones/activity |
| 11 | [vo2_max](#11-vo2_max) | Physiology | `activity_id` | ~78% of activities |
| 12 | [lactate_threshold](#12-lactate_threshold) | Physiology | `activity_id` | ~52% of activities |
| 15 | [section_analyses](#15-section_analyses) | Analysis | `analysis_id` (UNIQUE on `(activity_id, section_type)`) | 5/analyzed activity |
| 16 | [athlete_profile](#16-athlete_profile) | Athlete | `user_id` | 1/user |
| 17 | [athlete_goals](#17-athlete_goals) | Athlete | `goal_id` | per registered goal |
| 18 | [season_retrospectives](#18-season_retrospectives) | Athlete | `retro_id` | per season |
| 19 | [weekly_reviews](#19-weekly_reviews) | Athlete | `review_id` | per weekly review |
| 20 | [strength_sessions](#20-strength_sessions) | Training | `activity_id` | per strength session |
| 21 | [daily_wellness](#21-daily_wellness) | Physiology | `wellness_id` (UNIQUE on `date`) | daily |
| 22 | [sync_runs](#22-sync_runs) | Operations | `run_id` | per scheduled sync run |
| 23 | [trend_analyses](#23-trend_analyses) | Analysis | `analysis_id` | per week/month trend narration |
| 24 | [analysis_runs](#24-analysis_runs) | Operations | `run_id` | per analysis run |
| 25 | [hiking_sessions](#25-hiking_sessions) | Training | `activity_id` | per hiking session |
| 26 | [athlete_profile_versions](#26-athlete_profile_versions) | Athlete | `version_id` | per profile save |
| 27 | [training_blocks](#27-training_blocks) | Plan | `block_id` | ~10 blocks/season |
| 28 | [training_block_versions](#28-training_block_versions) | Plan | `version_id` | per ledger save |
| 29 | [weekly_prescriptions](#29-weekly_prescriptions) | Plan | `prescription_id` | ~5-7 rows/week × batches |
| 30 | [athlete_symptoms](#30-athlete_symptoms) | Athlete | `symptom_id` | per reported niggle/day |
| 31 | [daily_energy](#31-daily_energy) | Physiology | `date` | daily |
| 32 | [intake_confirmations](#32-intake_confirmations) | Athlete | `(user_id, date)` | per confirmed day |
| 33 | [activity_context](#33-activity_context) | Athlete | `context_id` | per stated activity fact |
| 34 | [coaching_rules](#34-coaching_rules) | Athlete | `rule_id` | per athlete-specific rule |
| 35 | [food_log_items](#35-food_log_items) | Athlete | `item_id` | per food eaten (+ edits) |
| 36 | [my_foods](#36-my_foods) | Athlete | `my_food_id` | per registered food |
| 37 | [food_log_garmin_links](#37-food_log_garmin_links) | Athlete | `item_id` | per food sent to Garmin |
| 38 | [weight_goals](#38-weight_goals) | Athlete | `first_seen` | per target weight set in Garmin |

---

## 1. activities

**Purpose**: Core activity metadata and summary metrics
**Primary Key**: `activity_id`
**Source**: `data/raw/activity/{activity_id}/activity.json` (+ `weather.json` for weather fields)

### Schema

<!-- BEGIN GENERATED: schema:activities -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| activity_date | DATE |
| activity_name | VARCHAR |
| start_time_local | TIMESTAMP |
| start_time_gmt | TIMESTAMP |
| location_name | VARCHAR |
| total_distance_km | DOUBLE |
| total_time_seconds | INTEGER |
| avg_speed_ms | DOUBLE |
| avg_pace_seconds_per_km | DOUBLE |
| avg_heart_rate | INTEGER |
| max_heart_rate | INTEGER |
| temp_celsius | DOUBLE |
| relative_humidity_percent | DOUBLE |
| wind_speed_kmh | DOUBLE |
| wind_direction | VARCHAR |
| gear_type | VARCHAR |
| gear_model | VARCHAR |
| gear_nickname | VARCHAR |
| gear_uuid | VARCHAR |
| gear_max_km | DOUBLE |
| gear_status | VARCHAR |
| gear_since_date | DATE |
| gear_retired_date | DATE |
| base_weight_kg | DOUBLE |
| dynamics_source | VARCHAR |
| hr_source | VARCHAR |
| body_mass_kg | DOUBLE |
<!-- END GENERATED: schema:activities -->

**Units & sources** (not derivable from column names): `total_distance_km` (km); `total_time_seconds` (s); `avg_speed_ms` (m/s); `avg_pace_seconds_per_km` (sec/km); `avg_heart_rate` / `max_heart_rate` (bpm). Weather fields come from `weather.json`: `temp_celsius` (°C), `relative_humidity_percent` (%), `wind_speed_kmh` (km/h), `wind_direction` (compass, e.g. N/NE/E). Gear fields come from `gear.json`: `gear_model` is the shoe/gear model name (`customMakeModel`), `gear_nickname` the athlete's own name for the pair (`displayName`) and `gear_uuid` its stable id. **Identify a shoe by `gear_uuid`, not by `gear_model`**: Garmin's newer gear form leaves `gear_model` as the base model name, so successive generations of one shoe share the string and the version lives in `gear_nickname` (see `collect_activity_gear`). `body_mass_kg` is the body mass at activity time, backfilled from `body_composition` (migration `phase0_power_prep`); `base_weight_kg` is the base/reference weight. Sensor fields come from `activity.json` → `metadataDTO.sensors` (#1459): `dynamics_source` is `pod` when a Running Dynamics Pod (`antplusDeviceType` `RUN`) was paired, else `wrist`; `hr_source` is `chest_strap` when a `HEART_RATE` sensor (ANT+ `antplusDeviceType` or BLE `bleDeviceType`) was paired, else `wrist`. A `null` / empty sensor list means wrist-only; both columns stay NULL only when `activity.json` is missing. Compare GCT / flight time / L-R balance only within `dynamics_source = 'pod'` runs. Existing rows are filled by `python -m garmin_mcp.scripts.backfill_sensor_source`.

> **Common name traps** (the live schema differs from older drafts): it is `activity_date` (not `date`); `temp_celsius` (not `external_temp_c`); `relative_humidity_percent` (not `humidity`); `wind_speed_kmh` (not `wind_speed_ms`); `gear_model` (not `gear_name`). There are **no** `created_at`/`updated_at`, and **no** cadence/power/training-effect columns on this table — cadence/power live on `splits`, `time_series_metrics`, and the phase columns of `performance_trends`.

---

## 2. body_composition

**Purpose**: Weight and body composition measurements
**Primary Key**: `measurement_id` — with a **UNIQUE index on `date`** (`idx_body_composition_date`), so one row per day, enabling idempotent date-keyed upsert (`INSERT OR REPLACE`) on cache backfill.
**Source**: `data/raw/weight/YYYY-MM-DD.json`

### Schema

<!-- BEGIN GENERATED: schema:body_composition -->
| Column | Type |
|--------|------|
| measurement_id (PK) | INTEGER |
| date | DATE |
| weight_kg | DOUBLE |
| body_fat_percentage | DOUBLE |
| muscle_mass_kg | DOUBLE |
| bone_mass_kg | DOUBLE |
| bmi | DOUBLE |
| hydration_percentage | DOUBLE |
| measurement_source | VARCHAR |
<!-- END GENERATED: schema:body_composition -->

**Units & notes**: `date` carries a UNIQUE index (one row per day); `weight_kg` / `muscle_mass_kg` / `bone_mass_kg` in kg; `body_fat_percentage` / `hydration_percentage` in %; `bmi` is the body mass index; `measurement_source` is the device/source.

> 5 metabolic fields (basal/active metabolic rate, metabolic age, visceral fat rating, physique rating) were removed in v2.0 — the device does not provide them.

---

## 3. splits

**Purpose**: 1km lap/split-level performance data with environmental calculations
**Primary Key**: `(activity_id, split_index)`
**Source**: `data/raw/activity/{activity_id}/splits.json` (lapDTOs)

### Schema

<!-- BEGIN GENERATED: schema:splits -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| split_index (PK) | INTEGER |
| distance | DOUBLE |
| duration_seconds | DOUBLE |
| start_time_gmt | VARCHAR |
| start_time_s | INTEGER |
| end_time_s | INTEGER |
| intensity_type | VARCHAR |
| role_phase | VARCHAR |
| pace_str | VARCHAR |
| pace_seconds_per_km | DOUBLE |
| heart_rate | INTEGER |
| hr_zone | VARCHAR |
| cadence | DOUBLE |
| cadence_rating | VARCHAR |
| power | DOUBLE |
| power_efficiency | VARCHAR |
| stride_length | DOUBLE |
| ground_contact_time | DOUBLE |
| vertical_oscillation | DOUBLE |
| vertical_ratio | DOUBLE |
| elevation_gain | DOUBLE |
| elevation_loss | DOUBLE |
| terrain_type | VARCHAR |
| environmental_conditions | VARCHAR |
| wind_impact | VARCHAR |
| temp_impact | VARCHAR |
| environmental_impact | VARCHAR |
| max_heart_rate | INTEGER |
| max_cadence | DOUBLE |
| max_power | DOUBLE |
| normalized_power | DOUBLE |
| average_speed | DOUBLE |
| grade_adjusted_speed | DOUBLE |
| workout_step_index | INTEGER |
| dynamics_suspect | BOOLEAN |
<!-- END GENERATED: schema:splits -->

**Sources** (raw lapDTO field → column): `activityId`→`activity_id`, `lapIndex`→`split_index`, `distance`→`distance` (m), `duration`→`duration_seconds` (s), `startTimeGMT`→`start_time_gmt`, `intensityType`→`intensity_type` (WARMUP/INTERVAL/RECOVERY/COOLDOWN/REST), `averageSpeed`→`pace_str`/`pace_seconds_per_km`/`average_speed`, `averageHR`→`heart_rate`, `averageRunCadence`→`cadence` (spm, both feet), `avgPower`→`power` (W), `strideLength`→`stride_length` (cm), `groundContactTime`→`ground_contact_time` (ms), `verticalOscillation`→`vertical_oscillation` (cm), `verticalRatio`→`vertical_ratio` (%), `elevationGain`/`elevationLoss`→`elevation_gain`/`elevation_loss` (m), `maxHR`→`max_heart_rate`, `maxRunCadence`→`max_cadence`, `maxPower`→`max_power`, `normPower`→`normalized_power`, `gradeAdjustedSpeed`→`grade_adjusted_speed` (m/s), `wktStepIndex`→`workout_step_index` (NULL for laps recorded without a structured workout). `start_time_s` / `end_time_s` are computed offsets.

**`role_phase`** is derived from `intensityType` (WARMUP→`warmup`, INTERVAL/ACTIVE→`run`, RECOVERY→`recovery`, COOLDOWN→`cooldown`), then rewritten for strides from `workout_step_index` (`splits_helpers/stride_roles.py`, issue #1296): a lap whose step index recurs in two or more separate lap groups (a repeat iteration) and whose `duration_seconds` ≤ 45 s is `stride`; the longer laps of the repeat steps in the same span are `recovery`. [MCP] run steps record `ACTIVE`, so the step index, not `intensityType`, is what separates strides from the easy jog. A short lap whose index appears once (a manual lap, the tail of an auto-lapped step) keeps its `intensityType` role. Queries that filter `role_phase = 'run'` (form baseline training, power efficiency) therefore see only the jog.

**Calculated columns** (see Calculation Logic below): `hr_zone`, `cadence_rating`, `power_efficiency`, `terrain_type`, `environmental_conditions`, `wind_impact`, `temp_impact`, `environmental_impact`.

### Calculation Logic (derived fields)

#### hr_zone
Maps `heart_rate` to a zone using `heart_rate_zones` boundaries:
- Zone 1: < zone2_low; Zone 2: zone2_low ≤ HR < zone3_low; Zone 3: zone3_low ≤ HR < zone4_low; Zone 4: zone4_low ≤ HR < zone5_low; Zone 5: ≥ zone5_low

#### cadence_rating (both-feet spm)
- Excellent: ≥190 · Good: 180–189 · Fair: 170–179 · Low: <170

#### power_efficiency (W/kg)
- Excellent: ≥4.0 · Good: 3.0–3.9 · Fair: 2.0–2.9 · Low: <2.0

#### environmental_conditions
Combines temperature, humidity, wind from `weather.json` (e.g. `"18.5°C, 65%, Wind: 3.2km/h NE"`).

#### wind_impact (by wind speed)
- None: light · Light · Moderate · Strong — thresholds scale with the unit recorded in `weather.json`.

#### temp_impact (training-type-aware)
- Recovery: 15–22°C = Good (wider tolerance)
- Base Run: 10–18°C = Ideal, 18–23°C = Acceptable
- Tempo/Threshold: 8–15°C = Ideal, 15–20°C = Good, 20–25°C = Slightly hot
- Interval/Sprint: 8–15°C = Ideal, 20–23°C = Slightly hot, >23°C = Dangerous

#### environmental_impact
Combines wind + temperature bands: Negligible (both ideal) → Low → Moderate → High (strong wind or hot/dangerous temp).

> **Temperature note**: split-level environmental fields derive from `weather.json` (external station), **not** device temperature in `time_series_metrics.air_temperature` (which runs +5–8°C from body heat).

### MCP Tools for Splits Data
- `get_splits_comprehensive(activity_id, statistics_only=True/False)` — per-lap pace, HR, form, power, cadence and elevation in one call; `statistics_only=True` returns per-metric aggregates.
- `get_splits_elevation()` adds the per-lap terrain class.

---

## 4. time_series_metrics

**Purpose**: Second-by-second detailed metrics
**Primary Key**: `(activity_id, seq_no)` — note the PK is on `seq_no`, **not** `timestamp_s`. A non-unique secondary index `idx_time_series_timestamp` exists on `(activity_id, timestamp_s)`, plus `idx_time_series_activity` on `(activity_id)`.
**Source**: `data/raw/activity/{activity_id}/metrics.json`

### Schema

<!-- BEGIN GENERATED: schema:time_series_metrics -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| seq_no (PK) | INTEGER |
| timestamp_s | INTEGER |
| sum_moving_duration | DOUBLE |
| sum_duration | DOUBLE |
| sum_elapsed_duration | DOUBLE |
| sum_distance | DOUBLE |
| sum_accumulated_power | DOUBLE |
| heart_rate | DOUBLE |
| speed | DOUBLE |
| grade_adjusted_speed | DOUBLE |
| cadence | DOUBLE |
| cadence_single_foot | DOUBLE |
| cadence_total | DOUBLE |
| power | DOUBLE |
| ground_contact_time | DOUBLE |
| vertical_oscillation | DOUBLE |
| vertical_ratio | DOUBLE |
| stride_length | DOUBLE |
| vertical_speed | DOUBLE |
| elevation | DOUBLE |
| air_temperature | DOUBLE |
| latitude | DOUBLE |
| longitude | DOUBLE |
| available_stamina | DOUBLE |
| potential_stamina | DOUBLE |
| body_battery | DOUBLE |
| performance_condition | DOUBLE |
<!-- END GENERATED: schema:time_series_metrics -->

**Units & notes**: `timestamp_s` is a seconds offset; `sum_*` columns are cumulative (`sum_distance` in m); `heart_rate` (bpm); `speed` / `grade_adjusted_speed` / `vertical_speed` (m/s); `cadence` is both-feet cadence from `directDoubleCadence` (~180 spm, raw from Garmin API); `power` (W); `ground_contact_time` (ms); `vertical_oscillation` / `stride_length` (cm); `vertical_ratio` (%); `elevation` (m); `air_temperature` is **device** temperature (°C, +5–8°C body heat); `latitude` / `longitude` are GPS coordinates.

> There is a single `cadence` column. The legacy `cadence_single_foot` / `cadence_total` / `fractional_cadence` columns are **not present** (removed v2.1).

---

## 5. performance_trends

**Purpose**: Performance patterns and 4-phase workout analysis (warmup / run / recovery / cooldown)
**Primary Key**: `activity_id`
**Source**: Calculated from `splits.json`

### Schema

<!-- BEGIN GENERATED: schema:performance_trends -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| pace_consistency | DOUBLE |
| hr_drift_percentage | DOUBLE |
| cadence_consistency | VARCHAR |
| fatigue_pattern | VARCHAR |
| warmup_splits | VARCHAR |
| warmup_avg_pace_seconds_per_km | DOUBLE |
| warmup_avg_pace_str | VARCHAR |
| warmup_avg_hr | DOUBLE |
| warmup_avg_cadence | DOUBLE |
| warmup_avg_power | DOUBLE |
| warmup_evaluation | VARCHAR |
| run_splits | VARCHAR |
| run_avg_pace_seconds_per_km | DOUBLE |
| run_avg_pace_str | VARCHAR |
| run_avg_hr | DOUBLE |
| run_avg_cadence | DOUBLE |
| run_avg_power | DOUBLE |
| run_evaluation | VARCHAR |
| recovery_splits | VARCHAR |
| recovery_avg_pace_seconds_per_km | DOUBLE |
| recovery_avg_pace_str | VARCHAR |
| recovery_avg_hr | DOUBLE |
| recovery_avg_cadence | DOUBLE |
| recovery_avg_power | DOUBLE |
| recovery_evaluation | VARCHAR |
| cooldown_splits | VARCHAR |
| cooldown_avg_pace_seconds_per_km | DOUBLE |
| cooldown_avg_pace_str | VARCHAR |
| cooldown_avg_hr | DOUBLE |
| cooldown_avg_cadence | DOUBLE |
| cooldown_avg_power | DOUBLE |
| cooldown_evaluation | VARCHAR |
<!-- END GENERATED: schema:performance_trends -->

**Units & notes**: `pace_consistency` is the coefficient of variation (stdev/mean) of pace over **representative** run laps only — laps whose distance is below 0.5x the median run-lap distance (GPS fragment laps) are excluded so a tiny trailing lap cannot inflate it (#852). The fragment-inclusive raw CV (`pace_consistency_full`) was removed in #972 — including fragment laps made the value meaningless and it was being graded as if it were the real consistency figure. `hr_drift_percentage` (%); `*_splits` columns are comma-separated split indices; `*_avg_pace_seconds_per_km` (sec/km); `*_avg_pace_str` (mm:ss); `*_avg_hr` / `*_avg_cadence` / `*_avg_power` are per-phase averages (power NULL when no power data). The four phase prefixes are `warmup` / `run` / `recovery` / `cooldown`, each with a `*_evaluation` quality string.

### Calculation Logic

#### Phase detection (from `splits.intensity_type`)
Warmup = `WARMUP` · Run = `INTERVAL` / active (main work) · Recovery = `RECOVERY` · Cooldown = `COOLDOWN`. Per-phase pace/HR/cadence/power are averages of the splits in that phase (power NULL if no power data). Stride laps (the same step-index rule as `splits.role_phase`, #1296) join no phase and their recoveries join the recovery phase, so `run_splits`, `pace_consistency` and `hr_drift_percentage` cover the jog only. The workout-structure check that picks the drift method counts stride laps as neither work nor rest, so an easy run with strides stays `steady` rather than `interval`.

#### Phase evaluations
- **warmup**: Excellent = gradual pace increase + steady HR rise; Good = ≥5 min; Needs Improvement = <3 min or missing.
- **run** (training-type-aware): Excellent = consistent pace (CV <5%), stable HR; Good = CV 5–10%; Needs Improvement = CV >10%.
- **recovery**: Excellent = HR drops ≥20 bpm and cadence drops ≥10 spm vs run; Good = HR drops 10–19 bpm; Needs Improvement = HR drop <10 bpm.
- **cooldown**: Excellent = gradual pace decrease + steady HR fall; Good = ≥5 min; Needs Improvement = <3 min or missing.

---

## 6. form_efficiency

**Purpose**: Running form efficiency summary (GCT/VO/VR), aggregated from splits
**Primary Key**: `activity_id`
**Source**: Aggregated from `splits.json` (lapDTOs)

### Schema

<!-- BEGIN GENERATED: schema:form_efficiency -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| gct_average | DOUBLE |
| gct_min | DOUBLE |
| gct_max | DOUBLE |
| gct_std | DOUBLE |
| gct_variability | DOUBLE |
| gct_rating | VARCHAR |
| gct_evaluation | VARCHAR |
| vo_average | DOUBLE |
| vo_min | DOUBLE |
| vo_max | DOUBLE |
| vo_std | DOUBLE |
| vo_trend | VARCHAR |
| vo_rating | VARCHAR |
| vo_evaluation | VARCHAR |
| vr_average | DOUBLE |
| vr_min | DOUBLE |
| vr_max | DOUBLE |
| vr_std | DOUBLE |
| vr_rating | VARCHAR |
| vr_evaluation | VARCHAR |
<!-- END GENERATED: schema:form_efficiency -->

**Units & notes**: per metric (`gct` in ms, `vo` in cm, `vr` in %) the table carries `*_average` / `*_min` / `*_max` / `*_std`, plus a `*_rating` (★) and `*_evaluation` text. `gct_variability` is `(std/avg)*100` (%); `vo_trend` is increasing/stable/decreasing.

### Calculation Logic
- **gct_evaluation** (by `gct_average`): Excellent <200ms · Good 200–250ms · Fair 250–300ms · Poor >300ms
- **vo_evaluation** (by `vo_average`): Excellent <7cm · Good 7–10cm · Fair 10–12cm · Poor >12cm
- **vr_evaluation** (by `vr_average`): Excellent <7% · Good 7–8% · Fair 8–10% · Poor >10%
- **vo_trend**: Increasing = VO worsens >5% start→end · Stable = ≤5% · Decreasing = improves >5%

> These fixed-threshold ratings are the simple aggregate view, and they have no pace term at all. The pace-corrected (speed-aware) expected/actual values live in `form_evaluations`; the verdict on a single run comes from `get_run_report(activity_id)` (see §7).

---

## 7. form_evaluations

**Purpose**: Pace-corrected per-activity form evaluation with star ratings and needs-improvement flags
**Primary Key**: `eval_id` (one row per `activity_id`)
**Source**: Generated by the form-baseline evaluator (`form_baseline/evaluator.py`) using coefficients from `form_baseline_history`.

### Schema

<!-- BEGIN GENERATED: schema:form_evaluations -->
| Column | Type |
|--------|------|
| eval_id (PK) | INTEGER |
| activity_id | BIGINT |
| gct_ms_expected | FLOAT |
| vo_cm_expected | FLOAT |
| vr_pct_expected | FLOAT |
| gct_ms_actual | FLOAT |
| vo_cm_actual | FLOAT |
| vr_pct_actual | FLOAT |
| gct_delta_pct | FLOAT |
| vo_delta_cm | FLOAT |
| vr_delta_pct | FLOAT |
| gct_penalty | FLOAT |
| gct_star_rating | VARCHAR |
| gct_score | FLOAT |
| gct_needs_improvement | BOOLEAN |
| gct_evaluation_text | VARCHAR |
| vo_penalty | FLOAT |
| vo_star_rating | VARCHAR |
| vo_score | FLOAT |
| vo_needs_improvement | BOOLEAN |
| vo_evaluation_text | VARCHAR |
| vr_penalty | FLOAT |
| vr_star_rating | VARCHAR |
| vr_score | FLOAT |
| vr_needs_improvement | BOOLEAN |
| vr_evaluation_text | VARCHAR |
| cadence_actual | FLOAT |
| cadence_minimum | INTEGER |
| cadence_achieved | BOOLEAN |
| cadence_expected | DOUBLE |
| cadence_delta_pct | DOUBLE |
| cadence_star_rating | VARCHAR |
| cadence_score | DOUBLE |
| cadence_needs_improvement | BOOLEAN |
| cadence_evaluation_text | VARCHAR |
| overall_score | FLOAT |
| overall_star_rating | VARCHAR |
| power_avg_w | FLOAT |
| power_wkg | FLOAT |
| speed_actual_mps | FLOAT |
| speed_expected_mps | FLOAT |
| power_efficiency_score | FLOAT |
| power_efficiency_rating | VARCHAR |
| power_efficiency_needs_improvement | BOOLEAN |
| integrated_score | FLOAT |
| training_mode | VARCHAR |
| evaluated_at | TIMESTAMP |
<!-- END GENERATED: schema:form_evaluations -->

**Units & notes**: `eval_id` is the surrogate PK; one row per `activity_id`. Per form metric (`gct`/`vo`/`vr`) the table carries `*_expected` and `*_actual` values (gct ms, vo cm, vr %), a deviation (`gct_delta_pct` / `vo_delta_cm` / `vr_delta_pct`), a `*_penalty`, `*_star_rating`, `*_score` (0–5.0), `*_needs_improvement` flag, and `*_evaluation_text` (Japanese). Cadence columns: `cadence_actual` / `cadence_minimum` / `cadence_achieved`, plus the migration-v6 set `cadence_expected` / `cadence_delta_pct` / `cadence_star_rating` / `cadence_score` / `cadence_needs_improvement` / `cadence_evaluation_text`. Power columns: `power_avg_w` (W), `power_wkg` (W/kg), `speed_actual_mps` / `speed_expected_mps` (m/s), `power_efficiency_score` / `power_efficiency_rating` / `power_efficiency_needs_improvement`. `overall_score` / `overall_star_rating` summarize form; `integrated_score` / `training_mode` are migration v3; `evaluated_at` is the evaluation timestamp.

### Evaluation Logic
- **Score**: start at perfect (100), apply penalty by deviation from the pace-expected value, then map to 0–5.0.
- **needs_improvement**: true when deviation > ~5% from expected.
- **overall_score**: combines GCT/VO/VR (GCT weighted highest); `integrated_score` further folds in power efficiency.

> **The stars are legacy display values.** `*_star_rating` / `overall_star_rating` / `*_needs_improvement` map the deviation from the pace-expected value onto fixed bands, so they cannot say whether one run was good: the same ±5% means something different for a runner whose own spread is 2% and one whose spread is 8%. **A single run is judged by `get_run_report(activity_id)`** — plan vs actual, and today against the athlete's own normal range (trailing 60 days, robust band, `within` / `edge` / `outside` / `insufficient`; see [Run report and the run note](../architecture.md)). Read the `*_expected` / `*_actual` / deviation columns here as the inputs to that read, not the stars as a verdict.

> **Population ceiling**: ~340/520 runs. The remainder lack recorded GCT/VO/VR or have no preceding baseline period and are permanently un-fixable; repeated backfill does not raise coverage.

---

## 8. form_baseline_history

**Purpose**: Rolling-window pace-corrected baseline coefficients for trend analysis (replaces the dropped `form_baselines`)
**Primary Key**: `history_id`
**Source**: Monthly baseline training (rolling window) over splits data.

### Schema

<!-- BEGIN GENERATED: schema:form_baseline_history -->
| Column | Type |
|--------|------|
| history_id (PK) | INTEGER |
| user_id | VARCHAR |
| condition_group | VARCHAR |
| dynamics_source | VARCHAR |
| metric | VARCHAR |
| model_type | VARCHAR |
| coef_alpha | FLOAT |
| coef_d | FLOAT |
| coef_a | FLOAT |
| coef_b | FLOAT |
| power_a | FLOAT |
| power_b | FLOAT |
| power_rmse | FLOAT |
| period_start | DATE |
| period_end | DATE |
| trained_at | TIMESTAMP |
| n_samples | INTEGER |
| rmse | FLOAT |
| speed_range_min | FLOAT |
| speed_range_max | FLOAT |
<!-- END GENERATED: schema:form_baseline_history -->

**Units & notes**: `user_id` defaults to `'default'`, `condition_group` to `'flat_road'`; `dynamics_source` (`NOT NULL`, default `'all'`, migration v38 / #1631) names the `activities.dynamics_source` sensor (`pod` / `wrist` / ...) whose splits the model was fitted on, and is part of the UNIQUE key `(user_id, condition_group, dynamics_source, metric, period_start, period_end)`. Sensors read GCT / VO / VR on different scales, so a model is trained and applied per sensor: a run is graded only by its own sensor's model (a known sensor with no model gets no form evaluation), and a sensor with fewer than `min_samples` splits in the 2-month window widens it one month at a time up to 6 (`period_start` records the real window) rather than mixing sensors. `'all'` rows are the legacy mixed-sensor models, used only for runs with no recorded sensor; `metric` is `gct` / `vo` / `vr`; `model_type` distinguishes power vs linear. GCT power-model coefficients `coef_alpha` (α, `log(v)` intercept) and `coef_d` (exponent, d < 0); VO/VR linear-model `coef_a` (intercept) and `coef_b` (slope). `period_start`/`period_end` bound the (inclusive) training window; `n_samples` is the sample count; `rmse` the error; `speed_range_min`/`speed_range_max` (m/s) — the band the model can be **trusted** over: the 5-95 percentile of the training speeds, not their raw min/max (#1096). Predictions outside it inflate the metric's sigma so the star rating stays conservative, and the evaluation carries `extrapolated: true` (#1088). Percentiles rather than extremes because a baseline covering an activity may be trained on that activity's own splits, so one fast workout would otherwise stretch the range past everything else and silence the guard. Below 20 samples, or when the percentile band collapses, the raw min/max is stored instead. `power_a`/`power_b` are the speed-from-power coefficients and `power_rmse` its error.

`model_type` values: `power_gct` (GCT, fitted in the prediction direction), `power` (legacy GCT rows written before #1088, systematically too demanding at fast paces — retrain to replace), `linear` (VO/VR/cadence), `linear_flat` (slope-suppressed linear, see #873).

### Model Types
- **GCT**: power law stored as `log(v) = α + d·log(GCT)` (so `GCT = exp((log(v) - α) / d)`), constrained `d < 0` so faster pace → shorter GCT. **Fitted in the prediction direction** — Huber on `log(GCT) = a_g + k·log(v)` + IQR outlier removal — then converted (`d = 1/k`, `α = -a_g/k`). Fitting `log(v)` on `log(GCT)` and inverting it is attenuated (the inverted slope is `slope_yx / r²`), which made expected GCT far too short at fast paces (#1088). `rmse` is stored in log-speed space, so `rmse / |d|` is the residual sigma in log-GCT space.
- **VO / VR**: linear regression `y = a + b·v` (Huber + IQR outlier removal).
- **Power**: speed-from-power relationship (`power_a`, `power_b`) used for power-efficiency scoring in `form_evaluations`.

### Trend Usage
`PhysiologyReader.get_form_baseline_trend(activity_id, activity_date)` (reader only; the MCP tool was dropped in #1733):
1. Resolves the activity's `dynamics_source` (NULL → `'all'`) and retrieves that sensor's baseline whose `[period_start, period_end]` contains `activity_date`.
2. Retrieves the same sensor's ~1-month-earlier baseline.
3. Computes Δd (GCT) / Δb (VO/VR); negative deltas = improvement (shorter GCT / less bounce at the same pace).

> Baselines are **not** generated automatically — monthly backfill is required, and "No baseline found" usually means no trained window covers the year/period of the activity.

---

## 9. hr_efficiency

**Purpose**: Heart-rate efficiency and training-quality analysis
**Primary Key**: `activity_id`
**Source**: HR-zone data + activity metadata

### Schema

<!-- BEGIN GENERATED: schema:hr_efficiency -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| primary_zone | VARCHAR |
| zone_distribution_rating | VARCHAR |
| hr_stability | VARCHAR |
| aerobic_efficiency | VARCHAR |
| training_quality | VARCHAR |
| zone2_focus | BOOLEAN |
| zone4_threshold_work | BOOLEAN |
| training_type | VARCHAR |
| zone1_percentage | DOUBLE |
| zone2_percentage | DOUBLE |
| zone3_percentage | DOUBLE |
| zone4_percentage | DOUBLE |
| zone5_percentage | DOUBLE |
<!-- END GENERATED: schema:hr_efficiency -->

**Units & notes**: `primary_zone` is the zone with most time; `zone_distribution_rating` / `hr_stability` / `aerobic_efficiency` / `training_quality` are rating strings; `zone2_focus` / `zone4_threshold_work` are boolean indicators; `training_type` is aerobic_base/tempo/threshold/…; `zone1_percentage`…`zone5_percentage` are per-zone time (%).

### Calculation Logic
- **primary_zone**: zone with max time.
- **zone_distribution_rating** (training-type-aware): Recovery Z1+Z2 ≥80%; Base Z2 ≥60%; Tempo Z3+Z4 ≥50%; Threshold Z4 ≥40%; Interval Z4+Z5 ≥60% = Excellent. An easy/unknown-labelled run that is actually Zone3-dominant (primary=Zone 3, Z3 ≥50%, Z4+Z5 <15%) is re-categorised as **moderate** and scored on the aerobic Z2+Z3 band (Excellent ≥80%), so a controlled Zone3 effort is credited instead of failing the Zone1-2 test.
- **aerobic_efficiency** (by Z1+Z2 %): Excellent ≥80% · Good 60–79% · Fair 40–59% · Poor <40%.
- **training_quality**: combines distribution rating + primary zone + training type.
- **zone2_focus**: true if Z2 ≥50%. **zone4_threshold_work**: true if Z4+Z5 ≥20%.

> Zone percentages use Garmin-native HR zones from `heart_rate_zones` — never a computed formula (e.g. 220−age).

---

## 10. heart_rate_zones

**Purpose**: HR zone boundaries and time distribution
**Primary Key**: `(activity_id, zone_number)` (composite)
**Source**: HR-zone JSON

### Schema

<!-- BEGIN GENERATED: schema:heart_rate_zones -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| zone_number (PK) | INTEGER |
| zone_low_boundary | INTEGER |
| zone_high_boundary | INTEGER |
| time_in_zone_seconds | DOUBLE |
| zone_percentage | DOUBLE |
<!-- END GENERATED: schema:heart_rate_zones -->

**Units & notes**: `zone_number` 1–5; `zone_low_boundary` / `zone_high_boundary` (bpm); `time_in_zone_seconds` (s); `zone_percentage` (%).

---

## 11. vo2_max

**Purpose**: VO2 max estimates
**Primary Key**: `activity_id`
**Source**: VO2-max JSON

### Schema

<!-- BEGIN GENERATED: schema:vo2_max -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| precise_value | DOUBLE |
| value | DOUBLE |
| date | DATE |
| category | INTEGER |
<!-- END GENERATED: schema:vo2_max -->

**Units & notes**: `precise_value` / `value` are precise vs rounded VO2 max (ml/kg/min); `category` is the fitness category (0–6).

> `fitness_age` removed in v2.0. Population ~78% — Garmin provides VO2 max only for certain activity types.

---

## 12. lactate_threshold

**Purpose**: Lactate-threshold and FTP estimates
**Primary Key**: `activity_id`
**Source**: Lactate-threshold JSON

### Schema

<!-- BEGIN GENERATED: schema:lactate_threshold -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| heart_rate | INTEGER |
| speed_mps | DOUBLE |
| date_hr | TIMESTAMP |
| functional_threshold_power | INTEGER |
| power_to_weight | DOUBLE |
| weight | DOUBLE |
| date_power | TIMESTAMP |
<!-- END GENERATED: schema:lactate_threshold -->

**Units & notes**: `heart_rate` is the lactate-threshold HR (bpm); `speed_mps` (m/s); `date_hr` is the HR-threshold timestamp; `functional_threshold_power` is FTP (W); `power_to_weight` is FTP/weight (W/kg); `weight` (kg) at measurement; `date_power` is the FTP timestamp.

> Population ~52% — requires sufficient training history for Garmin to estimate.

---

## 15. section_analyses

**Purpose**: Agent-generated analysis results (the `run_note` coach review per analyzed activity)
**Primary Key**: `analysis_id` — with a **UNIQUE index on `(activity_id, section_type)`** (`idx_activity_section`), so re-analysis replaces rather than duplicates a section.
**Source**: `run-note-analyst`, registered through the gated `insert_gated_section_analysis` (MCP `insert_section_analysis_dict`, or the `garmin_mcp.scripts.merge_section_analyses` CLI).

### Schema

<!-- BEGIN GENERATED: schema:section_analyses -->
| Column | Type |
|--------|------|
| analysis_id (PK) | INTEGER |
| activity_id | BIGINT |
| activity_date | DATE |
| section_type | VARCHAR |
| analysis_data | VARCHAR |
| created_at | TIMESTAMP |
| agent_name | VARCHAR |
| agent_version | VARCHAR |
| run_id | BIGINT |
<!-- END GENERATED: schema:section_analyses -->

**Units & notes**: `analysis_id` is the surrogate PK with a UNIQUE index on `(activity_id, section_type)`; `section_type` is `run_note` for every new row; `analysis_data` is the JSON payload (Japanese narrative + English keys); `agent_name` / `agent_version` identify the producing agent.

### Section Types
1. **run_note** — the coach review (story / good points / growth points / next challenge / timeline / notes / question), written on top of `get_run_report`.

Rows of the five section types written before the run note — `split`, `phase`, `summary`, `efficiency`, `environment` — are kept as **historical rows** and still render in the web app's 以前の分析（旧形式）disclosure. Nothing writes them any more.

---

## 16. athlete_profile

**Purpose**: Athlete's current training focus (read by `/plan-training` and `/weekly-review`; written by `/set-goal`)
**Primary Key**: `user_id`
**Source**: `save_athlete_profile` / `/set-goal`, and `append_focus_notes` (writes `focus_notes` only). Owned by migration `add_athlete_tables` (version 7); `week_start_day` added by migration `add_week_start_day` (version 12).
**Write semantics**: `save_athlete_profile` is a partial update — a key omitted from the payload keeps its stored value, a present key (even `null` / `[]`) replaces it; `athlete_goals` / `season_retrospectives` are DELETE→INSERTed per `user_id` only when their key is present. `append_focus_notes` appends to the end of `focus_notes` or of one line-start `【heading】` section without resending the whole text (issue #1468).

### Schema

<!-- BEGIN GENERATED: schema:athlete_profile -->
| Column | Type |
|--------|------|
| user_id (PK) | VARCHAR |
| current_focus | VARCHAR |
| focus_notes | VARCHAR |
| week_start_day | INTEGER |
| updated_at | TIMESTAMP |
<!-- END GENERATED: schema:athlete_profile -->

**Units & notes**: `current_focus` is the current training focus; `focus_notes` is rendered as `【見出し】` sections in the Web app. `week_start_day` is the athlete's preferred week start day (0=Monday … 6=Sunday, following `datetime.date.weekday()`), defaulting to 0; it is the single source of truth for week boundaries via `utils/week.py`.

---

## 17. athlete_goals

**Purpose**: Registered race goals (target races, priorities, target times)
**Primary Key**: `goal_id`
**Source**: `/set-goal`. Owned by migration `add_athlete_tables`.

### Schema

<!-- BEGIN GENERATED: schema:athlete_goals -->
| Column | Type |
|--------|------|
| goal_id (PK) | INTEGER |
| user_id | VARCHAR |
| race_name | VARCHAR |
| race_date | DATE |
| priority | VARCHAR |
| goal_type | VARCHAR |
| distance_km | DOUBLE |
| target_time_seconds | INTEGER |
| status | VARCHAR |
| notes | VARCHAR |
| created_at | TIMESTAMP |
| updated_at | TIMESTAMP |
| official_net_seconds | INTEGER |
| official_gross_seconds | INTEGER |
| official_announced_seconds | INTEGER |
| official_status | VARCHAR |
<!-- END GENERATED: schema:athlete_goals -->

**Units & notes**: `priority` is A/B/C; `distance_km` (km); `target_time_seconds` (s); `notes` is free-form. The `official_*` columns are the organiser's result (migration `add_goal_official_time`, version 42, issue #1852): `official_net_seconds` / `official_gross_seconds` (s), `official_announced_seconds` (s) for the one time a small meet publishes without saying which it is, and `official_status` (`provisional` / `final`). The watch's time stays in `activities.total_time_seconds`. A save that omits an `official_*` key keeps the stored value of the race on the same date; `null` clears it.

---

## 18. season_retrospectives

**Purpose**: Last-season retrospective narrative used as context by `/plan-training` and `/weekly-review`
**Primary Key**: `retro_id`
**Source**: `/set-goal`. Owned by migration `add_athlete_tables`.

### Schema

<!-- BEGIN GENERATED: schema:season_retrospectives -->
| Column | Type |
|--------|------|
| retro_id (PK) | INTEGER |
| user_id | VARCHAR |
| season_label | VARCHAR |
| period_start | DATE |
| period_end | DATE |
| narrative | VARCHAR |
| key_learnings | VARCHAR |
| created_at | TIMESTAMP |
<!-- END GENERATED: schema:season_retrospectives -->

**Units & notes**: `season_label` names the season; `period_start` / `period_end` bound it; `narrative` and `key_learnings` are free-form prose.

---

## 19. weekly_reviews

**Purpose**: Coach-perspective weekly training reviews (backs `/weekly-review`)
**Primary Key**: `review_id` — the former UNIQUE index was **dropped** (migration `drop_weekly_review_index`, version 8) to allow multiple revisions of the same week.
**Source**: `save_weekly_review` / `/weekly-review`. Owned by migration `add_athlete_tables`.

### Schema

<!-- BEGIN GENERATED: schema:weekly_reviews -->
| Column | Type |
|--------|------|
| review_id (PK) | INTEGER |
| user_id | VARCHAR |
| week_start_date | DATE |
| week_end_date | DATE |
| review_date | DATE |
| review_data | VARCHAR |
| created_at | TIMESTAMP |
| agent_name | VARCHAR |
| agent_version | VARCHAR |
<!-- END GENERATED: schema:weekly_reviews -->

**Units & notes**: `week_start_date` / `week_end_date` bound the reviewed week; `review_date` is when it was written; `review_data` is the JSON payload; `agent_name` / `agent_version` identify the producing agent. The former UNIQUE index was dropped (migration `drop_weekly_review_index`) to allow multiple revisions per week.

`review_data` keys (free-form JSON, no migration needed to extend): `this_week` (W-1 actuals summary), `prev_week_adherence` (W-1 prescription counts, copied from the prefetch bundle), `block_alignment` (how W sits in its training block), `periodization` (`expected_phase` / `block_phase` / `ladder_step_km` / `weeks_to_block_end` / `gap` — the gap is measured against the **stored training block**, not the Garmin adaptive plan), `recovery`, `goal_alignment`, `recommendations`, `overall`, `revision_note` (why a mid-week revision was issued), plus the Garmin-side `garmin_conflicts` (`{date, garmin_title, reason}` — only calendar items that contradict the block) and `garmin_next_week`, which is kept for the Web detail page but filled from the conflict list only. `save_weekly_review` returns the new `review_id`, which `/weekly-review` passes to `save_weekly_prescriptions` so the week's structured rows (`weekly_prescriptions.review_id`) point back at this exact review version.

`verdict` (one row per prescribed session) is **not stored**: saving a non-empty `review_data.verdict` is rejected, and the readers derive it from `weekly_prescriptions` — the batch linked to this `review_id`, else the week's canonical (MAX `batch_id`) batch, else the stored payload for reviews written before the split (issue #1021). The derived rows carry `{date, session, rating, comment, session_type, target_km, target_minutes, hr_low, hr_high, status, prescription_id}` alongside `verdict_source` (`prescriptions` / `stored`) and `prescription_batch_id`.

---

## 20. strength_sessions

**Purpose**: Strength-training (補強) summaries at session granularity. Kept separate from `activities` so strength work (no distance/pace) never pollutes run-centric aggregations (issue #450, parent #449).
**Primary Key**: `activity_id`
**Source**: Garmin Connect activity list filtered to `activityType.typeKey == 'strength_training'` plus the activity's `exerciseSets`. Populated by `ingest/strength_ingest.py` (`ingest_strength_sessions`); created by both migration `add_strength_sessions` (version 10) and `_ensure_tables()`.

### Schema

<!-- BEGIN GENERATED: schema:strength_sessions -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| activity_date | DATE |
| start_time_local | TIMESTAMP |
| activity_name | VARCHAR |
| active_duration_seconds | INTEGER |
| elapsed_duration_seconds | INTEGER |
| avg_heart_rate | INTEGER |
| max_heart_rate | INTEGER |
| calories | INTEGER |
| active_sets | INTEGER |
| total_sets | INTEGER |
| category_counts | JSON |
| ingested_at | TIMESTAMP |
<!-- END GENERATED: schema:strength_sessions -->

**Units & notes**: `active_duration_seconds` = Garmin `movingDuration`, `elapsed_duration_seconds` = `duration`. `category_counts` is a JSON map of ACTIVE exercise-set categories to counts (e.g. `{"CRUNCH": 4, "PLANK": 7}`); the reader returns it as a dict. Read via `get_strength_sessions(start_date, end_date)` (no Garmin access).

---

## 21. daily_wellness

**Purpose**: Daily physiological / recovery metrics (resting HR, overnight HRV, sleep, training readiness, body battery, stress) keyed by date. Independent of activities; enables objective fitness-return and recovery-gating analysis (Epic #497, issue #498).
**Primary Key**: `wellness_id` (one row per `date`, enforced by unique index `idx_daily_wellness_date`)
**Source**: Garmin Connect daily endpoints (`get_stats` / `get_hrv_data` / `get_sleep_data` / `get_training_readiness`) collected cache-first by `ingest/wellness_ingest.py` (`ingest_wellness_range`); created by both migration `add_daily_wellness_table` (version 11) and `_ensure_tables()`.

### Schema

<!-- BEGIN GENERATED: schema:daily_wellness -->
| Column | Type |
|--------|------|
| wellness_id (PK) | INTEGER |
| date | DATE |
| resting_hr | INTEGER |
| hrv_overnight_ms | DOUBLE |
| hrv_status | VARCHAR |
| hrv_baseline_low | DOUBLE |
| hrv_baseline_high | DOUBLE |
| sleep_seconds | INTEGER |
| sleep_score | INTEGER |
| training_readiness | INTEGER |
| body_battery_high | INTEGER |
| body_battery_low | INTEGER |
| stress_avg | INTEGER |
| source | VARCHAR |
<!-- END GENERATED: schema:daily_wellness -->

**Units & notes**: `hrv_overnight_ms` = overnight rMSSD average (ms); `hrv_status` = Garmin status (BALANCED/UNBALANCED/LOW/POOR) with `hrv_baseline_low`/`hrv_baseline_high` the personal baseline band. `training_readiness` is 0-100; `body_battery_high`/`body_battery_low` bound the day; `stress_avg` is the daily average. Device-off days yield nulls. Read via the recovery tools (Epic #497).

---

## 22. sync_runs

**Purpose**: Execution log for the scheduled auto-sync entrypoint. One row per catch-up sync run capturing the requested domains, the full `catch_up_ingest` result payload (JSON), and an overall status, so unattended cron/systemd runs leave an auditable trail (issue #712, parent #701).
**Primary Key**: `run_id` (surrogate, drawn from `seq_sync_runs_id`)
**Source**: Written by `garmin_mcp.scripts.scheduled_sync:run_sync`; created by migration `add_sync_runs_table` (version 14). DDL is owned exclusively by the migration (not `_ensure_tables()`).

### Schema

<!-- BEGIN GENERATED: schema:sync_runs -->
| Column | Type |
|--------|------|
| run_id (PK) | INTEGER |
| started_at | TIMESTAMP |
| finished_at | TIMESTAMP |
| domains | VARCHAR |
| results | VARCHAR |
| status | VARCHAR |
<!-- END GENERATED: schema:sync_runs -->

**Units & notes**: `domains` is a CSV of the requested domains (e.g. `running,weight,strength,wellness`). `results` is `json.dumps(catch_up_ingest(...))` including each domain's payload or `{"error": ...}` and the resolved per-domain `window`. `status` is `success` (all domains OK), `partial` (≥1 domain returned an error), or `error` (the run itself raised).

---

## 23. trend_analyses

**Purpose**: Weekly / monthly longitudinal trend narratives for the continuous-coaching loop (issue #789, parent #701, spike #714). Append-only: each save appends a new version, and the reader returns the latest version (highest `created_at`) per `(user_id, granularity, period_start)` as canonical. One run = one row, so no `run_id` column is needed (unlike `section_analyses`).
**Primary Key**: `analysis_id` (surrogate, drawn from `seq_trend_analyses_id`)
**Source**: Written by `garmin_mcp.database.inserters.trend_analyses:insert_trend_analysis`; read by `garmin_mcp.database.readers.trends_narration:TrendNarrationReader`; created by migration `add_trend_analyses_table` (version 16). DDL is owned exclusively by the migration (not `_ensure_tables()`).

### Schema

<!-- BEGIN GENERATED: schema:trend_analyses -->
| Column | Type |
|--------|------|
| analysis_id (PK) | INTEGER |
| user_id | VARCHAR |
| granularity | VARCHAR |
| period_start | DATE |
| period_end | DATE |
| analysis_data | VARCHAR |
| created_at | TIMESTAMP |
| agent_name | VARCHAR |
| agent_version | VARCHAR |
<!-- END GENERATED: schema:trend_analyses -->

**Units & notes**: `granularity` is `week` or `month`. `period_start` / `period_end` bound the aggregation window (inclusive). `analysis_data` is `json.dumps(...)` of the free-form trend narration payload. `agent_version` defaults to `1.0`.

---

## 24. analysis_runs

**Purpose**: Bookkeeping / audit log of allocated analysis `run_id`s (issue #819). Its real role is durability: a lone `nextval('seq_analysis_run_id')` on a short-lived write connection does **not** persist the sequence advance on DuckDB, so `next_run_id()` used to re-allocate the same id (113) on every run. Pairing the `nextval` with an INSERT into this table on the *same* connection makes the advance durable; the row it writes doubles as an auditable run log.
**Primary Key**: `run_id` (allocated from `seq_analysis_run_id`)
**Source**: Written by `GarminDBWriter.next_run_id()`; created by both migration `add_analysis_runs_table` (version 18) and `_ensure_tables()`. The migration also splits the historically conflated run 113 and re-advances `seq_analysis_run_id` above the highest existing `run_id`.

### Schema

<!-- BEGIN GENERATED: schema:analysis_runs -->
| Column | Type |
|--------|------|
| run_id (PK) | BIGINT |
| started_at | TIMESTAMP |
<!-- END GENERATED: schema:analysis_runs -->

**Units & notes**: `started_at` is `CURRENT_TIMESTAMP` at allocation time. One row per `next_run_id()` call. The re-analysis fallback path in `insert_section_analysis` (`run_id is None`) allocates on its own insert connection (already durable) and intentionally does not log here.

---

## 25. hiking_sessions

**Purpose**: Hiking (山行) summaries at session granularity. Kept separate from `activities` so a hike — long, slow, with a large elevation profile — never distorts the run-centric aggregations (ACWR, load trend, form baselines) that read `activities` (issue #921). Mirrors the `strength_sessions` design.
**Primary Key**: `activity_id`
**Source**: Garmin Connect activity list filtered to `activityType.typeKey == 'hiking'`. Populated by `ingest/hiking_ingest.py` (`ingest_hiking_sessions`); created by both migration `add_hiking_sessions` (version 20) and `_ensure_tables()`. No per-activity detail call is made — every persisted field is already in the activity-list summary.

### Schema

<!-- BEGIN GENERATED: schema:hiking_sessions -->
| Column | Type |
|--------|------|
| activity_id (PK) | BIGINT |
| activity_date | DATE |
| start_time_local | TIMESTAMP |
| activity_name | VARCHAR |
| duration_seconds | INTEGER |
| elapsed_duration_seconds | INTEGER |
| distance_km | DOUBLE |
| elevation_gain_m | DOUBLE |
| elevation_loss_m | DOUBLE |
| avg_heart_rate | INTEGER |
| max_heart_rate | INTEGER |
| calories | INTEGER |
| ingested_at | TIMESTAMP |
<!-- END GENERATED: schema:hiking_sessions -->

**Units & notes**: `duration_seconds` = Garmin `movingDuration`, `elapsed_duration_seconds` = `duration`. `distance_km` is the summary `distance` (metres) divided by 1000; `elevation_gain_m` / `elevation_loss_m` come straight from the summary and may be null when the device did not report them. Read by `GarminDBReader.get_hiking_sessions(start_date, end_date)` (no Garmin access) and surfaced in the weekly-review bundle under `hiking`, for load / recovery context only — run pace and form interpretation do not apply.

---

## 26. athlete_profile_versions

**Purpose**: Append-only history of the athlete profile. `save_athlete_profile` overwrites the canonical state across `athlete_profile` / `athlete_goals` / `season_retrospectives`, so long-form content (notably `focus_notes`) used to be lost on every save. Each save now also appends a JSON snapshot of the whole profile here, keeping prior versions recoverable (issue #934). Since issue #1468 the snapshot is the merged profile (stored values for keys the payload omitted), so a partial save or an `append_focus_notes` call still records the full goals / retrospectives.
**Primary Key**: `version_id` (from `seq_athlete_profile_versions_id`)
**Source**: `save_athlete_profile` and `append_focus_notes` (`database/inserters/athlete.py`), inside the same write transaction as the canonical upsert. Owned by migration `add_athlete_profile_versions` (version 21), which also seeds the profile that existed at migration time as the first version.

### Schema

<!-- BEGIN GENERATED: schema:athlete_profile_versions -->
| Column | Type |
|--------|------|
| version_id (PK) | INTEGER |
| user_id | VARCHAR |
| profile_data | VARCHAR |
| created_at | TIMESTAMP |
<!-- END GENERATED: schema:athlete_profile_versions -->

**Units & notes**: `profile_data` is the full profile object (`current_focus`, `focus_notes`, `week_start_day`, `goals`, `retrospectives`) serialized with `ensure_ascii=False`; the reader JSON-decodes it back into an object. Rows are never updated or deleted — the newest version is only a read ordering (`created_at` DESC, `version_id` DESC), never a canonical source. Because a snapshot runs to tens of thousands of characters, reads are split in two: `list_athlete_profile_versions(user_id, limit)` returns metadata only (`version_id`, `created_at`, `current_focus`, `focus_notes_chars`, `n_goals`, `n_retrospectives`) and one snapshot is read in full with `query_db` on `profile_data` (the single-version tool was dropped in #1733). The canonical profile keeps coming from `get_athlete_profile`.

---

## 27. training_blocks

**Purpose**: The mesocycle plan ledger (≈10 rows per season). One row per training block: phase, date range, purpose, quality density, weight mode, cutback rule and the **long-run ladder** (one entry per week). Keeps the mid-term plan as structured data instead of prose buried in `athlete_profile.focus_notes` (issue #977).
**Primary Key**: `block_id` (from `seq_training_blocks_id`)
**Source**: `save_training_blocks` (`database/inserters/plan.py`), edited conversationally by the `/plan-block` skill. Owned by migration `add_training_blocks_tables` (version 23).

### Schema

<!-- BEGIN GENERATED: schema:training_blocks -->
| Column | Type |
|--------|------|
| block_id (PK) | INTEGER |
| user_id | VARCHAR |
| sequence | INTEGER |
| phase | VARCHAR |
| title | VARCHAR |
| start_date | DATE |
| end_date | DATE |
| purpose | VARCHAR |
| weight_mode | VARCHAR |
| quality_sessions_per_week | INTEGER |
| quality_types | VARCHAR |
| long_run_ladder | VARCHAR |
| cutback_rule | VARCHAR |
| notes | VARCHAR |
| created_at | TIMESTAMP |
<!-- END GENERATED: schema:training_blocks -->

**Units & notes**: `phase` ∈ `base | build | peak | taper | race | recovery | cutback`; `weight_mode` is `絞る` / `維持` / NULL; `quality_sessions_per_week` is 0–2. `sequence` is the display order within the season and follows the saved list order. `quality_types` (e.g. `["threshold_cruise","strides"]`), `long_run_ladder` and `cutback_rule` (e.g. `{"trigger":"long_run_streak>=3","long_run_pct":-35,"volume_pct":-25}`) are JSON stored as VARCHAR and decoded by `PlanReader`. A ladder step is `{"week_start":"2026-09-07","target_km":22.0,"target_minutes":null,"hr_ceiling":150,"kind":"build|hold|cutback|race|taper","note":"…"}` and must carry `week_start` plus exactly one of `target_km` / `target_minutes` (validated at insert). Saves are 洗い替え: all rows for the `user_id` are replaced, so the caller always passes the full list.

---

## 28. training_block_versions

**Purpose**: Append-only history of the block ledger. Because `save_training_blocks` replaces the canonical rows wholesale, every save also snapshots the whole list here so a previous plan stays recoverable (mirrors `athlete_profile_versions`).
**Primary Key**: `version_id` (from `seq_training_block_versions_id`)
**Source**: `save_training_blocks` (`database/inserters/plan.py`), inside the same write transaction as the replacement. Owned by migration `add_training_blocks_tables` (version 23).

### Schema

<!-- BEGIN GENERATED: schema:training_block_versions -->
| Column | Type |
|--------|------|
| version_id (PK) | INTEGER |
| user_id | VARCHAR |
| blocks_data | VARCHAR |
| created_at | TIMESTAMP |
<!-- END GENERATED: schema:training_block_versions -->

**Units & notes**: `blocks_data` is the full block list serialized with `ensure_ascii=False`. Rows are never updated or deleted; the newest version is only a read ordering (`created_at` DESC, `version_id` DESC), never a canonical source. `list_training_block_versions(user_id, limit)` returns metadata only (`version_id`, `created_at`, `n_blocks`, `titles`) — the canonical ledger keeps coming from `get_training_blocks`.

---

## 29. weekly_prescriptions

**Purpose**: Structured weekly prescriptions — one row per prescribed session per day. Produced by the weekly review and consumed by the daily check-in, workout scheduling, activity analysis and the monthly plan view, so "what was planned" is queryable rather than restated in prose each week (issue #977).
**Primary Key**: `prescription_id` (from `seq_weekly_prescriptions_id`)
**Source**: `save_weekly_prescriptions` (`database/inserters/plan.py`); `status` and the id columns are mutated by `update_prescription_status` and `reconcile_prescriptions` (`analysis/prescription_reconcile.py`). Owned by migration `add_weekly_prescriptions_table` (version 24).

### Schema

<!-- BEGIN GENERATED: schema:weekly_prescriptions -->
| Column | Type |
|--------|------|
| prescription_id (PK) | INTEGER |
| batch_id | INTEGER |
| user_id | VARCHAR |
| review_id | INTEGER |
| week_start_date | DATE |
| date | DATE |
| session_type | VARCHAR |
| title | VARCHAR |
| target_minutes | INTEGER |
| target_km | DOUBLE |
| hr_low | INTEGER |
| hr_high | INTEGER |
| pace_low_s_per_km | INTEGER |
| pace_high_s_per_km | INTEGER |
| rationale | VARCHAR |
| status | VARCHAR |
| garmin_workout_id | BIGINT |
| garmin_schedule_id | BIGINT |
| actual_activity_id | BIGINT |
| created_at | TIMESTAMP |
| updated_at | TIMESTAMP |
| rating | VARCHAR |
| registered_bookend_minutes | INTEGER |
| strides | VARCHAR |
| purpose | VARCHAR |
| allowances | VARCHAR |
| structure | VARCHAR |
<!-- END GENERATED: schema:weekly_prescriptions -->

**Units & notes**: rows are **append-only per `batch_id`** (one save = one batch from `seq_weekly_prescription_batches`); the highest `batch_id` for a week is canonical and superseded batches are never returned by the readers. `session_type` ∈ `long | easy | recovery | threshold | tempo | rest | strength | cross`; `strides` is an optional JSON add-on allowed on `easy` rows only, `{"reps": 2–8, "run_seconds": 10–30 (default 20), "recovery_seconds": 60–180 (default 90)}`, stored with the defaults filled and decoded back into a dict by the readers. On an easy row `target_minutes` stays the run total, which must hold at least 5 min of easy running before the strides block, the block itself (`reps × (run + recovery)` s) and a final 5 min of easy running (migration `add_prescription_strides`, version 30, issue #1295). `purpose` is the run's intent, finer than `session_type` (`easy | recovery | long_easy | long_goal_pace | long_fast_finish | progression | tempo | intervals | fartlek | race`), validated against the session types it fits (e.g. `long_goal_pace` only on `long`); NULL falls back to the session-type default (`long` → `long_easy`, `threshold` → `intervals`) via `analysis/run_purpose.resolve_purpose`. `allowances` is optional JSON `{"walk": bool}` stating what the run permits; unknown keys are rejected (migration `add_prescription_purpose`, version 32, issue #1312). `structure` is the optional JSON step list of the workout (run rows only, never together with `strides`; HR in bpm, never a zone label), decoded back into a list by the readers; NULL means the steps are synthesized from the row's columns (migration `add_prescription_structure`, version 33, issue #1401); `status` ∈ `prescribed | registered | done | replaced | skipped`. `hr_high` is a **ceiling** and is the only HR bound for easy/long sessions (a restrictive `hr_low` nags on hot long runs); `target_minutes` (min) and `target_km` (km) are alternatives, `pace_low_s_per_km` / `pace_high_s_per_km` are sec/km. `rating` is the coach verdict of the prescribed session (`✅` / `🟡` / `🔴`, NULL = ungraded) and `rationale` its one-line comment: together with the session/target columns this table is the **single source of the per-day plan** (migration `add_prescription_rating`, version 25, issue #1021), and `weekly_reviews.review_data.verdict` is derived from it at read time. `review_id` links the batch to `weekly_reviews` when a review produced it; once a week has a review, `save_weekly_prescriptions` requires that week's **latest** `review_id` and allows only one batch per review version, so revising the plan re-issues the review prose with it. `reconcile_prescriptions` fills `actual_activity_id` and moves `status` to done / replaced / skipped using a ±15% / +30% tolerance band around the targets; `updated_at` is NULL until a row is first mutated.

---

## 30. athlete_symptoms

**Purpose**: The athlete's pain / tightness log — the governor on long-run progression, recorded so a stall can be classified later
**Primary Key**: `symptom_id` (from `athlete_symptoms_seq`)
**Source**: Reported by the athlete, written by the `save_symptom` MCP tool (not API-derived)

### Schema

<!-- BEGIN GENERATED: schema:athlete_symptoms -->
| Column | Type |
|--------|------|
| symptom_id (PK) | INTEGER |
| user_id | VARCHAR |
| date | DATE |
| body_region | VARCHAR |
| side | VARCHAR |
| severity | INTEGER |
| phase | VARCHAR |
| activity_id | BIGINT |
| note | VARCHAR |
| created_at | TIMESTAMP |
<!-- END GENERATED: schema:athlete_symptoms -->

**Units & notes**: rows are **append-only**, one per (`date`, `body_region`), so two sore spots on one day are two rows and a later report never overwrites an earlier one. `body_region` is a controlled vocabulary enforced by the tool schema (`foot | ankle | achilles | calf | shin | knee | hamstring | quad | hip | glute | groin | lower_back | other`) and stored as VARCHAR; `side` ∈ `left | right | both` (NULL when not applicable); `phase` ∈ `during_run | after_run | morning | rest_day`. `severity` is a 0-10 scale and **0 is a meaningful row**: it records "asked and clear", which is what lets a gate distinguish "no pain" from "not asked" (issue #1220). `activity_id` links the report to the run it refers to when there is one. Read via `get_symptoms(start_date, end_date, body_region=None)`, which returns rows oldest-first with dates as strings.

---

## 31. daily_energy

**Purpose**: Daily food intake (MyFitnessPal via Garmin) and energy expenditure as facts, with the metadata that tells a partial or still-settling day from a real one
**Primary Key**: `date`
**Source**: `client.get_user_summary(date)`, cached as `raw/energy/{date}.json` by `ingest/energy_fetcher.collect_energy_data` and upserted by `ingest_energy_range` (catch-up domain `energy`)

### Schema

<!-- BEGIN GENERATED: schema:daily_energy -->
| Column | Type |
|--------|------|
| date (PK) | DATE |
| consumed_kcal | INTEGER |
| includes_consumed | BOOLEAN |
| total_kcal | INTEGER |
| active_kcal | INTEGER |
| bmr_kcal | INTEGER |
| coverage_seconds | INTEGER |
| awake_seconds | INTEGER |
| asleep_seconds | INTEGER |
| total_steps | INTEGER |
| fetched_at | TIMESTAMP |
| first_fetched_at | TIMESTAMP |
| post_close_revisions | INTEGER |
| consumed_changed_at | TIMESTAMP |
<!-- END GENERATED: schema:daily_energy -->

**Units & notes**: all energy columns are kcal (`consumedKilocalories`, `totalKilocalories`, `activeKilocalories`, `bmrKilocalories`); `includes_consumed` is `includesCalorieConsumedData`. `coverage_seconds` is `durationInMilliseconds / 1000`, so a value below 86,400 marks a day the summary does not yet fully cover (today's row is always partial); `awake_seconds` / `asleep_seconds` are `measurableAwakeDuration` / `measurableAsleepDuration`. A date is **re-fetched on every sync until `fetched_at >= date + 7 days`** (`SETTLE_DAYS`), then the cached snapshot is final; the catch-up window therefore always reaches back at least 7 days. The raw file keeps a revision history appended only when the intake changed; `post_close_revisions` counts intake changes where both that fetch and the one it replaced covered the full day (late food-log edits), `consumed_changed_at` is the fetch time of the latest intake revision, and `first_fetched_at` / `fetched_at` are local naive times. Rows are replaced per date (DELETE + INSERT).

---

## 32. intake_confirmations

**Purpose**: The athlete's own confirmation that a day's intake log is complete (or not)
**Primary Key**: `(user_id, date)`
**Source**: Athlete input (not API-derived)

### Schema

<!-- BEGIN GENERATED: schema:intake_confirmations -->
| Column | Type |
|--------|------|
| user_id (PK) | VARCHAR |
| date (PK) | DATE |
| status | VARCHAR |
| note | VARCHAR |
| confirmed_at | TIMESTAMP |
<!-- END GENERATED: schema:intake_confirmations -->

**Units & notes**: `user_id` defaults to `'default'`. This is athlete input that **cannot be re-fetched**: deleting the DB file and regenerating it from raw files loses these rows (issue #1433).

---

## 33. activity_context

**Purpose**: Per-activity facts the athlete states in conversation (commute run, carried load, strides carried over from the previous day, why they walked, apparel, sensor mounting)
**Primary Key**: `context_id` (from `activity_context_seq`)
**Source**: Athlete input (not API-derived), written by `save_activity_context`

### Schema

<!-- BEGIN GENERATED: schema:activity_context -->
| Column | Type |
|--------|------|
| context_id (PK) | INTEGER |
| user_id | VARCHAR |
| activity_id | BIGINT |
| kind | VARCHAR |
| value | VARCHAR |
| load_kg | DOUBLE |
| source | VARCHAR |
| note | VARCHAR |
| created_at | TIMESTAMP |
| replaces_context_ids | INTEGER[] |
<!-- END GENERATED: schema:activity_context -->

**Units & notes**: `kind` is one of `commute` / `load` / `strides_carried` / `walk_reason` / `apparel` / `sensor_mount` / `other`; `load_kg` is the carried weight in kg (only for `kind='load'`, 0-30); `source` is `athlete_stated` (default) or `inferred`. Rows are **append-only**: `get_activity_context` returns the newest row per `(activity_id, kind)` for the single-valued kinds (`commute`, `load`, `strides_carried`) and every row for the other kinds, hides rows listed in a later row's `replaces_context_ids` (`context_id`s of the same activity, issue #1596), and joins `activity_date` from `activities`. Athlete input that **cannot be re-fetched**, and it stays in the local DB only so nothing athlete-specific enters the repository (issue #1520).

---

## 34. coaching_rules

**Purpose**: Coaching rules that apply only to this athlete (preferences, corrections, incident-derived reads)
**Primary Key**: `rule_id` (from `coaching_rules_seq`)
**Source**: Athlete input (not API-derived), written by `save_coaching_rule`

### Schema

<!-- BEGIN GENERATED: schema:coaching_rules -->
| Column | Type |
|--------|------|
| rule_id (PK) | INTEGER |
| user_id | VARCHAR |
| scope | VARCHAR |
| rule_text | VARCHAR |
| rationale | VARCHAR |
| origin_date | DATE |
| active | BOOLEAN |
| created_at | TIMESTAMP |
| deactivated_at | TIMESTAMP |
<!-- END GENERATED: schema:coaching_rules -->

**Units & notes**: `scope` is one of `all` / `conversation` / `run_note` / `checkin` / `debrief` / `planning`; a scope filter in `get_coaching_rules` always includes the `all` rules. `rule_text` is the instruction (1-400 chars); `rationale` is the background (incident summary) and is never shown as advice. Rows are append-only except that `deactivate_coaching_rule` sets `active = false` and `deactivated_at`; inactive rules are hidden unless `include_inactive`. These rules are athlete-specific and **must not be written into the repository's rules or code** (issue #1520).

---

## 35. food_log_items

**Purpose**: The athlete's own food log, the source of truth for intake (Epic #1809)
**Primary Key**: `item_id` (from `food_log_items_seq`)
**Source**: Athlete input (not API-derived), written by `log_meal` / `update_food_item` / `delete_food_item`

### Schema

<!-- BEGIN GENERATED: schema:food_log_items -->
| Column | Type |
|--------|------|
| item_id (PK) | INTEGER |
| user_id | VARCHAR |
| date | DATE |
| meal | VARCHAR |
| eaten_at | TIMESTAMP |
| name | VARCHAR |
| amount_text | VARCHAR |
| kcal | INTEGER |
| protein_g | DOUBLE |
| fat_g | DOUBLE |
| carbs_g | DOUBLE |
| basis | VARCHAR |
| my_food_id | INTEGER |
| created_at | TIMESTAMP |
| deleted_at | TIMESTAMP |
| replaces_item_id | INTEGER |
<!-- END GENERATED: schema:food_log_items -->

**Units & notes**: `meal` is one of `breakfast` / `lunch` / `dinner` / `snack`; `kcal` is 0-5000 per item and the `*_g` columns are grams. `basis` says where the numbers come from: `estimate` (estimated in the chat), `label` (nutrition label) or `my_food` (a registered food, `my_food_id`). Rows are never removed: a delete sets `deleted_at`, and an edit sets `deleted_at` on the old row and inserts a new row whose `replaces_item_id` names it. Live rows are `deleted_at IS NULL`. `created_at` / `deleted_at` are local naive times. Athlete input: it **cannot be re-fetched** (issue #1810).

---

## 36. my_foods

**Purpose**: The athlete's registered foods, matched by name when logging (M3)
**Primary Key**: `my_food_id` (from `my_foods_seq`)
**Source**: Athlete input (not API-derived)

### Schema

<!-- BEGIN GENERATED: schema:my_foods -->
| Column | Type |
|--------|------|
| my_food_id (PK) | INTEGER |
| user_id | VARCHAR |
| name | VARCHAR |
| aliases | VARCHAR[] |
| serving_text | VARCHAR |
| kcal | INTEGER |
| protein_g | DOUBLE |
| fat_g | DOUBLE |
| carbs_g | DOUBLE |
| source | VARCHAR |
| active | BOOLEAN |
| created_at | TIMESTAMP |
<!-- END GENERATED: schema:my_foods -->

**Units & notes**: `source` is `label` / `estimate` / `user`; `active = false` hides a food without removing it. Created with `food_log_items` (issue #1810); the tools that write it come with M3.

---

## 37. food_log_garmin_links

**Purpose**: Which food-log items the Garmin nutrition log has (Epic #1824)
**Primary Key**: `item_id` (a `food_log_items` row; no FOREIGN KEY)
**Source**: Written while sending the food log to Garmin (`ingest/food_log_push.py`)

### Schema

<!-- BEGIN GENERATED: schema:food_log_garmin_links -->
| Column | Type |
|--------|------|
| item_id (PK) | INTEGER |
| garmin_log_id | VARCHAR |
| sent_at | TIMESTAMP |
| removed_at | TIMESTAMP |
| last_attempt_at | TIMESTAMP |
| attempts | INTEGER |
| last_error | VARCHAR |
<!-- END GENERATED: schema:food_log_garmin_links -->

**Units & notes**: `garmin_log_id` is Garmin's `logId`; `removed_at` is set once the record of a deleted item is gone from Garmin. `last_error` is an exception type name only. What is unsent is derived, not stored: a live item with energy and no `garmin_log_id`, or a deleted item whose link has no `removed_at`. Losing this table does not duplicate records on the next send: equal records are adopted (issue #1825).

---

## 38. weight_goals

**Purpose**: The target weight the athlete set in Garmin
**Primary Key**: `first_seen`
**Source**: Garmin's nutrition settings, read by `ingest/weight_goal_ingest.py`

### Schema

<!-- BEGIN GENERATED: schema:weight_goals -->
| Column | Type |
|--------|------|
| first_seen (PK) | DATE |
| last_seen | DATE |
| target_weight_kg | DOUBLE |
| target_date | DATE |
| weekly_change_kg | DOUBLE |
<!-- END GENERATED: schema:weight_goals -->

**Units & notes**: `target_weight_kg` is in kg and `weekly_change_kg` is the size of the planned change per week. `first_seen` / `last_seen` are the first and latest sync day the goal was read; the row with the latest `last_seen` is in force, and a null `target_weight_kg` there means no goal is set. Garmin is the only place the goal is edited; nothing writes back.

---

## Indexes & Constraints Summary

- **No FOREIGN KEY constraints** anywhere (removed 2025-11-01, migration `remove_fk_constraints`). Referential integrity is enforced by the ingest pipeline.
- UNIQUE: `idx_body_composition_date` on `body_composition(date)`; `idx_activity_section` on `section_analyses(activity_id, section_type)`.
- Composite PKs: `splits(activity_id, split_index)`, `time_series_metrics(activity_id, seq_no)`, `heart_rate_zones(activity_id, zone_number)`.
- Secondary indexes on `time_series_metrics`: `idx_time_series_activity(activity_id)`, `idx_time_series_timestamp(activity_id, timestamp_s)`.
- Sequences back the surrogate keys for `form_evaluations` (`form_evaluations_seq`), `form_baseline_history` (`form_baseline_history_seq`), `section_analyses` (`seq_section_analyses_id`), `sync_runs` (`seq_sync_runs_id`), `athlete_symptoms` (`athlete_symptoms_seq`, also the column DEFAULT), `activity_context` (`activity_context_seq`), `coaching_rules` (`coaching_rules_seq`), and analysis `run_id` allocation (`seq_analysis_run_id`, whose advance is persisted by the `analysis_runs` INSERT — issue #819).

---

## Data Pipeline

```
Raw Data (API)
    ↓
data/raw/activity/{id}/
    ├── activity.json          → activities, hr_efficiency
    ├── splits.json            → splits, form_efficiency, performance_trends
    ├── hr_zones.json          → heart_rate_zones, hr_efficiency
    ├── vo2_max.json           → vo2_max
    ├── lactate_threshold.json → lactate_threshold
    ├── weather.json           → activities (weather fields), splits (env fields)
    └── metrics.json           → time_series_metrics
data/raw/weight/YYYY-MM-DD.json → body_composition
    ↓
DuckDB Inserters (13 table-specific inserters)
    ↓
garmin_performance.duckdb (19 domain tables + schema_version)
    ↓
Form Baseline System
    ├── monthly baseline training → form_baseline_history (rolling window)
    └── evaluator.py              → form_evaluations (per activity)
    ↓
MCP Tools (46 tools, token-optimized)
    ↓
Analysis Agent (run-note-analyst)
    → section_analyses (1 run_note/analysis run)
    ↓
Web App (read-only viewer; goals/plans/reviews stored via skills)
```

---

## Maintenance Notes

### Surgical regeneration
```bash
uv run python -m garmin_mcp.scripts.regenerate_duckdb \
  --tables splits form_efficiency hr_efficiency performance_trends \
  --activity-ids <ids> --force
```

### Migrations
Numbered migrations live in `database/migrations/` and are registered in `registry.py`; they run after `_ensure_tables()` during `GarminDBWriter` init. `backup_if_pending` snapshots the production DB before applying pending migrations (2 generations; raises on failure).

### Backup Policy
`data/` and `result/` are **git-untracked — deletion is unrecoverable**. Verify contents and confirm with the user before any destructive operation; keep timestamped backups before schema changes.

### Testing Requirements
- No production-DB dependence; all tests carry a pytest marker (`unit`/`integration`/`performance`/`garmin_api`).
- Use the `initialized_db_path` fixture rather than constructing a writer per test.

---

**End of Schema Documentation**
