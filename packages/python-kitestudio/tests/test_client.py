# SPDX-License-Identifier: Apache-2.0
"""Unit and live-CLI integration tests for the official `kitestudio` Python client."""

import os
import sys
import unittest
from pathlib import Path

PKG_ROOT = Path(__file__).resolve().parents[1]
if str(PKG_ROOT) not in sys.path:
    sys.path.insert(0, str(PKG_ROOT))

from kitestudio import KITE_RECIPE_SCHEMA_VERSION, KiteStudioClient, RecipeBuilder


class TestKiteStudioPythonClient(unittest.TestCase):
    def test_recipe_builder_canonical_hash_is_deterministic(self) -> None:
        r1 = (
            RecipeBuilder("abl1_imatinib_audit", seed=42)
            .load_structure("2HYY")
            .prep_receptor("2HYY")
            .set_box("2HYY", mode="auto", padding_angstrom=4.0)
            .analyze_interactions("2HYY")
            .generate_conformer("CC(=O)Oc1ccccc1C(=O)O", name="aspirin", conformers=3)
        )
        r2 = (
            RecipeBuilder("abl1_imatinib_audit", seed=42)
            .load_structure("2HYY")
            .prep_receptor("2HYY")
            .set_box("2HYY", mode="auto", padding_angstrom=4.0)
            .analyze_interactions("2HYY")
            .generate_conformer("CC(=O)Oc1ccccc1C(=O)O", name="aspirin", conformers=3)
        )
        self.assertEqual(r1.to_dict()["schema_version"], KITE_RECIPE_SCHEMA_VERSION)
        self.assertEqual(r1.to_canonical_json(), r2.to_canonical_json())
        self.assertEqual(r1.sha256(), r2.sha256())
        self.assertEqual(len(r1.sha256()), 64)

    def test_live_kite_cli_recipe_and_smiles_if_built(self) -> None:
        cli_bin = os.environ.get("KITE_CLI_BIN")
        if not cli_bin or not Path(cli_bin).is_file():
            self.skipTest("KITE_CLI_BIN not provided")
        fixtures = PKG_ROOT.parent.parent / "fixtures"
        client = KiteStudioClient(kite_cli_path=cli_bin, fixtures_dir=fixtures)

        conf = client.generate_conformer("CC(=O)Oc1ccccc1C(=O)O", name="aspirin_py", conformers=2, seed=42)
        self.assertEqual(conf["name"], "aspirin_py")
        self.assertEqual(conf["heavy_atom_count"], 13)

        recipe = (
            RecipeBuilder("python_live_verify", seed=42)
            .load_structure("2HYY")
            .prep_receptor("2HYY")
            .set_box("2HYY", mode="auto", padding_angstrom=4.0)
            .analyze_interactions("2HYY")
            .run_script("select protein and chain A", complex_id="2HYY")
        )
        rep = client.run_recipe(recipe, verify=True)
        self.assertTrue(rep["all_ok"])
        self.assertEqual(rep["steps_succeeded"], 5)
        # Cross-language golden vector parity: Python RecipeBuilder.sha256() MUST match Rust kite-cli!
        self.assertEqual(recipe.sha256(), rep["recipe_sha256"])

        # Additional canonicalization edge-case golden vectors:
        # 1) explicit empty dict `prep={}`, 2) non-default `prep` override,
        # 3) Unicode name `Δ_abl1_αβ`, 4) decimal `padding_angstrom=3.7`, 5) strict `interactions_json` export,
        # 6) high-precision binary64 nested `grid_box` coordinates, negative coords, and explicit nested padding.
        edge_cases = [
            RecipeBuilder("prep_empty_dict_parity", seed=42)
            .load_structure("2HYY")
            .prep_receptor("2HYY", {}),
            RecipeBuilder("prep_override_parity", seed=42)
            .load_structure("2HYY")
            .prep_receptor("2HYY", {"water_retention": "retain_all"}),
            RecipeBuilder("Δ_abl1_αβ_unicode_parity", seed=42)
            .load_structure("2HYY")
            .set_box("2HYY", mode="auto", padding_angstrom=3.7)
            .analyze_interactions("2HYY")
            .export("interactions_json", output_name="abl1_ifp.json"),
            RecipeBuilder("explicit_box_int_parity", seed=42)
            .load_structure("2HYY")
            .set_box("2HYY", mode="manual", grid_box={"center": [10, 20, 30], "size": [20, 20, 20]}),
            RecipeBuilder("explicit_box_float_omitted_pad", seed=42)
            .load_structure("2HYY")
            .set_box("2HYY", mode="manual", grid_box={"center": [1.5, -2.25, 3.75], "size": [18.5, 19.0, 21.25]}),
            RecipeBuilder("explicit_box_high_precision_7dec", seed=42)
            .load_structure("2HYY")
            .set_box(
                "2HYY",
                mode="manual",
                grid_box={"center": [12.1234567, 2.1, 3.1], "size": [20.0, 20.0, 20.0]},
            ),
            RecipeBuilder("explicit_box_high_precision_9dec_neg_pad", seed=42)
            .load_structure("2HYY")
            .set_box(
                "2HYY",
                mode="manual",
                grid_box={
                    "center": [-9.123456789, 2.1, -3.141592653],
                    "size": [18.1234567, 19.5, 22.25],
                    "padding_angstrom": 5.25,
                },
            ),
            RecipeBuilder("tiny_padding_scientific_parity", seed=42)
            .load_structure("2HYY")
            .set_box("2HYY", mode="auto", padding_angstrom=0.00001),
            RecipeBuilder("ultratiny_padding_exp_parity", seed=42)
            .load_structure("2HYY")
            .set_box("2HYY", mode="auto", padding_angstrom=1e-7),
        ]
        for idx, rc in enumerate(edge_cases):
            edge_rep = client.run_recipe(rc, verify=True)
            self.assertTrue(edge_rep["all_ok"], f"edge case {idx} failed: {edge_rep}")
            self.assertEqual(
                rc.sha256(),
                edge_rep["recipe_sha256"],
                f"Python vs Rust canonical SHA-256 mismatch on edge case {idx} ({rc.name})",
            )


if __name__ == "__main__":
    unittest.main()
