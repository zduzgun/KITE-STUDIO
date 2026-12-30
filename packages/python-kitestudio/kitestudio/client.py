# SPDX-License-Identifier: Apache-2.0
"""Protocol-first Python client wrapping `kite-cli` and the KITE Studio local HTTP/MCP daemon."""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

from .recipe import RecipeBuilder


class KiteStudioError(RuntimeError):
    """Raised when `kite-cli` or the KITE Studio HTTP daemon reports an error."""


class KiteStudioClient:
    """Thin, zero-dependency Python client for KITE Studio.

    All chemistry, docking, preparation, interaction analysis, and replay determinism run inside
    the compiled Rust core (`kite-cli` or `kite-studiod`); this client strictly speaks the
    canonical `kite-recipe-v1` and MCP tool protocol.
    """

    def __init__(
        self,
        kite_cli_path: Optional[str] = None,
        fixtures_dir: Optional[str | Path] = None,
        daemon_url: Optional[str] = None,
        bearer_token: Optional[str] = None,
        timeout_sec: float = 300.0,
    ) -> None:
        self.kite_cli_path = kite_cli_path or shutil.which("kite-cli") or "kite-cli"
        self.fixtures_dir = Path(fixtures_dir) if fixtures_dir else None
        self.daemon_url = daemon_url.rstrip("/") if daemon_url else None
        self.bearer_token = bearer_token
        self.timeout_sec = float(timeout_sec)

    def _run_cli(self, args: List[str]) -> Dict[str, Any]:
        cmd = [self.kite_cli_path, *args]
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=self.timeout_sec,
            check=False,
        )
        if proc.returncode != 0:
            raise KiteStudioError(
                f"kite-cli exited with code {proc.returncode}: {proc.stderr.strip() or proc.stdout.strip()}"
            )
        raw = proc.stdout.strip()
        if not raw:
            return {}
        try:
            return json.loads(raw)
        except json.JSONDecodeError as exc:
            raise KiteStudioError(f"kite-cli returned non-JSON output: {exc}") from exc

    def generate_conformer(
        self,
        smiles: str,
        name: Optional[str] = None,
        seed: int = 42,
        conformers: int = 5,
        out_sdf: Optional[str | Path] = None,
    ) -> Dict[str, Any]:
        args = ["smiles", str(smiles), "--seed", str(seed), "--conformers", str(conformers)]
        if name:
            args.extend(["--name", str(name)])
        if out_sdf:
            args.extend(["--out", str(out_sdf)])
        return self._run_cli(args)

    def run_script(self, script: str, complex_id: str = "2HYY") -> Dict[str, Any]:
        args = ["script", str(script), "--complex", str(complex_id)]
        if self.fixtures_dir:
            args.extend(["--fixtures", str(self.fixtures_dir)])
        return self._run_cli(args)

    def run_recipe(
        self,
        recipe: RecipeBuilder | Dict[str, Any] | str | Path,
        verify: bool = False,
        out_report: Optional[str | Path] = None,
    ) -> Dict[str, Any]:
        tmp_path: Optional[Path] = None
        if isinstance(recipe, (str, Path)):
            recipe_path = Path(recipe)
        else:
            payload = recipe.to_dict() if isinstance(recipe, RecipeBuilder) else recipe
            fd, name = tempfile.mkstemp(prefix="kite_recipe_", suffix=".json")
            tmp_path = Path(name)
            with open(fd, "w", encoding="utf-8") as fh:
                json.dump(payload, fh, sort_keys=True, indent=2)
            recipe_path = tmp_path

        try:
            args = ["recipe", str(recipe_path)]
            if verify:
                args.append("--verify")
            if self.fixtures_dir:
                args.extend(["--fixtures", str(self.fixtures_dir)])
            if out_report:
                args.extend(["--out", str(out_report)])
            return self._run_cli(args)
        finally:
            if tmp_path is not None and tmp_path.exists():
                tmp_path.unlink(missing_ok=True)

    def call_daemon_tool(self, tool_name: str, arguments: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        if not self.daemon_url:
            raise KiteStudioError("daemon_url must be configured to call live KITE Studio daemon tools")
        body = json.dumps({"tool": tool_name, "arguments": arguments or {}}).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if self.bearer_token:
            headers["Authorization"] = f"Bearer {self.bearer_token}"
        req = urllib.request.Request(
            f"{self.daemon_url}/api/agent/call",
            data=body,
            headers=headers,
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise KiteStudioError(f"Daemon HTTP {exc.code}: {detail}") from exc
