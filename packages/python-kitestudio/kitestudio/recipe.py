# SPDX-License-Identifier: Apache-2.0
"""Typed `kite-recipe-v1` canonical workflow builder (zero third-party dependencies)."""

from __future__ import annotations

import hashlib
import json
import math
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List, Optional

KITE_RECIPE_SCHEMA_VERSION = "kite-recipe-v1"

# Exact mirror of Rust `kite_proto::PrepConfig::default()` for canonical default pruning.
_DEFAULT_PREP_CONFIG: Dict[str, Any] = {
    "water_retention": "strip_bulk",
    "cofactor_retention": "retain_all",
    "metal_retention": "retain_and_coordinate",
    "protonation_mode": "physiological_ph74",
    "flexible_side_chains": {
        "mode": "rigid",
        "residues": [],
        "max_residues": 4,
    },
    "ligand": {
        "strip_explicit_h": True,
        "assign_partial_charges": True,
        "allow_torsion_sampling": True,
        "coordinate_mode": "preserve_original",
        "allow_lossy_stereo_h_strip": False,
    },
}


def _format_canonical_float(val: float) -> str:
    """Formats IEEE-754 float identically to Rust `kite_proto::recipe::format_canonical_f64`."""
    if not math.isfinite(val):
        raise ValueError(f"Non-finite float not allowed in canonical kite-recipe-v1: {val!r}")
    if val == 0.0:
        return "0.0"
    sign = "-" if math.copysign(1.0, val) < 0 else ""
    d = Decimal(repr(abs(val))).normalize()
    tup = d.as_tuple()
    sig = "".join(str(x) for x in tup.digits).rstrip("0")
    if not sig:
        return "0.0"
    trailing_stripped = len(tup.digits) - len(sig)
    exp10 = int(tup.exponent) + trailing_stripped
    lead_exp = exp10 + len(sig) - 1
    if -6 <= lead_exp < 15:
        int_digits = lead_exp + 1
        if int_digits <= 0:
            return f"{sign}0.{'0' * (-int_digits)}{sig}"
        if int_digits >= len(sig):
            return f"{sign}{sig}{'0' * (int_digits - len(sig))}.0"
        return f"{sign}{sig[:int_digits]}.{sig[int_digits:]}"
    if len(sig) == 1:
        return f"{sign}{sig}e{lead_exp}"
    return f"{sign}{sig[0]}.{sig[1:]}e{lead_exp}"


def _write_canonical_json(obj: Any) -> str:
    if obj is None:
        return "null"
    if isinstance(obj, bool):
        return "true" if obj else "false"
    if isinstance(obj, int):
        return str(obj)
    if isinstance(obj, float):
        return _format_canonical_float(obj)
    if isinstance(obj, str):
        return json.dumps(obj, ensure_ascii=False)
    if isinstance(obj, (list, tuple)):
        return "[" + ",".join(_write_canonical_json(x) for x in obj) + "]"
    if isinstance(obj, dict):
        items = sorted(obj.items(), key=lambda kv: str(kv[0]))
        return "{" + ",".join(
            f"{json.dumps(str(k), ensure_ascii=False)}:{_write_canonical_json(v)}" for k, v in items
        ) + "}"
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _normalize_grid_box(grid_box: Dict[str, Any]) -> Dict[str, Any]:
    """Normalizes explicit `grid_box` matching Rust `kite_proto::RecipeGridBox` typed defaults & binary64 floats."""
    center = grid_box.get("center")
    size = grid_box.get("size")
    if not (isinstance(center, (list, tuple)) and len(center) == 3):
        raise ValueError("grid_box.center must be a 3-element sequence")
    if not (isinstance(size, (list, tuple)) and len(size) == 3):
        raise ValueError("grid_box.size must be a 3-element sequence")
    pad = grid_box.get("padding_angstrom", 4.0)
    return {
        "center": [float(center[0]), float(center[1]), float(center[2])],
        "size": [float(size[0]), float(size[1]), float(size[2])],
        "padding_angstrom": float(4.0 if pad is None else pad),
    }


def _prune_default_fields(value: Any, default_val: Any) -> Any:
    if isinstance(value, dict) and isinstance(default_val, dict):
        pruned: Dict[str, Any] = {}
        for k, v in value.items():
            if k in default_val:
                sub = _prune_default_fields(v, default_val[k])
                if sub == default_val[k]:
                    continue
                if isinstance(sub, dict) and not sub and isinstance(default_val[k], dict):
                    continue
                pruned[k] = sub
            else:
                if (isinstance(v, list) and not v) or (isinstance(v, dict) and not v):
                    continue
                pruned[k] = v
        return pruned
    return value


