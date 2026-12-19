"""Form anomaly detection with cause analysis.

This module provides functionality to detect anomalies in form metrics (GCT, VO, VR)
and analyze their probable causes (elevation change, pace change, fatigue).

Key features:
- Z-score based anomaly detection
- Rolling statistics calculation (60-sample baseline window)
- Cause classification (elevation, pace, fatigue)
- Context window extraction (before/after anomaly)
- Correlation analysis for cause confidence
- Recommendation generation
"""

import bisect
import statistics
from pathlib import Path
from typing import Any

import numpy as np

from garmin_mcp.rag.loaders.activity_details_loader import ActivityDetailsLoader

# Default z-score threshold for anomaly detection.
# Raised from 2.0 to 3.0 to avoid flagging small, materially-insignificant
# fluctuations (especially VO, whose 60s-window std is only ~0.1-0.2 cm).
DEFAULT_Z_THRESHOLD = 3.0

# Minimum absolute deviation from the rolling mean for an anomaly to be
# considered material (combined with the z-score threshold via AND).
# Values are aligned with the form_degradation_triggers contract:
#   VO  >= 0.5 cm, GCT >= 10 ms, VR >= 0.3 %.
# Metrics not listed here (cadence, power, pace, ...) have no magnitude gate.
MAGNITUDE_GATES: dict[str, float] = {
    "directVerticalOscillation": 0.5,  # cm
    "directGroundContactTime": 10.0,  # ms
    "directVerticalRatio": 0.3,  # %
}

# Sustained degradation thresholds: a form metric is considered to be in a
# persistent fatigue-driven decline when its second-half rolling mean exceeds
# its first-half rolling mean by at least this amount (same units as the
# magnitude gates / form_degradation_triggers).
FORM_DEGRADATION_TRIGGERS: dict[str, float] = {
    "directVerticalOscillation": 0.5,  # cm
    "directGroundContactTime": 10.0,  # ms
    "directVerticalRatio": 0.3,  # %
}

# Japanese display labels for the form metrics, used to name the dominant metric
# in generated recommendations instead of hard-coding a single metric (#666).
METRIC_LABELS: dict[str, str] = {
    "directGroundContactTime": "接地時間(GCT)",
    "directVerticalOscillation": "上下動(VO)",
    "directVerticalRatio": "上下動比(VR)",
}

# Form metrics whose *higher* value is the worse (degraded) direction. For these
# a deviation in the lower direction (GCT shortening, VO/VR dropping) is an
# improvement, not a form problem, so it must not be flagged as an anomaly
# (#820). Metrics not listed here keep the symmetric abs-deviation behaviour.
WORSE_IS_HIGHER: set[str] = {
    "directGroundContactTime",
    "directVerticalOscillation",
    "directVerticalRatio",
}

# A form anomaly must persist for at least this many seconds to count. Transient
# start/finish spikes and single-second outliers, even when materially large and
# in the worse direction, are not form problems (#820).
MIN_SUSTAINED_SECONDS: int = 5

# Adjacent flagged seconds whose timestamp gap is within this tolerance are
# treated as belonging to the same sustained run, bridging brief 1-second data
# dropouts inside an otherwise continuous degradation (#820).
SUSTAINED_ADJACENCY_TOLERANCE_SEC: int = 2

# Raw descriptor keys carrying each sample's elapsed seconds from the activity
# start, in preference order. Garmin downsamples long activities to one sample
# every 2 seconds, so the sample index is NOT the elapsed second and must never
# be reported as a timestamp (#1137).
DURATION_DESCRIPTOR_KEYS: tuple[str, ...] = ("sumDuration", "sumElapsedDuration")

# Form metrics the detector analyses (Garmin descriptor keys), in default order.
FORM_DESCRIPTOR_KEYS: tuple[str, ...] = (
    "directGroundContactTime",
    "directVerticalOscillation",
    "directVerticalRatio",
)

# Short names accepted as aliases for the descriptor keys (matched
# case-insensitively, like the descriptor keys themselves).
FORM_METRIC_ALIASES: dict[str, str] = {
    "gct": "directGroundContactTime",
    "vo": "directVerticalOscillation",
    "vr": "directVerticalRatio",
}

SORT_KEYS: tuple[str, ...] = ("z_score", "timestamp")


def resolve_form_metrics(metrics: list[str] | None) -> list[str] | None:
    """Map requested form metric names to Garmin descriptor keys.

    Accepts the descriptor keys (``directGroundContactTime`` ...) and the short
    names ``GCT`` / ``VO`` / ``VR``, both case-insensitively. Duplicates are
    dropped, order is kept. An unknown name raises instead of silently matching
    nothing (which used to report 0 anomalies).

    Args:
        metrics: Requested names, or None for the default set.

    Returns:
        The descriptor keys, or None when ``metrics`` is None.

    Raises:
        ValueError: If any name is neither a descriptor key nor an alias; the
            message lists the accepted names.
    """
    if metrics is None:
        return None

    lookup = {key.lower(): key for key in FORM_DESCRIPTOR_KEYS}
    lookup.update(FORM_METRIC_ALIASES)

    resolved: list[str] = []
    unknown: list[str] = []
    for name in metrics:
        key = lookup.get(name.strip().lower())
        if key is None:
            unknown.append(name)
        elif key not in resolved:
            resolved.append(key)

    if unknown:
        accepted = ", ".join([*FORM_DESCRIPTOR_KEYS, "GCT", "VO", "VR"])
        raise ValueError(
            f"Unknown form metric(s): {', '.join(unknown)}. Accepted: {accepted}"
        )
    return resolved


def _median_sample_interval(elapsed_s: list[float] | None) -> float:
    """Median seconds between consecutive samples (1.0 when unknown).

    Args:
        elapsed_s: Per-sample elapsed seconds, ascending.

    Returns:
        The median positive gap between consecutive samples, or 1.0 when the
        series is absent or carries no usable gap (1 Hz assumption).
    """
    if not elapsed_s or len(elapsed_s) < 2:
        return 1.0

    gaps = [b - a for a, b in zip(elapsed_s, elapsed_s[1:], strict=False) if b > a]
    if not gaps:
        return 1.0

    return float(statistics.median(gaps))


