#!/usr/bin/env bash
# Usage: bash work-ordinary-rebuild.sh CUMULATIVE.zip BASE_GIT NEW_DIRECTORY NEW_SEED
# Requires Node 24/npm, python (Playwright, Pillow), Chromium & Firefox, git, tar, patch, unzip, sha256sum.
# Optional QA_ENV points to your local, trusted browser environment file; use only synthetic profiles.
set -euo pipefail
export NEXT_TELEMETRY_DISABLED=1 TZ=UTC
if (( $# != 4 )) || [[ ! "$4" =~ ^[0-9]+$ ]]; then
  echo 'Usage: bash work-ordinary-rebuild.sh CUMULATIVE.zip BASE_GIT NEW_DIRECTORY NEW_NUMERIC_SEED' >&2
  exit 2
fi
if [[ -n "${QA_ENV:-}" ]]; then QA_ENV=$(realpath "$QA_ENV"); fi
HARNESS=$(realpath "$0")
ZIP=$(realpath "$1")
BASE=$(realpath "$2")
RUN=$(realpath -m "$3")
SEED=$4
PIN=79f8e676f1d12a1fa62de95cc6cb19f2106ee710
mkdir "$RUN"
EV="$RUN/evidence"
mkdir "$RUN/input" "$RUN/fresh" "$EV"
iso(){ date -u +%FT%TZ; }
event(){ echo "$(iso) $*" | tee -a "$EV/run.log"; }
record(){
  local name=$1 rc=0
  shift
  event "start $name cwd=$PWD command=$(printf '%q ' "$@")"
  "$@" > "$EV/$name.log" 2>&1 || rc=$?
  event "end $name exit=$rc"
  if ((rc)); then tail -25 "$EV/$name.log" >&2; return "$rc"; fi
}
exit_record(){
  rc=$?
  event "complete exit=$rc"
  (cd "$EV"; find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 -r sha256sum > SHA256SUMS)
}
trap exit_record EXIT
event "baseline=$PIN seed=$SEED"
record inputs sha256sum "$ZIP" "$HARNESS"
record unzip unzip -q "$ZIP" -d "$RUN/input"
DIR=$(dirname "$(find "$RUN/input" -maxdepth 2 -name cumulative.patch -print -quit)")
[[ -f "$DIR/cumulative.patch" && -d "$DIR/overlay" ]]
cd "$DIR"
record verify sha256sum -c SHA256SUMS
record archive git -C "$BASE" archive --output="$RUN/base.tar" "$PIN"
cd "$RUN/fresh"
record baseline tar -xf "$RUN/base.tar"
record patch patch --fuzz=0 -p1 --batch -i "$DIR/cumulative.patch"
record overlay python - "$DIR/overlay" <<'PY'
from pathlib import Path
import sys,hashlib
root=Path(sys.argv[1])
sources=[f for f in sorted(root.rglob('*')) if f.is_file()]
assert sources
for source in sources:
    dst=source.relative_to(root)
    assert dst.read_bytes()==source.read_bytes(),dst
    print(hashlib.sha256(dst.read_bytes()).hexdigest(),dst)
print("PASS",len(sources),"overlay files identical")
PY
record driver cmp "$HARNESS" scripts/work-ordinary-rebuild.sh
record tools python - <<'PY'
import sys,platform,subprocess,importlib.metadata
print(sys.version,platform.system(),platform.machine())
for app in ('node','npm'):print(app,subprocess.check_output([app,'-v'],text=True).strip())
for mod in ('playwright','Pillow'):print(mod,importlib.metadata.version(mod))
PY
record install npm ci --cache "${NPM_CACHE:-$RUN/npm-cache}" --prefer-offline --no-audit --no-fund
record lint npm run lint
record test npm test
record legacy python scripts/work-legacy-bundle-test.py
record build npm run build
record build-id cat .next/standalone/.next/BUILD_ID
event "BUILD_ID=$(cat "$EV/build-id.log")"
if [[ -n "${QA_ENV:-}" ]]; then source "$QA_ENV"; fi
record ordinary python -u scripts/work-ordinary-acceptance.py --seed "$SEED" --evidence "$EV/ordinary"
if [[ "${QA_VISUALS:-1}" == 1 ]]; then
  record gallery python -u scripts/work-ordinary-acceptance.py --only visuals --seed "$SEED" --evidence "$EV/gallery"
fi
if [[ "${QA_REGRESSION:-1}" == 1 ]]; then
  record guard python -u scripts/work-ordinary-guard.py --seed "$SEED" --evidence "$EV/guard"
  record desk python -u scripts/work-desk-acceptance.py "$EV/desk"
  record publication python -u scripts/work-library-v2-publication.py --evidence "$EV/publication"
  record persistence python -u scripts/work-library-acceptance.py --evidence "$EV/persistence"
fi
event "PASS patch, overlay, install, lint, tests, build, ordinary paths"