class RecipeBuilder:
    """Fluently builds a canonical, self-contained `kite-recipe-v1` JSON workflow."""

    def __init__(self, name: str, seed: int = 42, description: Optional[str] = None) -> None:
        self.name = str(name)
        self.seed = int(seed)
        self.description = description
        self.input_digests: Dict[str, str] = {}
        self.variables: Dict[str, str] = {}
        self.steps: List[Dict[str, Any]] = []

    def add_input_digest(self, key: str, sha256_hex: str) -> "RecipeBuilder":
        self.input_digests[str(key)] = str(sha256_hex).lower()
        return self

    def load_structure(
        self, complex_id: str, expected_sha256: Optional[str] = None
    ) -> "RecipeBuilder":
        step: Dict[str, Any] = {"op": "load_structure", "complex_id": str(complex_id)}
        if expected_sha256:
            step["expected_sha256"] = str(expected_sha256).lower()
        self.steps.append(step)
        return self

    def prep_receptor(
        self, complex_id: str, prep: Optional[Dict[str, Any]] = None
    ) -> "RecipeBuilder":
        step: Dict[str, Any] = {"op": "prep_receptor", "complex_id": str(complex_id)}
        if prep is not None:
            pruned = _prune_default_fields(prep, _DEFAULT_PREP_CONFIG)
            if isinstance(pruned, dict) and pruned:
                step["prep"] = pruned
        self.steps.append(step)
        return self

    def generate_conformer(
        self,
        smiles: str,
        name: Optional[str] = None,
        conformers: int = 5,
        seed: Optional[int] = None,
    ) -> "RecipeBuilder":
        step: Dict[str, Any] = {
            "op": "generate_conformer",
            "smiles": str(smiles),
            "conformers": int(conformers),
            "seed": self.seed if seed is None else int(seed),
        }
        if name is not None:
            step["name"] = str(name)
        self.steps.append(step)
        return self

    def set_box(
        self,
        complex_id: str,
        mode: str = "auto",
        padding_angstrom: float = 4.0,
        grid_box: Optional[Dict[str, Any]] = None,
    ) -> "RecipeBuilder":
        step: Dict[str, Any] = {
            "op": "set_box",
            "complex_id": str(complex_id),
            "mode": str(mode),
            "padding_angstrom": float(padding_angstrom),
        }
        if grid_box is not None:
            step["grid_box"] = _normalize_grid_box(grid_box)
        self.steps.append(step)
        return self

    def dock(
        self,
        complex_id: str,
        ligand_id: Optional[str] = None,
        pipeline: str = "vina",
        exhaustiveness: int = 8,
        num_modes: int = 9,
        seed: Optional[int] = None,
    ) -> "RecipeBuilder":
        step: Dict[str, Any] = {
            "op": "dock",
            "complex_id": str(complex_id),
            "pipeline": str(pipeline),
            "exhaustiveness": int(exhaustiveness),
            "num_modes": int(num_modes),
            "seed": self.seed if seed is None else int(seed),
        }
        if ligand_id is not None:
            step["ligand_id"] = str(ligand_id)
        self.steps.append(step)
        return self

    def water_sensitivity(
        self,
        complex_id: str,
        water_ids: Optional[List[str]] = None,
        seed: Optional[int] = None,
    ) -> "RecipeBuilder":
        self.steps.append(
            {
                "op": "water_sensitivity",
                "complex_id": str(complex_id),
                "water_ids": list(water_ids or []),
                "seed": self.seed if seed is None else int(seed),
            }
        )
        return self

    def analyze_interactions(self, complex_id: str) -> "RecipeBuilder":
        self.steps.append({"op": "analyze_interactions", "complex_id": str(complex_id)})
        return self

    def run_script(self, script: str, complex_id: Optional[str] = None) -> "RecipeBuilder":
        step: Dict[str, Any] = {"op": "run_script", "script": str(script)}
        if complex_id is not None:
            step["complex_id"] = str(complex_id)
        self.steps.append(step)
        return self

    def export(self, kind: str, output_name: Optional[str] = None) -> "RecipeBuilder":
        step: Dict[str, Any] = {"op": "export", "kind": str(kind)}
        if output_name is not None:
            step["output_name"] = str(output_name)
        self.steps.append(step)
        return self

    def to_dict(self) -> Dict[str, Any]:
        doc: Dict[str, Any] = {
            "schema_version": KITE_RECIPE_SCHEMA_VERSION,
            "name": self.name,
            "seed": self.seed,
            "input_digests": dict(sorted(self.input_digests.items())),
            "variables": dict(sorted(self.variables.items())),
            "steps": list(self.steps),
        }
        if self.description is not None:
            doc["description"] = self.description
        return doc

    def to_canonical_json(self) -> str:
        # Matches Rust `kite_proto::KiteRecipeV1::canonical_json_string` across UTF-8, sorted keys,
        # default-pruned prep, normalized GridBox floats/defaults, and canonical float formatting.
        return _write_canonical_json(self.to_dict())

    def sha256(self) -> str:
        return hashlib.sha256(self.to_canonical_json().encode("utf-8")).hexdigest()

    def write_json(self, path: str | Path) -> Path:
        out = Path(path)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(
            json.dumps(self.to_dict(), indent=2, sort_keys=True, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        return out
