# SPDX-License-Identifier: Apache-2.0
"""Typed `kite-recipe-v1` canonical workflow builder (zero third-party dependencies)."""

from __future__ import annotations

import hashlib
import json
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
            step["grid_box"] = grid_box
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
        # `ensure_ascii=False` matches Rust `serde_json::to_string` UTF-8 canonicalization.
        return json.dumps(self.to_dict(), sort_keys=True, separators=(",", ":"), ensure_ascii=False)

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
