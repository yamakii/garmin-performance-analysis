"""Deterministic race-time prediction (no I/O).

Blends two independent fitness signals into a single confidence-tagged
race-time prediction per distance:

- **VDOT**: :meth:`VDOTCalculator.predict_race_time` from the athlete's current
  Daniels VDOT (Garmin-derived, tends optimistic).
- **Objective fitness curve**: the best-effort performance VDOT extracted from
  real splits per distance bucket (2/5/10/21km, see ``objective_fitness``),
  which is non-optimistic but only covers the distances actually run. The curve
  is a rolling max, so only its latest point is the current fitness; the bucket
  that set it decides which targets are extrapolated.

For a target distance the two predicted times are blended
(``curve 0.6 / vdot 0.4``) and tagged with a confidence:

- both sources present and within ``AGREEMENT_THRESHOLD`` (3%) -> ``"high"``
- both present but diverging -> ``"medium"``
- only one source (VDOT-only, or curve-only) -> ``"low"``
- the curve bucket is not near the target (e.g. half/full extrapolated from 10km)
  downgrades the confidence one level (``high`` -> ``medium`` -> ``low``)

Pure function, no DB/IO; the reader wires DuckDB-derived inputs in.
"""

from __future__ import annotations

from typing import Any

from garmin_mcp.fitness.vdot import VDOTCalculator

# Blend weights: the objective curve (real splits) outweighs the optimistic
# VDOT estimate, but VDOT still contributes (Issue #716).
CURVE_WEIGHT = 0.6
VDOT_WEIGHT = 0.4

# Relative gap between the two predicted times below which the sources are said
# to "agree" (confidence high).
AGREEMENT_THRESHOLD = 0.03

# A curve bucket is treated as a direct match (not extrapolated) when it is
# within this relative distance of the target. 5km/10km/half targets hit their
# own bucket when it set the latest point; every other target is extrapolated.
BUCKET_MATCH_TOLERANCE = 0.15

# Standard race distances (km) -> readiness output keys (mirrors race.py).
_DISTANCE_KEYS: dict[float, str] = {
    5.0: "race_5k",
    10.0: "race_10k",
    21.0975: "half",
    42.195: "full",
}

_DEFAULT_DISTANCES_KM: tuple[float, ...] = (5.0, 10.0, 21.0975, 42.195)

_CONFIDENCE_DOWNGRADE: dict[str, str] = {
    "high": "medium",
    "medium": "low",
    "low": "low",
}


def predict_race_times(
    current_vdot: float | None,
    fitness_curve: dict[str, Any] | None,
    distances_km: tuple[float, ...] = _DEFAULT_DISTANCES_KM,
) -> dict[str, Any]:
    """Blend VDOT and objective-curve race-time predictions per distance.

    Args:
        current_vdot: Current Daniels VDOT, or ``None`` when unavailable.
        fitness_curve: ``FitnessCurveReader.get_objective_fitness_curve``'s
            return value (the latest point of its ``objective_curve`` is the
            objective VDOT), or ``None``.
        distances_km: Race distances to predict (default 5k/10k/half/full).

    Returns:
        When both sources are missing: ``{"insufficient_data": True}`` (matches
        the ``derivations.py`` convention). Otherwise a dict keyed by
        ``race_5k`` / ``race_10k`` / ``half`` / ``full`` (or ``race_{d}k`` for
        non-standard distances), each mapping to::

            {"predicted_seconds": int,
             "confidence": "high" | "medium" | "low",
             "sources": ["vdot"] | ["curve"] | ["vdot", "curve"]}
    """
    curve_point = _latest_curve_point(fitness_curve)

    if current_vdot is None and curve_point is None:
        return {"insufficient_data": True}

    return {
        _distance_key(distance_km): _predict_one(current_vdot, curve_point, distance_km)
        for distance_km in distances_km
    }


def _distance_key(distance_km: float) -> str:
    """Map a distance (km) to its readiness output key."""
    for standard, key in _DISTANCE_KEYS.items():
        if abs(distance_km - standard) < 1e-6:
            return key
    return f"race_{distance_km:g}k"


def _latest_curve_point(
    fitness_curve: dict[str, Any] | None,
) -> tuple[float, float] | None:
    """The curve's latest ``(source_distance_km, vdot)``, or None when empty.

    ``objective_curve`` is an ascending rolling max, so its last point is the
    current objective VDOT. Earlier points set by other buckets are not kept: a
    newer point replaced them because it was higher, or because they aged out.
    """
    if not fitness_curve:
        return None
    for point in reversed(fitness_curve.get("objective_curve") or []):
        dist = point.get("source_distance_km")
        vdot = point.get("vdot")
        if dist is not None and vdot is not None:
            return float(dist), float(vdot)
    return None


def _curve_prediction(
    curve_point: tuple[float, float] | None, distance_km: float
) -> tuple[int, bool] | None:
    """Predicted seconds from the latest curve point + whether extrapolated.

    Returns ``None`` when the curve has no points. ``extrapolated`` is True when
    the bucket that set the point is not within ``BUCKET_MATCH_TOLERANCE`` of
    the target distance (e.g. predicting the full from the 21km bucket).
    """
    if curve_point is None:
        return None
    source_km, objective_vdot = curve_point
    extrapolated = abs(source_km - distance_km) / distance_km > BUCKET_MATCH_TOLERANCE
    predicted = VDOTCalculator.predict_race_time(objective_vdot, distance_km)
    return predicted, extrapolated


def _predict_one(
    current_vdot: float | None,
    curve_point: tuple[float, float] | None,
    distance_km: float,
) -> dict[str, Any]:
    """Blend the two sources for a single distance (see module docstring)."""
    vdot_seconds = (
        VDOTCalculator.predict_race_time(current_vdot, distance_km)
        if current_vdot is not None
        else None
    )
    curve_pred = _curve_prediction(curve_point, distance_km)

    if vdot_seconds is not None and curve_pred is not None:
        curve_seconds, extrapolated = curve_pred
        blended = round(CURVE_WEIGHT * curve_seconds + VDOT_WEIGHT * vdot_seconds)
        divergence = abs(curve_seconds - vdot_seconds) / vdot_seconds
        confidence = "high" if divergence < AGREEMENT_THRESHOLD else "medium"
        if extrapolated:
            confidence = _CONFIDENCE_DOWNGRADE[confidence]
        return {
            "predicted_seconds": int(blended),
            "confidence": confidence,
            "sources": ["vdot", "curve"],
        }

    if vdot_seconds is not None:
        return {
            "predicted_seconds": int(vdot_seconds),
            "confidence": "low",
            "sources": ["vdot"],
        }

    # curve-only (current_vdot is None but a curve point exists)
    assert curve_pred is not None
    curve_seconds, _extrapolated = curve_pred
    return {
        "predicted_seconds": int(curve_seconds),
        "confidence": "low",
        "sources": ["curve"],
    }
