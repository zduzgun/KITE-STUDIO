#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Physical Linux desktop acceptance helper for KITE Studio (v1.0.0-beta.4 -> v1.0.0 GA).
#
# Usage:
#   bash scripts/verify_linux_desktop.sh --artifacts-dir ~/Downloads
#   bash scripts/verify_linux_desktop.sh --live-bridge
#   bash scripts/verify_linux_desktop.sh --artifacts-dir ~/Downloads --live-bridge

set -euo pipefail

ARTIFACTS_DIR=""
RUN_LIVE_BRIDGE=0
KITE_CLI="${KITE_CLI:-kite-cli}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --artifacts-dir)
      ARTIFACTS_DIR="${2:-}"
      shift 2
      ;;
    --live-bridge)
      RUN_LIVE_BRIDGE=1
      shift
      ;;
    --kite-cli)
      KITE_CLI="${2:-kite-cli}"
      shift 2
      ;;
    -h|--help)
      sed -n '2,10p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

echo "=== KITE Studio Linux Physical Acceptance ==="
echo "Date:    $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
echo "OS:      $(uname -srmo)"
if [[ -r /etc/os-release ]]; then
  # shellcheck disable=SC1091
  source /etc/os-release
  echo "Distro:  ${PRETTY_NAME:-unknown}"
fi
echo "Session: ${XDG_SESSION_TYPE:-unknown} (DISPLAY=${DISPLAY:-unset}, WAYLAND_DISPLAY=${WAYLAND_DISPLAY:-unset})"

if command -v glxinfo >/dev/null 2>&1; then
  echo "OpenGL:  $(glxinfo -B 2>/dev/null | grep -E 'OpenGL renderer|OpenGL version' | tr '\n' ' ' || true)"
fi
if command -v vulkaninfo >/dev/null 2>&1; then
  echo "Vulkan:  $(vulkaninfo --summary 2>/dev/null | grep -E 'deviceName|driverName' | head -n 4 | tr '\n' ' ' || true)"
fi
if command -v pkg-config >/dev/null 2>&1 && pkg-config --exists webkit2gtk-4.1; then
  echo "WebKit:  webkit2gtk-4.1 $(pkg-config --modversion webkit2gtk-4.1)"
elif command -v dpkg-query >/dev/null 2>&1; then
  echo "WebKit:  $(dpkg-query -W -f='${Package} ${Version}\n' 'libwebkit2gtk-4.1*' 2>/dev/null | head -n 2 | tr '\n' ' ' || true)"
elif command -v rpm >/dev/null 2>&1; then
  echo "WebKit:  $(rpm -qa 'webkit2gtk4.1*' 2>/dev/null | head -n 2 | tr '\n' ' ' || true)"
fi

if [[ -n "$ARTIFACTS_DIR" ]]; then
  echo ""
  echo "--- [1/2] Verifying downloaded Linux release checksums ---"
  if [[ ! -f "$ARTIFACTS_DIR/SHA256SUMS.txt" ]]; then
    echo "ERROR: $ARTIFACTS_DIR/SHA256SUMS.txt not found." >&2
    exit 1
  fi
  (
    cd "$ARTIFACTS_DIR"
    checked=0
    while read -r expected file; do
      [[ -z "${expected:-}" || -z "${file:-}" ]] && continue
      if [[ -f "$file" ]]; then
        printf '%s  %s\n' "$expected" "$file" | sha256sum -c -
        checked=$((checked + 1))
      fi
    done < SHA256SUMS.txt
    if [[ "$checked" -eq 0 ]]; then
      echo "ERROR: No files listed in SHA256SUMS.txt were present in $ARTIFACTS_DIR." >&2
      exit 1
    fi
    echo "[PASS] Verified $checked release artifact(s) against SHA256SUMS.txt."
  )
fi

if [[ "$RUN_LIVE_BRIDGE" -eq 1 ]]; then
  echo ""
  echo "--- [2/2] Running live AI Bridge smoke checks ---"
  if ! command -v "$KITE_CLI" >/dev/null 2>&1; then
    echo "ERROR: '$KITE_CLI' not found in PATH. Build with 'cargo build -p kite-cli --release' or pass --kite-cli <path>." >&2
    exit 1
  fi
  if ! command -v python3 >/dev/null 2>&1; then
    echo "ERROR: python3 is required to parse JSON responses." >&2
    exit 1
  fi

  status_json="$("$KITE_CLI" ctl --session live status)"
  python3 - "$status_json" <<'PY'