def _window_slice(
    elapsed_s: list[float] | None,
    index: int,
    before_seconds: float,
    after_seconds: float,
    series_len: int,
) -> tuple[int, int]:
    """Sample-index slice covering ``[t - before, t + after)`` seconds.

    Windows are expressed in seconds everywhere in this module; on a 2 s-sampled
    activity a 30-sample slice is 60 seconds of running, so the bounds are
    resolved against the elapsed-seconds series rather than the sample index
    (#1137). Without an elapsed series (callers passing bare time series) the
    1 Hz index arithmetic is used, which is the historical behaviour.

    Args:
        elapsed_s: Per-sample elapsed seconds, ascending (None when unknown).
        index: Sample index the window is centred on.
        before_seconds: Seconds of context before the sample (inclusive bound).
        after_seconds: Seconds of context after the sample (exclusive bound).
        series_len: Length of the series being sliced.

    Returns:
        Tuple of (start_index, end_index) suitable for list slicing.
    """
    if elapsed_s is None or index >= len(elapsed_s):
        start = max(0, index - int(before_seconds))
        end = min(series_len, index + int(after_seconds))
        return start, max(start, end)

    center = elapsed_s[index]
    start = bisect.bisect_left(elapsed_s, center - before_seconds)
    end = bisect.bisect_left(elapsed_s, center + after_seconds)
    start = max(0, min(start, series_len))
    end = max(start, min(end, series_len))
    return start, end


def generate_recommendations(anomalies: list[dict[str, Any]]) -> list[str]:
    """Generate improvement recommendations from cause-classified anomalies.

    For each identifiable cause (elevation/pace/fatigue) the dominant form
    metric driving that cause is named explicitly, instead of hard-coding a
    single metric (the previous version always said "VO増加" regardless of
    which metric actually spiked, #666). Anomalies whose cause is ``isolated``
    (no identifiable trigger) produce no recommendation, so a run with only
    isolated noise yields an empty list.

    Promoted to a pure module-level function (#809) so a reader can derive
    ``top_recommendation`` from a single ``get_form_anomaly_details`` call
    without re-running detection.

    Args:
        anomalies: List of anomaly records, each with ``probable_cause`` and
            ``metric`` keys.

    Returns:
        List of recommendation strings (empty when no cause-identified anomalies
        exist).
    """
    from collections import Counter

    cause_templates = {
        "elevation_change": "上り坂で{label}悪化 → 上り坂練習を強化",
        "pace_change": "ペース変化時に{label}が増加 → ペース変化を緩やかに",
        "fatigue": "後半に{label}悪化（疲労傾向）→ 持久力トレーニング強化",
    }

    recommendations: list[str] = []
    for cause, template in cause_templates.items():
        metrics = [a["metric"] for a in anomalies if a.get("probable_cause") == cause]
        if not metrics:
            continue
        dominant_metric = Counter(metrics).most_common(1)[0][0]
        label = METRIC_LABELS.get(dominant_metric, dominant_metric)
        recommendations.append(template.format(label=label))

    return recommendations


