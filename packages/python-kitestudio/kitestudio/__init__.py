# SPDX-License-Identifier: Apache-2.0
"""Official protocol-first Python client for KITE Studio (`kite-recipe-v1` & `kite-cli`)."""

from .client import KiteStudioClient, KiteStudioError
from .recipe import KITE_RECIPE_SCHEMA_VERSION, RecipeBuilder

__all__ = [
    "KITE_RECIPE_SCHEMA_VERSION",
    "KiteStudioClient",
    "KiteStudioError",
    "RecipeBuilder",
]
__version__ = "1.0.0rc1"