import json, sys
st = json.loads(sys.argv[1])
assert st.get("ui_connected") is True, f"Expected ui_connected=true, got: {st}"
caps = st.get("capabilities") or {}
assert caps.get("vina") is True, f"Expected bundled Vina available, got: {caps}"
print(f"[PASS] kite_status: version={st.get('version')}, ui_connected=true, vina=true")
PY

  echo "Loading 3HTB builtin structure and configuring auto grid box..."
  "$KITE_CLI" ctl --session live call kite_load_structure --json '{"fixture_id":"3HTB"}' >/dev/null
  "$KITE_CLI" ctl --session live call kite_set_box --json '{"complex_id":"3HTB","mode":"auto","padding_angstrom":4.0}' >/dev/null

  echo "Running 3HTB AutoDock Vina v1.2.7 redocking..."
  dock_json="$("$KITE_CLI" ctl --session live call kite_dock --json '{"complex_id":"3HTB","pipeline":"vina","scoring":"vina","exhaustiveness":8,"seed":42,"wait_secs":25}')"
  python3 - "$dock_json" <<'PY'
import json, sys
res = json.loads(sys.argv[1])
poses = res.get("top_poses") or res.get("poses") or []
assert len(poses) > 0, f"Expected >=1 pose, got: {res}"
top = poses[0]
rmsd = top.get("crystal_rmsd_angstrom")
if rmsd is None:
    rmsd = res.get("best_crystal_rmsd_angstrom")
aff = top.get("affinity_kcal")
assert rmsd is not None and float(rmsd) < 1.5, f"Unexpected 3HTB redock RMSD: {rmsd}"
print(f"[PASS] 3HTB Vina redock: affinity={aff} kcal/mol, crystal_rmsd={rmsd} A")
PY

  echo "Checking fail-closed kite_render parameter validation..."
  if "$KITE_CLI" ctl --session live call kite_render --json '{"engine":"workbench_capture"}' >/dev/null 2>&1; then
    echo "ERROR: kite_render accepted invalid parameter 'engine' instead of failing closed." >&2
    exit 1
  fi
  echo "[PASS] kite_render rejected unknown parameter 'engine' (fail-closed)."

  echo "Capturing live workbench PNG..."
  cap_json="$("$KITE_CLI" ctl --session live call kite_render --json '{"backend":"workbench_capture","name":"linux_acceptance_wb"}')"
  python3 - "$cap_json" <<'PY'
import json, os, sys
res = json.loads(sys.argv[1])
art = res.get("artifact") or {}
p = art.get("path")
assert p and os.path.isfile(p), f"Missing rendered artifact: {res}"
size = os.path.getsize(p)
assert size > 10000, f"Captured PNG suspiciously small ({size} bytes): {p}"
with open(p, "rb") as f:
    sig = f.read(8)
assert sig == b"\x89PNG\r\n\x1a\n", f"Invalid PNG header in {p}"
print(f"[PASS] workbench_capture PNG: {p} ({size} bytes)")
PY

  echo "Saving and cryptographically verifying .kiteproj integrity..."
  proj_json="$("$KITE_CLI" ctl --session live call kite_project_save --json '{"name":"linux_acceptance_bundle"}')"
  proj_path="$(python3 - "$proj_json" <<'PY'
import json, sys
res = json.loads(sys.argv[1])
art = res.get("artifact") or {}
p = art.get("path")
assert p, f"Missing saved project path: {res}"
print(p)
PY
)"
  inspect_arg="$(python3 - "$proj_path" <<'PY'
import json, sys
print(json.dumps({"path": sys.argv[1]}))
PY
)"
  inspect_json="$("$KITE_CLI" ctl --session live call kite_project_inspect --json "$inspect_arg")"
  python3 - "$proj_json" "$inspect_json" <<'PY'
import json, sys
saved = json.loads(sys.argv[1])
insp = json.loads(sys.argv[2])
integ = insp.get("integrity") or {}
assert integ.get("verified") is True, f".kiteproj integrity verification failed: {insp}"
assert integ.get("manifest_sha256_ok") is True, f".kiteproj manifest SHA-256 mismatch: {insp}"
assert not (integ.get("tampered_blobs") or []), f".kiteproj reported tampered blobs: {insp}"
art = saved.get("artifact") or {}
print(f"[PASS] kite_project_save + inspect: {art.get('path')} (verified=true, blobs={integ.get('verified_blob_count')}, sha256={art.get('sha256','')[:12]}...)")
PY
fi

if [[ -z "$ARTIFACTS_DIR" && "$RUN_LIVE_BRIDGE" -eq 0 ]]; then
  echo ""
  echo "Environment printed. Re-run with --artifacts-dir <dir> and/or --live-bridge."
fi
echo ""
echo "[DONE] Linux acceptance script completed."
