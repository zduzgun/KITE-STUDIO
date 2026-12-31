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
      if [[ $# -lt 2 || -z "${2:-}" || "${2:-}" == --* ]]; then
        echo "ERROR: --artifacts-dir requires a non-empty directory path." >&2
        exit 2
      fi
      ARTIFACTS_DIR="$2"
      shift 2
      ;;
    --live-bridge)
      RUN_LIVE_BRIDGE=1
      shift
      ;;
    --kite-cli)
      if [[ $# -lt 2 || -z "${2:-}" || "${2:-}" == --* ]]; then
        echo "ERROR: --kite-cli requires a non-empty executable path." >&2
        exit 2
      fi
      KITE_CLI="$2"
      shift 2
      ;;
    -h|--help)
      sed -n '2,8p' "$0"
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
    CDPATH= cd -- "$ARTIFACTS_DIR"
    checked=0
    linux_checked=0
    manifest_files=()
    while read -r expected file || [[ -n "${expected:-}" ]]; do
      [[ -z "${expected:-}" || -z "${file:-}" ]] && continue
      if [[ "$file" == */* || "$file" == *".."* ]]; then
        echo "ERROR: Non-basename path in SHA256SUMS.txt rejected: $file" >&2
        exit 1
      fi
      manifest_files+=("$file")
      if [[ -f "$file" ]]; then
        printf '%s  %s\n' "$expected" "$file" | sha256sum -c -
        checked=$((checked + 1))
        case "$file" in
          *.AppImage|*.deb|*.rpm)
            linux_checked=$((linux_checked + 1))
            ;;
        esac
      fi
    done < SHA256SUMS.txt
    # Reject any local Linux installer artifact (including dot-prefixed hidden files) in ARTIFACTS_DIR unlisted in SHA256SUMS.txt
    shopt -s nullglob dotglob
    for local_pkg in *.AppImage *.deb *.rpm; do
      listed=0
      for mf in "${manifest_files[@]}"; do
        if [[ "$mf" == "$local_pkg" ]]; then
          listed=1
          break
        fi
      done
      if [[ "$listed" -eq 0 ]]; then
        echo "ERROR: Local Linux package '$local_pkg' is not listed in SHA256SUMS.txt." >&2
        exit 1
      fi
    done
    if [[ "$linux_checked" -eq 0 ]]; then
      echo "ERROR: No Linux installer (*.AppImage, *.deb, *.rpm) listed in SHA256SUMS.txt was present in $ARTIFACTS_DIR (non-Linux files checked: $checked)." >&2
      exit 1
    fi
    echo "[PASS] Verified $linux_checked Linux installer(s) ($checked total file(s)) against SHA256SUMS.txt."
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
  python3 -I - "$status_json" <<'PY'
import json, sys
st = json.loads(sys.argv[1])
if st.get("ui_connected") is not True:
    raise SystemExit(f"Expected ui_connected=true, got: {st}")
caps = st.get("capabilities") or {}
if caps.get("vina") is not True:
    raise SystemExit(f"Expected bundled Vina available, got: {caps}")
print(f"[PASS] kite_status: version={st.get('version')}, ui_connected=true, vina=true")
PY

  echo "Loading 3HTB builtin structure and configuring auto grid box..."
  "$KITE_CLI" ctl --session live call kite_load_structure --json '{"fixture_id":"3HTB"}' >/dev/null
  "$KITE_CLI" ctl --session live call kite_set_box --json '{"complex_id":"3HTB","mode":"auto","padding_angstrom":4.0}' >/dev/null

  echo "Running 3HTB AutoDock Vina v1.2.7 redocking..."
  dock_json="$("$KITE_CLI" ctl --session live call kite_dock --json '{"complex_id":"3HTB","pipeline":"vina","scoring":"vina","exhaustiveness":8,"seed":42,"wait_secs":25}')"
  # If Vina is still running after initial 25s window, poll kite_job up to 105s total (25 + 4x20s).
  for _poll in 1 2 3 4; do
    job_id="$(python3 -I - "$dock_json" <<'PY'
import json, sys
res = json.loads(sys.argv[1])
if res.get("status") in ("running", "queued", "pending") and res.get("job_id"):
    print(res["job_id"])
PY
)"
    [[ -z "$job_id" ]] && break
    poll_arg="$(python3 -I - "$job_id" <<'PY'
import json, sys
print(json.dumps({"job_id": sys.argv[1], "wait_secs": 20}))
PY
)"
    dock_json="$("$KITE_CLI" ctl --session live call kite_job --json "$poll_arg")"
  done
  python3 -I - "$dock_json" <<'PY'
import json, math, sys
res = json.loads(sys.argv[1])
status = res.get("status")
if status != "completed":
    raise SystemExit(f"Expected status='completed' for 3HTB redocking job, got status={status!r}: {res}")
if res.get("is_redocking") is not True:
    raise SystemExit(f"Expected is_redocking=true for 3HTB redock, got: {res}")
engine_mode = res.get("engine_mode")
if not isinstance(engine_mode, str) or engine_mode != "vina:vina":
    raise SystemExit(f"Expected exact engine_mode='vina:vina' for 3HTB redock, got: {engine_mode!r}")
poses = res.get("top_poses") or res.get("poses") or []
if len(poses) == 0:
    raise SystemExit(f"Expected >=1 pose, got: {res}")
top = poses[0]
top_rmsd = top.get("crystal_rmsd_angstrom")
if isinstance(top_rmsd, bool) or not isinstance(top_rmsd, (int, float)):
    raise SystemExit(f"Missing or non-numeric top-ranked pose crystal_rmsd_angstrom (refusing bool/fallback): {top_rmsd!r}")
top_rmsd_f = float(top_rmsd)
if not math.isfinite(top_rmsd_f) or top_rmsd_f < 0.0 or top_rmsd_f >= 1.5:
    raise SystemExit(f"Unexpected 3HTB top-1 redock RMSD (expected finite [0, 1.5)): {top_rmsd_f}")
aff = top.get("affinity_kcal")
if isinstance(aff, bool) or not isinstance(aff, (int, float)) or not math.isfinite(float(aff)):
    raise SystemExit(f"Missing or non-finite top-1 affinity_kcal: {aff!r}")
best_rmsd = res.get("best_crystal_rmsd_angstrom")
extra = f", best_of_N={best_rmsd} A" if best_rmsd is not None else ""
print(f"[PASS] 3HTB Vina redock: affinity={float(aff):.3f} kcal/mol, top1_crystal_rmsd={top_rmsd_f:.3f} A{extra}")
PY

  echo "Checking fail-closed kite_render parameter validation..."
  set +e
  neg_out="$("$KITE_CLI" ctl --session live call kite_render --json '{"engine":"workbench_capture"}' 2>&1)"
  neg_rc=$?
  set -e
  if [[ "$neg_rc" -eq 0 ]]; then
    echo "ERROR: kite_render accepted invalid parameter 'engine' instead of failing closed: $neg_out" >&2
    exit 1
  fi
  python3 -I - "$neg_out" <<'PY'
import json, sys
raw = sys.argv[1].strip()
# Parse complete JSON payloads (including pretty-printed multi-line JSON or prefixed stderr)
# and strictly require a structured {"error": {"field": "engine", ...}} wrapper.
dec = json.JSONDecoder()
matched = False
idx = 0
while idx < len(raw):
    brace = raw.find("{", idx)
    if brace < 0:
        break
    try:
        obj, end = dec.raw_decode(raw, brace)
    except json.JSONDecodeError:
        idx = brace + 1
        continue
    if isinstance(obj, dict):
        err = obj.get("error")
        if isinstance(err, dict) and err.get("field") == "engine":
            matched = True
            break
    idx = end
if not matched:
    raise SystemExit(f"kite_render did not return a structured validation error with error.field=='engine': {raw}")
print("[PASS] kite_render rejected unknown parameter 'engine' with structured validation error (error.field='engine').")
PY

  echo "Capturing live workbench PNG..."
  cap_json="$("$KITE_CLI" ctl --session live call kite_render --json '{"backend":"workbench_capture","name":"linux_acceptance_wb"}')"
  python3 -I - "$cap_json" <<'PY'
import json, os, sys
res = json.loads(sys.argv[1])
art = res.get("artifact") or {}
p = art.get("path")
if not p or not os.path.isfile(p):
    raise SystemExit(f"Missing rendered artifact: {res}")
size = os.path.getsize(p)
if size < 10 * 1024:
    raise SystemExit(f"Captured PNG smaller than 10 KiB ({size} bytes): {p}")
with open(p, "rb") as f:
    sig = f.read(8)
if sig != b"\x89PNG\r\n\x1a\n":
    raise SystemExit(f"Invalid PNG header in {p}")
print(f"[PASS] workbench_capture PNG: {p} ({size} bytes)")
PY

  echo "Saving and cryptographically verifying .kiteproj integrity..."
  proj_json="$("$KITE_CLI" ctl --session live call kite_project_save --json '{"name":"linux_acceptance_bundle"}')"
  proj_path="$(python3 -I - "$proj_json" <<'PY'
import json, sys
res = json.loads(sys.argv[1])
art = res.get("artifact") or {}
p = art.get("path")
if not p:
    raise SystemExit(f"Missing saved project path: {res}")
print(p)
PY
)"
  inspect_arg="$(python3 -I - "$proj_path" <<'PY'
import json, sys
print(json.dumps({"path": sys.argv[1]}))
PY
)"
  inspect_json="$("$KITE_CLI" ctl --session live call kite_project_inspect --json "$inspect_arg")"
  python3 -I - "$proj_json" "$inspect_json" <<'PY'
import json, sys
saved = json.loads(sys.argv[1])
insp = json.loads(sys.argv[2])
integ = insp.get("integrity") or {}
if integ.get("verified") is not True:
    raise SystemExit(f".kiteproj integrity verification failed: {insp}")
if integ.get("manifest_sha256_ok") is not True:
    raise SystemExit(f".kiteproj manifest SHA-256 mismatch: {insp}")
if integ.get("tampered_blobs"):
    raise SystemExit(f".kiteproj reported tampered blobs: {insp}")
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
