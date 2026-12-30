# `kitestudio` — Official Protocol-First Python Client for KITE Studio

Zero-dependency Python wrapper around `kite-cli` and the KITE Studio local HTTP/MCP daemon, with a typed `RecipeBuilder` emitting canonical `kite-recipe-v1` JSON workflows.

```python
from kitestudio import KiteStudioClient, RecipeBuilder

recipe = (
    RecipeBuilder("abl1_audit", seed=42)
    .load_structure("2HYY")
    .prep_receptor("2HYY")
    .set_box("2HYY", mode="auto", padding_angstrom=4.0)
    .analyze_interactions("2HYY")
)
client = KiteStudioClient(fixtures_dir="fixtures")
report = client.run_recipe(recipe, verify=True)
print(report["all_ok"], report["recipe_sha256"])
```
