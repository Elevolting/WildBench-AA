"""Linux, Python >=3.11 + Playwright. Use the same idle host for the entire run.

A = pinned 1.1.2 web release (cloud Node, no bundled Windows runtime);
B = already built, isolated standalone. D = direct; P = first download a Studio PNG.
One fresh server and browser per slot. No work library, no saved browser profile.
The seed names the fixed fixture/run, not a random search or randomized order.
"""
import argparse
import csv
import hashlib
import json
import os
import re
import struct
import subprocess
import tempfile
import time
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from statistics import median
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

RELEASE = "58ad815b62557e7ed5ecb6c762e529dbeafaf0dc5adbbdc0d9e7ec63d8b1e841"
BASE_BUILD = "ZuSKe7r6YfM1layoQIo3O"
ORDER = "DA DB PB PA PA PB DB DA".split()
VIEW = {"width": 1500, "height": 950}
QUERY = "zz-no-match-qa"
INVENTORY = "当前对象 4137 项"
REPS = 5
CARD = "[data-catalog-card]"


def utc():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def save(file, data):
    file.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8")


def system():
    cpu = Path("/proc/stat").read_text().splitlines()[0].split()[1:9]
    pressure = Path("/proc/pressure/cpu")
    workers = []
    for file in Path("/proc").glob("[0-9]*/comm"):
        try:
            name = file.read_text().strip()
            if re.match(r"^(node|chrom|firefox|next[- ]|npm|webpack)", name):
                workers.append([int(file.parent.name), name])
        except OSError:
            pass
    return dict(utc=utc(), load=os.getloadavg(), cpu_ticks=list(map(int, cpu)), workers=workers,
                cpu_psi=pressure.read_text() if pressure.exists() else None,
                mem_kib={line.split(":")[0]: int(line.split()[1]) for line in
                         Path("/proc/meminfo").read_text().splitlines()
                         if line.startswith(("MemAvailable:", "Shmem:"))})


def rss(pid):
    return {s.split(":")[0]: int(s.split()[1]) for s in Path(f"/proc/{pid}/status").read_text().splitlines()
            if s.startswith(("VmRSS:", "VmHWM:"))}


def tree_rss():
    # Sample descendants of this probe only. Summed RSS includes shared pages, not PSS.
    tree = {}
    for stat in Path("/proc").glob("[0-9]*/stat"):
        try:
            fields = stat.read_text().rsplit(")", 1)[1].split()
            tree.setdefault(int(fields[1]), []).append((int(stat.parent.name), int(fields[21])))
        except (OSError, IndexError, ValueError):
            pass
    def pages(parent):
        return sum(size + pages(child) for child, size in tree.get(parent, []))
    return pages(os.getpid()) * os.sysconf("SC_PAGE_SIZE") // 1024


def identify(runtime):
    build = (runtime / ".next/BUILD_ID").read_text().strip()
    version = json.loads((runtime / "package.json").read_text())["version"]
    require((runtime / "web").is_dir(), "Expected a prebuilt static web directory")
    return dict(build=build, version=version, server_sha256=digest(runtime / "server.js"))


def await_server(proc, log, identity):
    deadline = time.monotonic() + 20
    while proc.poll() is None and time.monotonic() < deadline:
        text = log.read_text(errors="replace")
        port = re.search(r"\bport:\s*(\d+)", text)
        if port:
            require("WildBench-AA" in text and identity["build"] in text and identity["version"] in text,
                    "Startup receipt does not match expected application, build and version")
            return "http://127.0.0.1:" + port[1]
        time.sleep(0.05)
    raise RuntimeError("Local server failed to start; see server.log")


def export_png(page, origin):
    require(page.goto(origin + "/builder/studio").ok, "Studio navigation failed")
    button = page.locator("#studio-export-png")
    button.wait_for()
    start = time.perf_counter()
    with page.expect_download(timeout=45000) as dl:
        button.click()
    path = dl.value.path()
    elapsed = round(1000 * (time.perf_counter() - start), 2)
    require(path and not dl.value.failure(), "Studio download failed")
    data = path.read_bytes()
    require(len(data) > 100 and data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR"
            and b"IDAT" in data and data[-8:] == b"IEND\xaeB\x60\x82", "Not a complete PNG")
    size = struct.unpack(">II", data[16:24])
    require(min(size) > 1, "Empty export")
    return dict(download_ms=elapsed, bytes=len(data), dimensions=size, sha256=hashlib.sha256(data).hexdigest())


