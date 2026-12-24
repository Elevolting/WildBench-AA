"""Alternate the published 1.1.2 and an independent Dot build, logging every sample."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import statistics
import subprocess
import sys
import time

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("--release", type=Path, required=True, help="Pinned 1.1.2 Windows ZIP; embedded Windows runtime is never executed")
p.add_argument("--baseline-source", type=Path, required=True)
p.add_argument("--candidate", type=Path, required=True, help="An already-built candidate .next/standalone")
p.add_argument("--candidate-source", type=Path, required=True)
p.add_argument("--evidence", type=Path, required=True)
p.add_argument("--order", default="ABBA", help="Balanced order: A=1.1.2, B=candidate")
p.add_argument("--sleep", type=float, default=2)
args = p.parse_args()
if set(args.order) != {"A", "B"} or args.order.count("A") != args.order.count("B"):
    p.error("Order must balance A and B; ABBA is a four-leg paired run.")
out = args.evidence.resolve()
out.mkdir(parents=True, exist_ok=False)
probe = Path(__file__).with_name("work-catalog-probe.py").resolve()
candidate = args.candidate.resolve()
candidate_source = args.candidate_source.resolve()
reference = args.baseline_source.resolve()

def ts():
    return datetime.now(timezone.utc).isoformat()

def load():
    return [round(x, 4) for x in os.getloadavg()]

def pressure():
    file = Path("/proc/pressure/cpu")
    return file.read_text().splitlines() if file.is_file() else []

def stats(path):
    d = json.loads(path.read_text())
    data = d["models_publisher_all"]
    return {
        "inventory": data["inventory"],
        "browser": d["browser"],
        "second_raf_ms": data["search_clear_second_raf_ms"],
        "visible_ms": data["clear_to_first_visible_ms"],
        "peak_mounted": data["peak_sampled_mounted"],
        "cold_navigation_ms": d["models_navigation_to_first_card_ms"],
        "offline_pixel_file_sha": d["isolated_offline_png"]["sha256"],
        "page_errors": d["page_errors"],
        "blocked_external_hosts": d["blocked_external_hosts"],
    }

build = (candidate / ".next" / "BUILD_ID").read_text().strip()
records = []
for i, arm in enumerate(args.order, 1):
    dest = out / f"{i:02d}-{arm}"
    dest.mkdir()
    env = {**os.environ, "WA_RELEASE_ZIP": str(args.release.resolve()),
           "WA_SOURCE": str(reference if arm == "A" else candidate_source)}
    env.pop("WA_CANDIDATE", None)
    if arm == "B":
        env["WA_CANDIDATE"] = str(candidate)
    cmd = [sys.executable, str(probe)]
    receipt = {
        "arm": arm, "build": build if arm == "B" else "official 1.1.2 release",
        "probe_sha256": hashlib.file_digest(probe.open("rb"), "sha256").hexdigest(),
        "start_utc": ts(), "before_load": load(), "before_cpu_psi": pressure(),
        "command_args": [sys.executable, probe.name], "candidate_dir_used": arm == "B", "logical_role": arm,
    }
    with (dest / "probe.log").open("w") as log:
        result = subprocess.run(cmd, cwd=dest, env=env, stdout=log, stderr=subprocess.STDOUT)
    receipt.update(end_utc=ts(), after_load=load(), after_cpu_psi=pressure(), exit_code=result.returncode)
    if result.returncode == 0:
        receipt.update(stats(dest / ("baseline-publisher-group.json" if arm == "A" else "candidate-publisher-group.json")))
    (dest / "run.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    print(f"{i}/{len(args.order)} {arm} exit {result.returncode} {receipt['end_utc']}", flush=True)
    records.append(receipt)
    if result.returncode:
        sys.exit(result.returncode)
    time.sleep(args.sleep)

assert len({r["inventory"] for r in records}) == 1, "Dataset counts are not comparable."
assert len({r["browser"] for r in records}) == 1, "Browser builds are not comparable."
assert not any(r["page_errors"] for r in records), "At least one probe hit a page error."
pairs = []
for i in range(0, len(records), 2):
    pair = {r["arm"]: r for r in records[i:i+2]}
    if set(pair) != {"A", "B"}:
        continue
    a, b = pair["A"], pair["B"]
    pairs.append({key: round((statistics.median(b[key]) if isinstance(b[key], list) else b[key])
                             - (statistics.median(a[key]) if isinstance(a[key], list) else a[key]), 3)
                  for key in ["second_raf_ms", "visible_ms", "cold_navigation_ms", "peak_mounted"]})
summary = {"end_utc": ts(), "source_build_id": build, "order": args.order, "cpu_affinity_count": len(os.sched_getaffinity(0)),
           "samples": records, "paired_candidate_minus_reference": pairs,
           "note": "Timing is a same-host observation; CPU load/pressure are preserved. PNG checksum is file identity; pixel comparison is a separate check."}
(out / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n")
