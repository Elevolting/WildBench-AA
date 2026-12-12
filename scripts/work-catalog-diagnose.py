"""CDP-attributed timing for model-catalog search clear; no production app changes."""
import argparse
from datetime import datetime, timezone
from pathlib import Path
import hashlib
import json
import os
import re
import subprocess
from tempfile import TemporaryDirectory
import zipfile
from playwright.sync_api import sync_playwright

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("--runtime", type=Path, required=True, help="Prebuilt candidate standalone directory or pinned 1.1.2 ZIP.")
p.add_argument("--evidence", type=Path, required=True)
p.add_argument("--samples", type=int, default=6)
args = p.parse_args()
out = args.evidence.resolve()
out.mkdir(parents=True, exist_ok=False)
def utc():
    return datetime.now(timezone.utc).isoformat()
runtime = args.runtime.resolve()
report = {"start_utc": utc(), "load_before": os.getloadavg(), "samples": []}

with TemporaryDirectory(prefix="catalog-cdp-") as td:
    if runtime.is_file():
        with runtime.open("rb") as file:
            digest = hashlib.file_digest(file, "sha256").hexdigest()
        assert digest == "58ad815b62557e7ed5ecb6c762e529dbeafaf0dc5adbbdc0d9e7ec63d8b1e841"
        with zipfile.ZipFile(runtime) as archive:
            archive.extractall(td, [n for n in archive.namelist() if not n.startswith("runtime/")])
        runtime = Path(td)
    proc = subprocess.Popen(["node", "server.js"], cwd=runtime,
                            env={**os.environ, "PORT": "0", "WILDBENCH_SAMPLE_DIR": ""},
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        receipt = []
        for ln in proc.stdout:
            receipt.append(ln.rstrip())
            match = re.search(r"port: (\d+)", ln)
            if match:
                break
        else:
            raise RuntimeError(receipt)
        report["server_start"] = receipt
        origin = "http://127.0.0.1:" + match[1]
        with sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
            ctx = browser.new_context(viewport={"width": 1500, "height": 950})
            ctx.route("**/*", lambda route: route.continue_() if route.request.url.startswith((origin + "/", "data:", "blob:")) else route.abort())
            page = ctx.new_page()
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            assert page.goto(origin + "/builder/models", wait_until="domcontentloaded").ok
            session = ctx.new_cdp_session(page)
            session.send("Performance.enable")
            picked = {"TaskDuration", "ScriptDuration", "LayoutDuration", "RecalcStyleDuration",
                      "LayoutCount", "RecalcStyleCount", "Nodes", "JSHeapUsedSize"}
            def metrics():
                return {entry["name"]: entry["value"] for entry in session.send("Performance.getMetrics")["metrics"]
                        if entry["name"] in picked}
            inp = page.get_by_role("searchbox", name="搜索模型名称、厂商、版本或用途")
            inp.wait_for()
            page.get_by_role("combobox", name="浏览方式").select_option("publisher")
            page.get_by_role("combobox", name="模型收录范围").select_option("all")
            count = page.locator('p[id$="-counts"]').first
            report.update(browser=browser.version, inventory=count.inner_text())
            for _ in range(args.samples):
                inp.fill("zz-no-match-qa")
                page.wait_for_function("document.querySelectorAll('[data-catalog-card]').length===0")
                page.evaluate("""async () => {for(let i=0;i<3;i++) await new Promise(requestAnimationFrame)}""")
                page.evaluate("""() => {
                    window.__perf = null;
                    const long = [];
                    const observer = new PerformanceObserver(list => long.push(...list.getEntries().map(
                      e=>({start:e.startTime,duration:e.duration}))));
                    observer.observe({type:'longtask'});
                    document.addEventListener('input', () => {
                      const start=performance.now(); let rendered=null, following=null;
                      const find = () => {
                        const area=document.querySelector('[data-catalog-card]')?.getBoundingClientRect();
                        if(area && area.height>0 && area.top<innerHeight && area.bottom>0){
                          rendered=performance.now()-start;
                        } else requestAnimationFrame(find);
                      };
                      requestAnimationFrame(find);
                      requestAnimationFrame(()=>requestAnimationFrame(()=>following=performance.now()-start));
                      function done(){
                        if(rendered===null || following===null){setTimeout(done,10);return;}
                        observer.disconnect();
                        window.__perf={rendered,following,long:long.filter(e=>e.start+e.duration>=start)};
                      }
                      setTimeout(done,30);
                    },{capture:true,once:true});
                }""")
                before = metrics()
                inp.fill("")
                page.wait_for_function("window.__perf!==null")
                after = metrics()
                delta = {key: round((after[key]-before[key])*(1000 if key.endswith("Duration") else 1), 4)
                         for key in before.keys() & after.keys()}
                report["samples"].append({"events_ms": page.evaluate("window.__perf"), "cdp_deltas": delta})
            assert not errs, errs
    finally:
        proc.terminate()
        report["service_exit_after_terminate"] = proc.wait(timeout=12)
report.update(end_utc=utc(), load_after=os.getloadavg(),
              measurement="CDP deltas are a superset of the input-to-frame window; not a causal profile.")
(out / "result.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
print("PASS", report["inventory"], len(report["samples"]), report["end_utc"])