ARM_CLEAR = """field => {
  window.__clear = null;
  field.addEventListener('input', event => {
    const start = performance.now();
    const result = {cleared: event.target.value, first_ms: null, second_raf_ms: null};
    const first = () => {
      const card = document.querySelector('[data-catalog-card]');
      const box = card?.getBoundingClientRect();
      if (box && box.width > 0 && box.height > 0 && box.top < innerHeight && box.bottom > 0) {
        result.first_ms = performance.now() - start;
        result.first_id = card.dataset.catalogCard;
      } else requestAnimationFrame(first);
    };
    requestAnimationFrame(first);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      result.second_raf_ms = performance.now() - start;
    }));
    window.__clear = result;
  }, {capture: true, once: true});
}"""

SCROLL = """async () => {
  const count = () => document.querySelectorAll('[data-catalog-card]').length;
  let peak = count();
  const observer = new MutationObserver(() => { peak = Math.max(peak, count()); });
  observer.observe(document.body, {subtree: true, childList: true});
  const samples = [];
  try {
    for (let i = 0; i <= 20; i++) {
      window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * i / 20);
      for (let f = 0; f < 4; f++) await new Promise(requestAnimationFrame);
      samples.push({fraction:i/20, y:scrollY, mounted:count()});
    }
  } finally { observer.disconnect(); }
  return {samples, sampled_peak: Math.max(...samples.map(s => s.mounted)), mutation_peak:peak};
}"""


def measure(page, origin, route, row, pid, dest):
    def snapshot(phase):
        row["memory"].append(dict(phase=phase, utc=utc(), server_kib=rss(pid),
                                  descendants_kib=tree_rss()))

    if route == "P":
        row["png"] = export_png(page, origin)
    snapshot("before-models")
    mark = time.perf_counter()
    require(page.goto(origin + "/builder/models", wait_until="domcontentloaded").ok, "Models navigation failed")
    page.locator(CARD).first.wait_for()
    row["nav_first_ms"] = round(1000 * (time.perf_counter() - mark), 2)
    search = page.get_by_role("searchbox", name="搜索模型名称、厂商、版本或用途")
    mode = page.get_by_role("combobox", name="浏览方式")
    scope = page.get_by_role("combobox", name="模型收录范围")
    publisher = page.get_by_role("combobox", name="筛选厂商或发布方")
    count = page.locator('p[id$="-counts"]').first
    search.wait_for()
    mode.select_option("publisher")
    scope.select_option("all")
    publisher.wait_for()
    page.wait_for_function("""label => document.querySelector('p[id$="-counts"]')?.innerText.trim() === label""",
                           arg=INVENTORY)
    row["preset"] = [mode.input_value(), scope.input_value(), publisher.input_value(),
                     search.input_value(), count.inner_text().strip()]
    require(row["preset"] == ["publisher", "all", "", "", INVENTORY], "Incorrect initial inventory or preset")
    snapshot("preset")
    for i in range(1, REPS + 1):
        search.fill(QUERY)
        page.wait_for_function("!document.querySelector('[data-catalog-card]')")
        needle = search.input_value()
        require(needle == QUERY and count.inner_text().strip() == "当前对象 0 项", "Invalid no-match state")
        search.evaluate(ARM_CLEAR)
        search.fill("")
        page.wait_for_function("window.__clear?.first_ms > 0 && window.__clear?.second_raf_ms > 0")
        sample = page.evaluate("window.__clear")
        sample.update(rep=i, utc=utc(), query=needle, inventory=count.inner_text().strip(),
                      mounted=page.locator(CARD).count(), server_kib=rss(pid))
        row["clears"].append(sample)
        save(dest / "partial.json", row)
        require(sample["cleared"] == "" and sample["inventory"] == INVENTORY and sample["mounted"] > 0,
                "Different search or inventory")
    snapshot("clears")
    row["scroll"] = page.evaluate(SCROLL)
    require(len(row["scroll"]["samples"]) == 21 and row["scroll"]["samples"][-1]["y"] > 0,
            "Scrolling did not traverse the catalog")
    snapshot("scroll")
    row["sampled_peak_rss_kib"] = max(s["descendants_kib"] for s in row["memory"])

