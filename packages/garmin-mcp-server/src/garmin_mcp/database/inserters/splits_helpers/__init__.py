"""
Splits helper classes for split metric calculations.

This package contains specialized helpers extracted from splits.py:
- TerrainClassifier: Terrain classification from elevation data
- PhaseMapper: Intensity type to phase mapping and estimation
- SplitsExtractor: Raw splits.json data extraction
"""

from garmin_mcp.database.inserters.splits_helpers.extractor import SplitsExtractor
from garmin_mcp.database.inserters.splits_helpers.phase_mapping import PhaseMapper
from garmin_mcp.database.inserters.splits_helpers.terrain import TerrainClassifier

__all__ = [
    "TerrainClassifier",
    "PhaseMapper",
    "SplitsExtractor",
]