class FormAnomalyDetector:
    """Detect form metric anomalies and identify probable causes.

    This class provides methods to:
    - Detect anomalies using z-score analysis
    - Calculate rolling statistics for baseline comparison
    - Classify anomaly causes (elevation, pace, fatigue)
    - Extract context windows around anomalies
    - Generate improvement recommendations

    Attributes:
        base_path: Base directory path for data files
        loader: ActivityDetailsLoader instance for loading activity data
    """

    def __init__(self, base_path: Path | None = None) -> None:
        """Initialize FormAnomalyDetector.

        Args:
            base_path: Base directory path for data files.
                      Defaults to GARMIN_DATA_DIR from environment if not provided.
        """
        if base_path is None:
            from garmin_mcp.utils.paths import get_data_base_dir

            base_path = get_data_base_dir()
        self.base_path = base_path
        self.loader = ActivityDetailsLoader(base_path=self.base_path)

    def _calculate_rolling_stats(
        self,
        time_series: list[float | None],
        window_size: int = 60,
    ) -> tuple[list[float], list[float]]:
        """Calculate rolling mean and standard deviation.

        The baseline window is measured in **samples**, deliberately not in
        seconds (#1137): on a 2 s-sampled activity a true 60-second window holds
        only 30 samples, and a 5-second (3-sample) degradation would then make up
        10% of its own baseline, inflating the window std enough to suppress
        every z-score. Keeping 60 samples preserves the historical sensitivity
        (60 s at 1 Hz, 120 s when Garmin downsamples).

        Args:
            time_series: List of metric values.
            window_size: Rolling window size in samples (default: 60, i.e. 60 s
                at 1 Hz sampling).

        Returns:
            Tuple of (rolling_means, rolling_stds).
        """
        if not time_series:
            return [], []

        # Every window as one row of a matrix, NaN where a window runs past
        # either end of the run or a sample is missing. One ``statistics`` call
        # per sample took ~0.5 s per run, and the caution card needs 90 days of
        # runs (#1769).
        half = window_size // 2
        padding = np.full(half, np.nan)
        values = np.array(
            [np.nan if v is None else v for v in time_series], dtype=float
        )
        windows = np.lib.stride_tricks.sliding_window_view(
            np.concatenate([padding, values, padding]), 2 * half
        )[: len(values)]

        present = ~np.isnan(windows)
        counts = present.sum(axis=1)
        usable = counts >= 2
        divisor = np.maximum(counts, 1)
        means = np.where(present, windows, 0.0).sum(axis=1) / divisor
        squares = np.where(present, (windows - means[:, None]) ** 2, 0.0).sum(axis=1)
        stds = np.sqrt(squares / np.maximum(counts - 1, 1))

        # A flat window has no spread at all. Rounding in the mean would leave a
        # hair of it, and the caller divides by anything that is not zero.
        flat = np.where(present, windows, -np.inf).max(axis=1) == np.where(
            present, windows, np.inf
        ).min(axis=1)
        stds[flat] = 0.0

        means[~usable] = 0.0
        stds[~usable] = 0.0
        return means.tolist(), stds.tolist()

    def _has_sustained_degradation(
        self,
        metric_name: str,
        metric_series: list[float | None],
    ) -> bool:
        """Determine whether a form metric shows a sustained degradation trend.

        Compares the mean of the second half of the activity to the first half.
        Returns True only when the increase (worsening) exceeds the metric's
        ``form_degradation_trigger``. Metrics without a configured trigger and
        series too short to split return False.

        Args:
            metric_name: Name of the form metric.
            metric_series: Time series of the form metric values.

        Returns:
            True if a persistent first-half vs second-half degradation exceeding
            the form_degradation_trigger exists, else False.
        """
        trigger = FORM_DEGRADATION_TRIGGERS.get(metric_name)
        if trigger is None:
            return False

        values = [v for v in metric_series if v is not None]
        if len(values) < 4:
            return False

        midpoint = len(values) // 2
        first_half = values[:midpoint]
        second_half = values[midpoint:]
        if not first_half or not second_half:
            return False

        return (statistics.mean(second_half) - statistics.mean(first_half)) >= trigger

    def _detect_anomalies_by_zscore(
        self,
        metric_name: str,
        time_series: list[float | None],
        rolling_means: list[float],
        rolling_stds: list[float],
        z_threshold: float = DEFAULT_Z_THRESHOLD,
        elapsed_s: list[float] | None = None,
    ) -> list[dict[str, Any]]:
        """Detect anomalies using z-score method with rolling statistics.

        An anomaly is flagged only when **both** conditions hold:
        - the z-score exceeds ``z_threshold`` AND
        - the absolute deviation from the rolling mean is at least the metric's
          magnitude gate (``MAGNITUDE_GATES``). Metrics without a configured
          gate use the z-score condition alone.

        This combined gate prevents small, materially-insignificant fluctuations
        (e.g. a few mm of vertical oscillation) from being reported as anomalies.

        For metrics in ``WORSE_IS_HIGHER`` a deviation in the *better* direction
        (GCT shortening, VO/VR dropping) is an improvement and is skipped, so
        only worsening deviations can be flagged (#820).

        Args:
            metric_name: Name of the metric being analyzed.
            time_series: List of metric values.
            rolling_means: List of rolling mean values.
            rolling_stds: List of rolling standard deviation values.
            z_threshold: Z-score threshold for anomaly detection (default: 3.0).
            elapsed_s: Per-sample elapsed seconds. When given, each anomaly's
                ``timestamp`` is the sample's elapsed second instead of its
                index, which differ by a factor of ~2 on downsampled long
                activities (#1137).

        Returns:
            List of anomaly dictionaries with ``timestamp`` (elapsed seconds),
            ``index`` (sample index, for slicing the series), value and z-score.
        """
        anomalies = []
        magnitude_gate = MAGNITUDE_GATES.get(metric_name)

        for idx, value in enumerate(time_series):
            if value is None:
                continue

            mean_val = rolling_means[idx]
            std_val = rolling_stds[idx]

            if std_val == 0:
                continue

            signed_deviation = value - mean_val
            if metric_name in WORSE_IS_HIGHER and signed_deviation <= 0:
                # Improvement (better direction) is not a form anomaly (#820).
                continue
            deviation = abs(signed_deviation)
            z_score = deviation / std_val

            if z_score <= z_threshold:
                continue

            # Absolute-change gate: skip sub-threshold magnitude changes.
            if magnitude_gate is not None and deviation < magnitude_gate:
                continue

            if elapsed_s is not None and idx < len(elapsed_s):
                timestamp = int(round(elapsed_s[idx]))
            else:
                timestamp = idx

            anomalies.append(
                {
                    "timestamp": timestamp,
                    "index": idx,
                    "metric": metric_name,
                    "value": value,
                    "baseline": mean_val,
                    "z_score": z_score,
                }
            )

        return anomalies

    def _filter_sustained(
        self,
        anomalies: list[dict[str, Any]],
        min_seconds: int = MIN_SUSTAINED_SECONDS,
        adjacency_tol: int = SUSTAINED_ADJACENCY_TOLERANCE_SEC,
        sample_interval: float = 1.0,
    ) -> list[dict[str, Any]]:
        """Keep only anomalies belonging to a sustained run.

        single-metric・timestamp 昇順の anomalies を、連続フラグ秒の差が
        adjacency_tol 秒以下の run にグルーピングし、run が覆う時間
        (last - first + sample_interval) >= min_seconds の run のみ残す。
        1サンプルのスパイク・短い過渡クラスタを落とす。

        Timestamps are elapsed seconds (#1137), so each flagged sample covers
        ``sample_interval`` seconds of running: three samples of a 2 s-sampled
        activity cover 6 s, not 3 s. At 1 Hz this reduces to the historical
        ``last - first + 1`` rule.

        Args:
            anomalies: Single-metric anomaly records in ascending timestamp order.
            min_seconds: Minimum covered time for a run to be kept.
            adjacency_tol: Max timestamp gap in seconds between consecutive
                flagged samples that still counts as the same run (bridges brief
                data dropouts).
            sample_interval: Seconds covered by one sample (default: 1.0).

        Returns:
            The subset of ``anomalies`` that belong to a run covering at least
            ``min_seconds`` seconds. Order is preserved; input order is trusted.
        """
        if not anomalies:
            return []

        def _covers_min_span(run: list[dict[str, Any]]) -> bool:
            span = run[-1]["timestamp"] - run[0]["timestamp"] + sample_interval
            return bool(span >= min_seconds)

        sustained: list[dict[str, Any]] = []
        run: list[dict[str, Any]] = [anomalies[0]]

        for prev, cur in zip(anomalies, anomalies[1:], strict=False):
            if cur["timestamp"] - prev["timestamp"] <= adjacency_tol:
                run.append(cur)
            else:
                if _covers_min_span(run):
                    sustained.extend(run)
                run = [cur]

        if _covers_min_span(run):
            sustained.extend(run)

        return sustained

    def _analyze_anomaly_causes(
        self,
        anomaly: dict[str, Any],
        elevation_series: list[float | None],
        pace_series: list[float | None],
        hr_series: list[float | None],
        sustained_degradation: bool = False,
        elapsed_s: list[float] | None = None,
    ) -> tuple[str, dict[str, Any]]:
        """Analyze probable cause of anomaly using correlation analysis.

        ``fatigue`` is assigned only when the metric exhibits a *sustained*
        degradation trend across the activity (``sustained_degradation=True``).
        Isolated/sporadic point anomalies — even when accumulated HR drift is
        high — are classified as ``isolated`` (no fabricated correlation)
        instead, to avoid labelling natural late-activity HR drift as
        fatigue-driven form breakdown *and* to avoid inflating ``pace_change``
        with anomalies that have no real pace signal (#666).

        Args:
            anomaly: Anomaly dictionary with timestamp and metric info.
            elevation_series: Elevation time series.
            pace_series: Pace time series (min/km).
            hr_series: Heart rate time series.
            sustained_degradation: Whether the metric for this anomaly shows a
                persistent first-half vs second-half degradation exceeding its
                form_degradation_trigger. Required for a ``fatigue`` label.
            elapsed_s: Per-sample elapsed seconds, used to resolve the
                elevation / pace / HR windows in seconds on downsampled
                activities (#1137).

        Returns:
            Tuple of (probable_cause, cause_details).
            Probable causes: "elevation_change", "pace_change", "fatigue",
            "isolated" (no identifiable cause).
        """
        # Sample index of the anomaly: series are sliced by index, while
        # ``timestamp`` is the elapsed second (#1137). Records without an
        # ``index`` (hand-built in tests) are 1 Hz, where the two coincide.
        index = int(anomaly.get("index", anomaly["timestamp"]))

        # Calculate changes in contextual metrics
        # Elevation change (5 seconds window)
        elev_start, elev_end = _window_slice(
            elapsed_s, index, 5, 5, len(elevation_series)
        )
        elev_values = [
            e for e in elevation_series[elev_start:elev_end] if e is not None
        ]
        elevation_change = (
            max(elev_values) - min(elev_values) if len(elev_values) > 1 else 0.0
        )

        # Pace change (10 seconds window)
        pace_start, pace_end = _window_slice(elapsed_s, index, 10, 10, len(pace_series))
        pace_values = [p for p in pace_series[pace_start:pace_end] if p is not None]
        pace_change = (
            max(pace_values) - min(pace_values) if len(pace_values) > 1 else 0.0
        )

        # HR drift (calculate from start to this point)
        if elapsed_s is not None:
            # First 5 minutes of running, not the first 300 samples.
            hr_baseline_end = min(bisect.bisect_left(elapsed_s, 300.0), len(hr_series))
        else:
            hr_baseline_end = min(300, len(hr_series))
        hr_baseline = [h for h in hr_series[:hr_baseline_end] if h is not None]
        hr_current_start, hr_current_end = _window_slice(
            elapsed_s, index, 60, 0, len(hr_series)
        )
        hr_current = [
            h for h in hr_series[hr_current_start:hr_current_end] if h is not None
        ]

        hr_drift_percent = 0.0
        if len(hr_baseline) > 0 and len(hr_current) > 0:
            baseline_avg = statistics.mean(hr_baseline)
            current_avg = statistics.mean(hr_current)
            hr_drift_percent = ((current_avg - baseline_avg) / baseline_avg) * 100

        # Classify cause based on thresholds
        cause_details = {
            "elevation_change_5s": elevation_change,
            "pace_change_10s": pace_change,
            "hr_drift_percent": hr_drift_percent,
        }

        # Priority: elevation > pace > fatigue
        if elevation_change > 5.0:
            # Calculate correlation (simplified as presence of change)
            cause_details["elevation_correlation"] = min(
                0.95, 0.5 + (elevation_change / 20.0)
            )
            return "elevation_change", cause_details
        elif pace_change > 0.25:  # ~15 sec/km change
            cause_details["pace_correlation"] = min(0.95, 0.5 + (pace_change / 0.5))
            return "pace_change", cause_details
        elif abs(hr_drift_percent) > 10.0 and sustained_degradation:
            # Fatigue requires BOTH significant HR drift AND a persistent
            # degradation trend in the form metric. High HR drift alone (which
            # naturally occurs late in a run) is not sufficient.
            cause_details["hr_correlation"] = min(
                0.95, 0.5 + (abs(hr_drift_percent) / 30.0)
            )
            return "fatigue", cause_details
        else:
            # Isolated / sporadic point anomaly: no elevation, pace, or
            # sustained fatigue signal. Do not fabricate a pace correlation —
            # these were previously mis-labelled as low-confidence pace_change
            # and inflated the "ペース急変→VO増加" recommendation (#666).
            return "isolated", cause_details

    def _extract_context(
        self,
        index: int,
        metric_series: list[float | None],
        elevation_series: list[float | None],
        window: int = 30,
        elapsed_s: list[float] | None = None,
    ) -> dict[str, dict[str, float]]:
        """Extract before/after context around an anomaly sample.

        Args:
            index: Sample index of the anomaly (not its elapsed second: the two
                differ on downsampled activities, #1137).
            metric_series: Form metric time series (GCT, VO, VR).
            elevation_series: Elevation time series.
            window: Context window size in seconds (default: 30).
            elapsed_s: Per-sample elapsed seconds, used to size the window in
                seconds. Without it the 1 Hz index arithmetic is used.

        Returns:
            Dictionary with before_30s and after_30s context:
            {
                "before_30s": {"metric_avg": float, "elevation": float},
                "after_30s": {"metric_avg": float, "elevation": float}
            }
        """
        # Before window
        before_start, before_end = _window_slice(
            elapsed_s, index, window, 0, len(metric_series)
        )
        before_values = [
            v for v in metric_series[before_start:before_end] if v is not None
        ]
        before_elev = [
            e for e in elevation_series[before_start:before_end] if e is not None
        ]

        before_ctx = {
            "metric_avg": (
                statistics.mean(before_values) if len(before_values) > 0 else 0.0
            ),
            "elevation": statistics.mean(before_elev) if len(before_elev) > 0 else 0.0,
        }

        # After window
        after_start, after_end = _window_slice(
            elapsed_s, index, 0, window, len(metric_series)
        )
        after_values = [
            v for v in metric_series[after_start:after_end] if v is not None
        ]
        after_elev = [
            e for e in elevation_series[after_start:after_end] if e is not None
        ]

        after_ctx = {
            "metric_avg": (
                statistics.mean(after_values) if len(after_values) > 0 else 0.0
            ),
            "elevation": statistics.mean(after_elev) if len(after_elev) > 0 else 0.0,
        }

        return {"before_30s": before_ctx, "after_30s": after_ctx}

    def _generate_recommendations(self, anomalies: list[dict[str, Any]]) -> list[str]:
        """Delegate to the module-level :func:`generate_recommendations` (#809).

        Kept as an instance method for backward compatibility; the logic is now
        a pure module-level function so a reader can derive ``top_recommendation``
        from a single ``get_form_anomaly_details`` call without re-detecting.
        """
        return generate_recommendations(anomalies)

    def _extract_time_series(
        self,
        activity_id: int,
        metrics: list[str] | None = None,
    ) -> tuple[
        dict[str, Any], dict[str, list[float | None]], dict[str, list[float | None]]
    ]:
        """Extract time series data for form metrics and contextual metrics.

        Args:
            activity_id: Activity ID.
            metrics: List of form metric names to analyze.

        Returns:
            Tuple of:
            - metric_map: Metric descriptor map
            - form_metrics: Dict of form metric time series
            - context_metrics: Dict with elevation, pace, hr and ``elapsed_s``
              (per-sample elapsed seconds) time series
        """
        # Default metrics if not specified
        if metrics is None:
            metrics = list(FORM_DESCRIPTOR_KEYS)

        # Load activity_details.json
        activity_details = self.loader.load_activity_details(activity_id)

        # Parse metric descriptors
        metric_map = self.loader.parse_metric_descriptors(
            activity_details["metricDescriptors"]
        )

        # Extract time series for form metrics
        metrics_data = activity_details["activityDetailMetrics"]

        # Initialize storage
        form_metrics: dict[str, list[float | None]] = {m: [] for m in metrics}
        elevation_series: list[float | None] = []
        pace_series: list[float | None] = []
        hr_series: list[float | None] = []
        elapsed_series: list[float | None] = []

        # Per-sample elapsed seconds: Garmin stores long activities at one
        # sample every 2 seconds, so the sample index is not the elapsed second
        # (#1137). The duration descriptors already carry seconds (verified on
        # activity 24342314956: last sumDuration 12694 vs summary duration
        # 12694.554 s), so no unit factor is applied.
        duration_key = next(
            (key for key in DURATION_DESCRIPTOR_KEYS if key in metric_map), None
        )
        duration_idx = metric_map[duration_key]["index"] if duration_key else None

        # Extract all time series
        for sample_index, measurement in enumerate(metrics_data):
            values = measurement["metrics"]

            # Elapsed seconds
            elapsed_val: float | None = None
            if duration_idx is not None and duration_idx < len(values):
                raw_elapsed = values[duration_idx]
                if raw_elapsed is not None:
                    elapsed_val = float(raw_elapsed)
            if elapsed_val is None:
                # Missing value: hold the previous second so the series stays
                # ascending; without any duration descriptor assume 1 Hz.
                previous = elapsed_series[-1] if elapsed_series else None
                elapsed_val = (
                    float(previous)
                    if duration_idx is not None and previous is not None
                    else float(sample_index)
                )
            elapsed_series.append(elapsed_val)

            # Extract form metrics
            for metric_name in metrics:
                if metric_name in metric_map:
                    metric_info = metric_map[metric_name]
                    metric_idx = metric_info["index"]
                    if metric_idx < len(values):
                        raw_val = values[metric_idx]
                        if raw_val is not None:
                            converted_val = self.loader.apply_unit_conversion(
                                metric_info, raw_val
                            )
                            form_metrics[metric_name].append(converted_val)
                        else:
                            form_metrics[metric_name].append(None)
                    else:
                        form_metrics[metric_name].append(None)

            # Elevation
            if "directElevation" in metric_map:
                elev_idx = metric_map["directElevation"]["index"]
                elev_val = values[elev_idx] if elev_idx < len(values) else None
                if elev_val is not None:
                    elev_val = self.loader.apply_unit_conversion(
                        metric_map["directElevation"], elev_val
                    )
                elevation_series.append(elev_val)
            else:
                elevation_series.append(None)

            # Pace (from speed)
            if "directSpeed" in metric_map:
                speed_idx = metric_map["directSpeed"]["index"]
                speed_val = values[speed_idx] if speed_idx < len(values) else None
                if speed_val is not None:
                    speed_val = self.loader.apply_unit_conversion(
                        metric_map["directSpeed"], speed_val
                    )
                    # Convert m/s to min/km
                    pace_val = (1000.0 / speed_val) / 60.0 if speed_val > 0 else None
                    pace_series.append(pace_val)
                else:
                    pace_series.append(None)
            else:
                pace_series.append(None)

            # Heart rate
            if "directHeartRate" in metric_map:
                hr_idx = metric_map["directHeartRate"]["index"]
                hr_val = values[hr_idx] if hr_idx < len(values) else None
                if hr_val is not None:
                    hr_val = self.loader.apply_unit_conversion(
                        metric_map["directHeartRate"], hr_val
                    )
                hr_series.append(hr_val)
            else:
                hr_series.append(None)

        # A non-ascending duration series cannot be bisected for second-based
        # windows; fall back to the sample index in that (unobserved) case.
        if any(
            b < a
            for a, b in zip(elapsed_series, elapsed_series[1:], strict=False)
            if a is not None and b is not None
        ):
            elapsed_series = [float(i) for i in range(len(elapsed_series))]

        context_metrics: dict[str, list[float | None]] = {
            "elevation": elevation_series,
            "pace": pace_series,
            "hr": hr_series,
            # Never None: falls back to the sample index (#1137).
            "elapsed_s": elapsed_series,
        }

        return metric_map, form_metrics, context_metrics

    @staticmethod
    def _elapsed_seconds(
        context_metrics: dict[str, list[float | None]],
    ) -> list[float] | None:
        """Per-sample elapsed seconds from ``_extract_time_series`` output.

        Args:
            context_metrics: Context series dict, optionally carrying
                ``elapsed_s``.

        Returns:
            The elapsed-seconds series, or None when absent (1 Hz assumption).
        """
        raw = context_metrics.get("elapsed_s")
        if not raw:
            return None
        # Built without None entries in _extract_time_series (#1137).
        return [float(value) for value in raw if value is not None]

    def _detect_all_anomalies(
        self,
        form_metrics: dict[str, list[float | None]],
        elevation_series: list[float | None],
        pace_series: list[float | None],
        hr_series: list[float | None],
        z_threshold: float = DEFAULT_Z_THRESHOLD,
        context_window: int = 30,
        elapsed_s: list[float] | None = None,
    ) -> list[dict[str, Any]]:
        """Detect anomalies for all form metrics.

        Args:
            form_metrics: Dict of form metric time series.
            elevation_series: Elevation time series.
            pace_series: Pace time series.
            hr_series: Heart rate time series.
            z_threshold: Z-score threshold.
            context_window: Context window size in seconds.
            elapsed_s: Per-sample elapsed seconds. Drives the reported
                ``timestamp`` and every seconds-based window; without it the
                series is assumed to be 1 Hz (#1137).

        Returns:
            List of anomaly records with full details.
        """
        all_anomalies = []
        anomaly_counter = 1
        sample_interval = _median_sample_interval(elapsed_s)

        for metric_name, metric_series in form_metrics.items():
            if not metric_series:
                continue

            # Calculate rolling statistics
            rolling_means, rolling_stds = self._calculate_rolling_stats(
                metric_series, window_size=60
            )

            # Pre-compute whether this metric shows a sustained degradation
            # trend (required for a fatigue classification).
            sustained_degradation = self._has_sustained_degradation(
                metric_name, metric_series
            )

            # Detect anomalies
            raw_anomalies = self._detect_anomalies_by_zscore(
                metric_name,
                metric_series,
                rolling_means,
                rolling_stds,
                z_threshold,
                elapsed_s,
            )

            # Keep only sustained runs: transient start/finish spikes and
            # single-second outliers are not form problems (#820). raw_anomalies
            # is single-metric and timestamp-ascending, as _filter_sustained
            # requires.
            raw_anomalies = self._filter_sustained(
                raw_anomalies, sample_interval=sample_interval
            )

            # Analyze causes and add context
            for raw_anomaly in raw_anomalies:
                probable_cause, cause_details = self._analyze_anomaly_causes(
                    raw_anomaly,
                    elevation_series,
                    pace_series,
                    hr_series,
                    sustained_degradation,
                    elapsed_s,
                )

                context = self._extract_context(
                    raw_anomaly["index"],
                    metric_series,
                    elevation_series,
                    context_window,
                    elapsed_s,
                )

                anomaly_record = {
                    "anomaly_id": anomaly_counter,
                    "timestamp": raw_anomaly["timestamp"],
                    "metric": raw_anomaly["metric"],
                    "value": raw_anomaly["value"],
                    "baseline": raw_anomaly["baseline"],
                    "z_score": raw_anomaly["z_score"],
                    "probable_cause": probable_cause,
                    "cause_details": cause_details,
                    "context": context,
                }

                all_anomalies.append(anomaly_record)
                anomaly_counter += 1

        return all_anomalies

    def _generate_severity_distribution(
        self, anomalies: list[dict[str, Any]]
    ) -> dict[str, int]:
        """Generate severity distribution based on z-scores.

        Detection fires at z > 3.0, so the previous high cut (z > 3.0) labelled
        every detected anomaly "high" and the "（高 N）" badge was meaningless.
        Re-stratified against the observed z distribution (min 3.0 / median 3.34
        / max 5.24): high z > 4.5, medium 3.5 < z <= 4.5, low z <= 3.5 (#666).

        Args:
            anomalies: List of anomaly records.

        Returns:
            Dict with high/medium/low severity counts.
        """
        high = sum(1 for a in anomalies if abs(a["z_score"]) > 4.5)
        medium = sum(1 for a in anomalies if 3.5 < abs(a["z_score"]) <= 4.5)
        low = sum(1 for a in anomalies if abs(a["z_score"]) <= 3.5)

        return {"high": high, "medium": medium, "low": low}

    def _generate_temporal_clusters(
        self, anomalies: list[dict[str, Any]], cluster_window: int = 300
    ) -> list[dict[str, int]]:
        """Generate temporal clusters (5-minute windows by default).

        Args:
            anomalies: List of anomaly records.
            cluster_window: Cluster window size in seconds (default: 300 = 5min).

        Returns:
            List of cluster dicts with start, end, count.
        """
        if not anomalies:
            return []

        # Sort by timestamp
        sorted_anomalies = sorted(anomalies, key=lambda a: a["timestamp"])

        # Group into clusters
        clusters = []
        current_start = (
            sorted_anomalies[0]["timestamp"] // cluster_window
        ) * cluster_window
        current_count = 0

        for anomaly in sorted_anomalies:
            anomaly_window = (anomaly["timestamp"] // cluster_window) * cluster_window
            if anomaly_window == current_start:
                current_count += 1
            else:
                if current_count > 0:
                    clusters.append(
                        {
                            "start": current_start,
                            "end": current_start + cluster_window,
                            "count": current_count,
                        }
                    )
                current_start = anomaly_window
                current_count = 1

        # Add last cluster
        if current_count > 0:
            clusters.append(
                {
                    "start": current_start,
                    "end": current_start + cluster_window,
                    "count": current_count,
                }
            )

        return clusters

    def _max_material_cluster(self, anomalies: list[dict[str, Any]]) -> int:
        """Largest 5-minute cluster size among *material* anomalies.

        Clusters are computed over material anomalies only — those with an
        identifiable cause (elevation / pace / fatigue), i.e. ``probable_cause``
        other than ``"isolated"``. Isolated noise is excluded so a burst of
        unexplained spikes never inflates the cluster size; only a genuine
        concentration of cause-identified form movement counts (#677).

        Args:
            anomalies: List of anomaly records (each with ``probable_cause`` and
                ``timestamp``).

        Returns:
            The maximum ``count`` across material 5-minute clusters, or 0 when
            no material anomalies exist.
        """
        material = [a for a in anomalies if a.get("probable_cause") != "isolated"]
        return max(
            (c["count"] for c in self._generate_temporal_clusters(material)),
            default=0,
        )

    def _apply_anomaly_filters(
        self, anomalies: list[dict[str, Any]], filters: dict[str, Any]
    ) -> list[dict[str, Any]]:
        """Apply filters to anomaly list.

        Args:
            anomalies: List of anomaly records.
            filters: Filter criteria dict with optional keys:
                - "anomaly_ids": [int, ...] - Specific anomaly IDs
                - "time_range": (start, end) - Timestamp range
                - "metrics": [str, ...] - Metric names
                - "min_z_score": float - Minimum z-score
                - "causes": [str, ...] - Probable causes
                - "sort_by": "z_score" (|z| descending, the default) or
                  "timestamp" (ascending)
                - "limit": int - Max results, applied after sorting

        Returns:
            Filtered anomaly list.

        Raises:
            ValueError: If ``sort_by`` is not one of ``SORT_KEYS``.
        """
        filtered = anomalies.copy()

        # Filter by anomaly IDs
        if "anomaly_ids" in filters:
            ids = set(filters["anomaly_ids"])
            filtered = [a for a in filtered if a["anomaly_id"] in ids]

        # Filter by time range
        if "time_range" in filters:
            start, end = filters["time_range"]
            filtered = [a for a in filtered if start <= a["timestamp"] <= end]

        # Filter by metrics
        if "metrics" in filters:
            metrics = set(filters["metrics"])
            filtered = [a for a in filtered if a["metric"] in metrics]

        # Filter by min z-score
        if "min_z_score" in filters:
            min_z = filters["min_z_score"]
            filtered = [a for a in filtered if abs(a["z_score"]) >= min_z]

        # Filter by causes
        if "causes" in filters:
            causes = set(filters["causes"])
            filtered = [a for a in filtered if a["probable_cause"] in causes]

        # Sort, then cap: |z| descending (importance) or chronological.
        sort_by = filters.get("sort_by", "z_score")
        if sort_by == "z_score":
            filtered.sort(key=lambda a: abs(a["z_score"]), reverse=True)
        elif sort_by == "timestamp":
            filtered.sort(key=lambda a: a["timestamp"])
        else:
            raise ValueError(
                f"Unknown sort_by: {sort_by}. Accepted: {', '.join(SORT_KEYS)}"
            )

        if "limit" in filters:
            filtered = filtered[: filters["limit"]]

        return filtered

    def detect_form_anomalies_summary(
        self,
        activity_id: int,
        metrics: list[str] | None = None,
        z_threshold: float = DEFAULT_Z_THRESHOLD,
    ) -> dict[str, Any]:
        """Detect form metric anomalies and return summary only (lightweight).

        This method provides a high-level overview of detected anomalies without
        detailed context information, significantly reducing token consumption
        (~90% reduction compared to full detail API).

        Args:
            activity_id: Activity ID.
            metrics: List of metric names to analyze
                    (default: ["directGroundContactTime",
                               "directVerticalOscillation",
                               "directVerticalRatio"]).
            z_threshold: Z-score threshold for anomaly detection (default: 3.0).

        Returns:
            Dictionary with anomaly summary:
            {
                "activity_id": int,
                "anomalies_detected": int,
                "summary": {
                    "gct_anomalies": int,
                    "vo_anomalies": int,
                    "vr_anomalies": int,
                    "elevation_related": int,
                    "pace_related": int,
                    "fatigue_related": int,
                    "isolated_related": int,  # spikes with no identifiable cause
                    "severity_distribution": {
                        "high": int,    # z > 4.5
                        "medium": int,  # 3.5 < z <= 4.5
                        "low": int      # z <= 3.5
                    },
                    "temporal_clusters": [
                        {"start": int, "end": int, "count": int},
                        ...
                    ],
                    "max_material_cluster": int  # largest material-only
                        # 5-minute cluster (isolated noise excluded, #677)
                },
                "top_anomalies": [  # Top 5 most severe
                    {
                        "timestamp": int,  # elapsed seconds (#1137)
                        "metric": str,
                        "z_score": float,
                        "probable_cause": str
                    },
                    ...
                ],
                "recommendations": [str, ...]
            }

        Raises:
            ValueError: If ``metrics`` names an unknown form metric.
        """
        metrics = resolve_form_metrics(metrics)

        # Extract time series
        metric_map, form_metrics, context_metrics = self._extract_time_series(
            activity_id, metrics
        )

        # Detect all anomalies
        all_anomalies = self._detect_all_anomalies(
            form_metrics,
            context_metrics["elevation"],
            context_metrics["pace"],
            context_metrics["hr"],
            z_threshold,
            context_window=30,  # Not used in summary, but needed for full detection
            elapsed_s=self._elapsed_seconds(context_metrics),
        )

        # Generate summary statistics
        summary = {
            "gct_anomalies": sum(
                1 for a in all_anomalies if a["metric"] == "directGroundContactTime"
            ),
            "vo_anomalies": sum(
                1 for a in all_anomalies if a["metric"] == "directVerticalOscillation"
            ),
            "vr_anomalies": sum(
                1 for a in all_anomalies if a["metric"] == "directVerticalRatio"
            ),
            "elevation_related": sum(
                1 for a in all_anomalies if a["probable_cause"] == "elevation_change"
            ),
            "pace_related": sum(
                1 for a in all_anomalies if a["probable_cause"] == "pace_change"
            ),
            "fatigue_related": sum(
                1 for a in all_anomalies if a["probable_cause"] == "fatigue"
            ),
            "isolated_related": sum(
                1 for a in all_anomalies if a["probable_cause"] == "isolated"
            ),
            "severity_distribution": self._generate_severity_distribution(
                all_anomalies
            ),
            "temporal_clusters": self._generate_temporal_clusters(all_anomalies),
            # Largest material-only 5-minute cluster: lets consumers gate on a
            # genuine concentration of cause-identified form movement rather
            # than scattered isolated noise (#677). Kept alongside the existing
            # full-anomaly temporal_clusters for backward compatibility.
            "max_material_cluster": self._max_material_cluster(all_anomalies),
        }

        # Get top 5 anomalies (by z-score)
        top_anomalies = sorted(
            all_anomalies, key=lambda a: abs(a["z_score"]), reverse=True
        )[:5]
        top_anomalies_summary = [
            {
                "timestamp": a["timestamp"],
                "metric": a["metric"],
                "z_score": round(a["z_score"], 2),
                "probable_cause": a["probable_cause"],
            }
            for a in top_anomalies
        ]

        # Generate recommendations from cause-classified anomalies (#666).
        recommendations = self._generate_recommendations(all_anomalies)

        return {
            "activity_id": activity_id,
            "anomalies_detected": len(all_anomalies),
            "summary": summary,
            "top_anomalies": top_anomalies_summary,
            "recommendations": recommendations,
        }

    def get_form_anomaly_details(
        self,
        activity_id: int,
        metrics: list[str] | None = None,
        z_threshold: float = DEFAULT_Z_THRESHOLD,
        context_window: int = 30,
        filters: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Get detailed anomaly information with optional filtering.

        This method returns full anomaly details including context and cause analysis.
        Use filters to reduce token consumption by retrieving only relevant anomalies.

        Args:
            activity_id: Activity ID.
            metrics: List of metric names to analyze
                    (default: ["directGroundContactTime",
                               "directVerticalOscillation",
                               "directVerticalRatio"]).
            z_threshold: Z-score threshold for anomaly detection (default: 3.0).
            context_window: Context window size in seconds (default: 30).
            filters: Optional filters dict with keys:
                - "anomaly_ids": [int, ...] - Specific anomaly IDs
                - "time_range": (start, end) - Timestamp range in seconds
                - "metrics": [str, ...] - Metric names to include
                - "min_z_score": float - Minimum z-score threshold
                - "causes": [str, ...] - Probable causes ("elevation_change",
                                          "pace_change", "fatigue")
                - "sort_by": "z_score" (default) or "timestamp"
                - "limit": int - Max results (default: 50)

            ``metrics`` (and ``filters["metrics"]``) accept the descriptor keys
            or the short names GCT / VO / VR, case-insensitively.

        Raises:
            ValueError: If a metric name or ``sort_by`` is unknown.

        Returns:
            Dictionary with detailed anomaly information:
            {
                "activity_id": int,
                "total_anomalies": int,
                "returned_anomalies": int,
                "anomalies": [
                    {
                        "anomaly_id": int,
                        "timestamp": int,  # elapsed seconds (#1137)
                        "metric": str,
                        "value": float,
                        "baseline": float,
                        "z_score": float,
                        "probable_cause": str,
                        "cause_details": dict,
                        "context": dict
                    },
                    ...
                ]
            }

        Examples:
            # Get elevation-related anomalies only
            details = get_form_anomaly_details(
                activity_id=12345,
                filters={"causes": ["elevation_change"], "limit": 10}
            )

            # Get anomalies in specific time range (15-20 minutes)
            details = get_form_anomaly_details(
                activity_id=12345,
                filters={"time_range": (900, 1200)}
            )

            # Get severe anomalies only (z > 3.0)
            details = get_form_anomaly_details(
                activity_id=12345,
                filters={"min_z_score": 3.0}
            )
        """
        metrics = resolve_form_metrics(metrics)
        if filters is not None and "metrics" in filters:
            filters = {**filters, "metrics": resolve_form_metrics(filters["metrics"])}

        # Extract time series
        metric_map, form_metrics, context_metrics = self._extract_time_series(
            activity_id, metrics
        )

        # Detect all anomalies
        all_anomalies = self._detect_all_anomalies(
            form_metrics,
            context_metrics["elevation"],
            context_metrics["pace"],
            context_metrics["hr"],
            z_threshold,
            context_window,
            elapsed_s=self._elapsed_seconds(context_metrics),
        )

        # Apply filters if provided
        if filters is None:
            filters = {"limit": 50}  # Default limit
        elif "limit" not in filters:
            filters["limit"] = 50

        filtered_anomalies = self._apply_anomaly_filters(all_anomalies, filters)

        return {
            "activity_id": activity_id,
            "total_anomalies": len(all_anomalies),
            "returned_anomalies": len(filtered_anomalies),
            "anomalies": filtered_anomalies,
        }