def slot(index, code, runtime, identity, args, scratch):
    route, arm = code
    name = f"{index:02d}-{code}"
    dest = args.evidence / name
    dest.mkdir()
    row = dict(slot=name, seed=args.seed, arm=arm, path=route, identity=identity,
               memory=[], clears=[], external=0, requests=0, work_requests=0, writes=0, errors=[])
    with tempfile.TemporaryDirectory(dir=scratch) as tmp:
        initial = dict(os.environ)
        for key in list(os.environ):
            if key.startswith("WILDBENCH_"):
                del os.environ[key]
        for key in ["HOME", "TMPDIR", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME", "XDG_CACHE_HOME"]:
            directory = Path(tmp) / key
            directory.mkdir(mode=0o700)
            os.environ[key] = str(directory)
        row["before"] = system()
        proc = None
        try:
            log = dest / "server.log"
            with log.open("w") as file:
                proc = subprocess.Popen(["node", "server.js"], cwd=runtime, stdout=file, stderr=subprocess.STDOUT,
                                        env={**os.environ, "PORT": "0", "WILDBENCH_SAMPLE_DIR": ""})
            origin = await_server(proc, log, identity)

            def local_only(request_route):
                request = request_route.request
                if request.url.startswith(("data:", "blob:")):
                    return request_route.continue_()
                if not request.url.startswith(origin + "/"):
                    row["external"] += 1
                    return request_route.abort()
                row["requests"] += 1
                path = urlsplit(request.url).path
                work = re.match(r"^/api/v1/(work-|packs|migrations)", path)
                write = request.method not in ("GET", "HEAD", "OPTIONS")
                row["work_requests"] += int(bool(work))
                row["writes"] += int(write)
                if write or work:
                    return request_route.abort()
                request_route.continue_()

            with sync_playwright() as pw, pw.chromium.launch(
                    executable_path=str(args.chromium), args=["--disable-dev-shm-usage", "--disable-background-networking"]
            ) as browser:
                row["browser"] = browser.version
                ctx = browser.new_context(viewport=VIEW, accept_downloads=True, service_workers="block")
                ctx.route("**/*", local_only)
                page = ctx.new_page()
                page.on("pageerror", lambda error: row["errors"].append(str(error)))
                measure(page, origin, route, row, proc.pid, dest)
                ctx.close()
            require(not any(row[key] for key in ("work_requests", "writes", "external", "errors")),
                    "Unexpected work request, write, remote resource or page error")
            row["status"] = "passed"
        except BaseException as error:
            row.update(status="failed", reason=str(error))
            raise
        finally:
            os.environ.clear()
            os.environ.update(initial)
            if proc is not None:
                if proc.poll() is None:
                    proc.terminate()
                row["server_exit_after_stop"] = proc.wait(timeout=12)
            row["after"] = system()
            save(dest / "record.json", row)
            print(utc(), name, row.get("status"), len(row["clears"]), "samples", flush=True)
    return row


def summarize(args, plan, records):
    require([r["slot"][3:] for r in records] == ORDER and
            all(len(r["clears"]) == REPS and bool(r.get("png")) == (r["path"] == "P") for r in records),
            "Incomplete run")
    require(len({r["browser"] for r in records}) == 1, "Browser changed")
    require({s["query"] for r in records for s in r["clears"]} == {QUERY}, "Search mismatched")
    metrics = []
    with (args.evidence / "samples.csv").open("w", encoding="utf8", newline="") as out:
        writer = csv.writer(out)
        writer.writerow(["slot", "arm", "path", "build", "seed", "rep", "utc", "query", "inventory", "first_id",
                         "first_ms", "second_raf_ms", "mounted", "server_rss_kib", "server_hwm_kib"])
        for r in records:
            for s in r["clears"]:
                writer.writerow([r["slot"], r["arm"], r["path"], r["identity"]["build"], r["seed"],
                                 s["rep"], s["utc"], s["query"], s["inventory"], s.get("first_id"),
                                 s["first_ms"], s["second_raf_ms"], s["mounted"],
                                 s["server_kib"]["VmRSS"], s["server_kib"].get("VmHWM")])
            metrics.append(dict(slot=r["slot"], nav_first_ms=r["nav_first_ms"],
                                first_ms=median(s["first_ms"] for s in r["clears"]),
                                second_raf_ms=median(s["second_raf_ms"] for s in r["clears"]),
                                sampled_peak=r["scroll"]["sampled_peak"], mutation_peak=r["scroll"]["mutation_peak"],
                                png_ms=r.get("png", {}).get("download_ms"), sampled_peak_rss_kib=r["sampled_peak_rss_kib"]))
    pairs = []
    for i in range(0, len(metrics), 2):
        a, b = sorted(metrics[i:i+2], key=lambda item: item["slot"][-1])
        require(a["slot"][-2] == b["slot"][-2], "Cannot pair different paths")
        delta = {key: round(b[key] - a[key], 3) for key in a if key != "slot" and a[key] is not None}
        pairs.append(dict(a=a["slot"], b=b["slot"], candidate_minus_reference=delta))
    save(args.evidence / "summary.json", dict(plan=plan, ended=utc(), legs=metrics, paired=pairs, records=records))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", type=Path, required=True)
    parser.add_argument("--candidate", type=Path, required=True)
    parser.add_argument("--build-id", required=True)
    parser.add_argument("--chromium", type=Path, required=True)
    parser.add_argument("--evidence", type=Path, required=True)
    parser.add_argument("--seed", default="m88-01")
    args = parser.parse_args()
    args.chromium = args.chromium.resolve(strict=True)
    args.candidate = args.candidate.resolve(strict=True)
    candidate = identify(args.candidate)
    require(candidate["build"] == args.build_id and args.build_id != BASE_BUILD, "Candidate build mismatch")
    require(digest(args.release) == RELEASE, "Not the pinned 1.1.2 release")
    args.evidence = args.evidence.resolve()
    args.evidence.mkdir(parents=True, exist_ok=False)
    plan = dict(started=utc(), script_sha256=digest(Path(__file__)), seed=args.seed, candidate=candidate,
                baseline_sha256=RELEASE, baseline_build=BASE_BUILD, chromium_sha256=digest(args.chromium),
                order=ORDER, viewport=VIEW, inventory=INVENTORY, query=QUERY, repetitions=REPS,
                cpu_tick_order="user nice system idle iowait irq softirq steal", affinity=sorted(os.sched_getaffinity(0)),
                notes=["A/B fresh local web server and browser; D direct, P after actual PNG export; no library.",
                       "nav_first_ms: goto to Playwright-visible card; first_ms: clear input to first visible card frame.",
                       "second_raf_ms: clear input to second rAF, not a paint assertion. Scroll: 21 positions x 4 frames.",
                       "Mutation peak counts batches, not in-batch transient nodes. RSS sums sampled descendants, not PSS.",
                       "Each path is paired separately. Check external machine load; timings are observations, not guarantees."])
    save(args.evidence / "plan.json", plan)
    with tempfile.TemporaryDirectory(prefix="catalog-probe-") as scratch:
        base = Path(scratch) / "release"
        with zipfile.ZipFile(args.release) as archive:
            archive.extractall(base, [n for n in archive.namelist() if not n.startswith("runtime/")])
        baseline = identify(base)
        require(baseline["build"] == BASE_BUILD and baseline["version"] == "1.1.2", "Release identity mismatch")
        runtimes = {"A": (base, baseline), "B": (args.candidate, candidate)}
        records = []
        for index, code in enumerate(ORDER, 1):
            time.sleep(2)
            records.append(slot(index, code, *runtimes[code[1]], args, scratch))
        summarize(args, plan, records)
    print(utc(), "PASS", args.build_id, len(records), "legs", len(records) * REPS, "samples")


if __name__ == "__main__":
    main()
