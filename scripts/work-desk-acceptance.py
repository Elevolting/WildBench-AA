"""Node 24 + Playwright: isolated launch, portable copy, browser edit and reopen.
Usage: python scripts/work-desk-acceptance.py NEW_EVIDENCE_DIR [PREVIOUS_STANDALONE]
Optional older build must be a trusted WildBench-AA SQLite sample build with server.js.
Never reads a user's library. Only temporary directories are passed to the application.
"""
from contextlib import closing, contextmanager
import hashlib, json, os, re, runpy, shutil, sqlite3, subprocess, sys, tempfile, time
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from urllib.request import Request
from playwright.sync_api import sync_playwright, expect

qa = runpy.run_path(str(Path(__file__).with_name("work-library-acceptance.py")))
release = qa["ROOT"] / ".next/standalone"
evidence = Path(sys.argv[1]).resolve()
evidence.mkdir(parents=True, exist_ok=False)
previous = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else None
report = {"node": subprocess.check_output(["node", "-v"], text=True).strip(), "runs": [], "blocked_external": [],
          "platform": sys.platform, "desktop_association": "not tested; explicit --copy CLI", "page_errors": []}

def schema(folder):
    with closing(sqlite3.connect((folder/"workspace.sqlite").as_uri() + "?mode=ro", uri=True)) as conn:
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        return conn.execute("PRAGMA user_version").fetchone()[0]

def manifest(folder):
    return {f.relative_to(folder).as_posix(): (f.stat().st_size, hashlib.sha256(f.read_bytes()).hexdigest())
            for f in folder.rglob("*") if f.is_file() and not f.is_symlink()}

@contextmanager
def start(code, folder, mode, copy=None):
    legacy = mode == "previous"
    args = ["node", "server.js"] if legacy else ["node", "desk.cjs", mode, str(folder)]
    if copy: args += ["--copy", str(copy)]
    env = {**os.environ, "PORT": "0", "WILDBENCH_SAMPLE_DIR": str(folder), "WILDBENCH_PROFILE":"preview"}
    begin = time.monotonic()
    proc = subprocess.Popen(args, cwd=code, env=env, encoding="utf-8", stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    lines = []
    try:
        for line in proc.stdout:
            lines.append(line.rstrip())
            match = re.search(r"port: (\d+)", line) if legacy else re.search(r"Open: (http://127\.0\.0\.1:\d+/.+)", line)
            if match:
                address = "http://127.0.0.1:" + match[1] + "/builder/studio?work=sample" if legacy else match[1]
                break
        else: raise RuntimeError(lines)
        url = "http://" + urlsplit(address).netloc
        with qa["OPENER"].open(url + "/api/v1/health", timeout=10) as response:
            health = json.load(response)
        assert health["buildId"] == (code/".next/BUILD_ID").read_text().strip()
        rec = {"mode": mode, "copy": bool(copy), "health": health, "entry":urlsplit(address).path,
               "spawn_to_health_ms": round((time.monotonic()-begin)*1000, 1)}
        report["runs"].append(rec)
        yield url, address
        status = Path("/proc") / str(proc.pid) / "status"
        if status.exists():
            rec["node_rss_kib"] = int(re.search(r"VmRSS:\s+(\d+)", status.read_text())[1])
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        proc.stdout.close()

def browser_page(browser, url, address, kind="ranking", selected=None):
    ctx = browser.new_context(viewport={"width": 1500, "height": 940})
    def restrict(route):
        if route.request.url.startswith((url + "/", "data:", "blob:")): route.continue_()
        else:
            report["blocked_external"].append(urlsplit(route.request.url).hostname)
            route.abort()
    ctx.route("**/*", restrict)
    p = ctx.new_page()
    p.set_default_timeout(15000)
    p.on("pageerror", lambda e: report["page_errors"].append(str(e)))
    assert "work" not in parse_qs(urlsplit(address).query)
    assert urlsplit(address).path == ("/builder/charts" if kind=="chart" else "/builder/studio")
    requests = []
    p.on("request", lambda req: requests.append(urlsplit(req.url).path) if "/api/v1/" in req.url else None)
    assert p.goto(address, wait_until="domcontentloaded").ok
    expect(p.locator("#work-connect")).to_be_visible()
    assert not requests, requests
    p.locator("#work-connect").click()
    p.locator("#work-join").click()
    session = p.locator("#work-session")
    expect(session).to_be_visible()
    report["runs"][-1].update({"kind":kind, "preJoinRequests":0, "library":session.get_attribute("data-library-id"),
                               "selected":selected, "requests":requests})
    if kind=="asset":
        expect(p.locator("#work-items")).to_have_value(selected)
    elif kind!="ranking":
        status = p.locator("#studio-matrix-save-status" if kind=="matrix" else "#joined-chart-status")
        expect(status).to_have_attribute("data-id",selected)
        expect(status).to_have_attribute("data-version","1")
    elif selected:
        if not urlsplit(address).query:
            p.locator("#studio-board-select").select_option(selected)
        expect(session).to_have_attribute("data-work-id",selected)
    assert "open" not in parse_qs(urlsplit(p.url).query)
    if kind!="ranking": return p
    batch = p.locator("#studio-ranking-batch-table")
    batch.wait_for()
    if batch.get_attribute("aria-expanded") == "false": batch.click()
    p.locator("#studio-model-score-0").wait_for()
    return p

def edit(p, url, key, score):
    qa["edit"](p, "score", score)
    expect(p.locator("#studio-ranking-save-status")).to_have_attribute("data-state", "saved")
    for _ in range(100):
        snap = qa["api"](url, key)
        if qa["first"](snap)["score"] == score: return snap
        p.wait_for_timeout(50)
    raise AssertionError("target score was not persisted")

with tempfile.TemporaryDirectory(prefix="wild-desk-") as tmp, sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
    root = Path(tmp)
    app, lib, file = root/"本机 程序", root/"样例 作品库", root/"离线 作品.json"
    report["browser"] = browser.version
    shutil.copytree(previous or release, app)
    first_manifest = manifest(app) if previous else None
    with start(app, lib, "previous" if previous else "new") as (url, entry):
        source = qa["fixture"]()
        source["dataset"]["title"] = "样例 中文路径"
        old = qa["api"](url, payload={"baseVersion":0, "operationId":"setup-desk", "body":source})["snapshot"]
        file.write_text(json.dumps(old, ensure_ascii=False), encoding="utf-8")
    source_sha = hashlib.sha256(file.read_bytes()).hexdigest()
    report["schema_before"] = schema(lib)
    shutil.copytree(lib, root/"关闭后原库留存")
    app.rename(root/"旧程序保留")
    shutil.copytree(release, app)
    if first_manifest is not None:
        current = manifest(app)
        changed = [name for name in current if first_manifest.get(name) != current[name]]
        report["replacement"] = {"previous_supplied": True, "new_program_bytes": sum(x[0] for x in current.values()),
                                 "new_or_changed_bytes": sum(current[x][0] for x in changed), "new_or_changed_files": len(changed),
                                 "removed_paths": len(first_manifest.keys() - current.keys()), "unit": "logical file bytes, not update transfer"}
    rejected = root/"未创建的库"
    broken = root/"字段重名.json"
    broken.write_text('{"version": 2,' + file.read_text(encoding="utf-8")[1:], encoding="utf-8")
    result = subprocess.run(["node", "desk.cjs", "new", str(rejected), "--copy", str(broken)],
                            cwd=app, capture_output=True, encoding="utf-8", timeout=10)
    assert result.returncode and "重复字段" in result.stderr and not rejected.exists(), result.stderr
    report["invalid_copy_before_creation"] = True
    with start(app, lib, "existing", file) as (url, address):
        assert qa["api"](url) == old
        key = parse_qs(urlsplit(address).query)["open"][0]
        assert key != old["id"]
        copied = qa["api"](url,key)
        assert copied["body"] == {**old["body"],"id":key} and copied["version"] == 1
        p = browser_page(browser, url, address, selected=key)
        edited = edit(p, url, key, 74.375)
        assert edited["version"] == 2 and qa["api"](url) == old
        p.screenshot(path=evidence/"desk-copy.png")
        p.context.close()
    report["schema_after"] = schema(lib)
    assert report["schema_after"] == 5, report["schema_after"]
    with start(app, lib, "existing") as (url, address):
        assert qa["api"](url,key) == edited and qa["api"](url)==old
        assert not urlsplit(address).query
        p = browser_page(browser, url, address, selected=key)
        expect(p.locator("#studio-model-score-0")).to_have_value("74.375")
        again = edit(p,url,key,81.125)
        assert again["version"] == 3 and qa["api"](url) == old
        p.context.close()
    with start(app, root/"另一个 新库", "new", file) as (url,address):
        standalone = parse_qs(urlsplit(address).query)["open"][0]
        assert qa["api"](url,standalone)["body"] == {**old["body"],"id":standalone}
    assert hashlib.sha256(file.read_bytes()).hexdigest()==source_sha
    matrix = json.loads((qa["ROOT"]/"tests/work-library-v2-publish.json").read_text(encoding="utf-8"))
    chart = dict(matrix["spec"],kind="column")
    asset = {"name":"青石素材", "color":"#183952","logo":None}
    for kind, doc in (("matrix",matrix), ("chart",chart), ("asset",asset)):
        name = "original-" + kind
        text = json.dumps(doc, ensure_ascii=False)
        body = {"id":name, "kind":kind, "document":text}
        portable = root / (name + ".json")
        portable.write_text(json.dumps({"id":name,"version":7,"body":body},ensure_ascii=False), encoding="utf-8")
        original = portable.read_bytes()
        with start(app,root/("副本库 "+kind),"new",portable) as (url,address):
            target = parse_qs(urlsplit(address).query)["open"][0]
            assert target != name
            p = browser_page(browser,url,address,kind,target)
            req = Request(url+"/api/v1/work-items/"+target,headers={"X-WildBench-Sample":"1"})
            with qa["OPENER"].open(req,timeout=10) as response:
                saved=json.load(response)
            assert saved["id"]==saved["body"]["id"]==target and saved["version"]==1
            assert saved["body"]["kind"]==kind and json.loads(saved["body"]["document"])==doc
            assert portable.read_bytes()==original
            report["runs"][-1]["originalSHA256"]=hashlib.sha256(original).hexdigest()
            p.screenshot(path=evidence/("desk-copy-"+kind+".png"))
            p.context.close()
    for mode, bad, marker in (("new",lib,"已有启动地址记录"),("existing",root/"无此库","MISSING_LIBRARY"),
                              ("new",app/"禁止库","outside the installation")):
        result = subprocess.run(["node","desk.cjs",mode,str(bad)], cwd=app, capture_output=True, encoding="utf-8", timeout=10)
        assert result.returncode and marker in result.stderr, result.stderr
    assert not (app/"禁止库").exists() and not (root/"无此库").exists()
    assert not report["page_errors"] and not report["blocked_external"]
    report.update({"source_file_sha256_unchanged":source_sha,"original_after_two_edits":qa["first"](old)["score"],
                   "copy_scores":[qa["first"](s)["score"] for s in [copied,edited,again]],
                   "versions":[s["version"] for s in [copied,edited,again]],
                   "safety_checks":["no accidental reset", "no missing library recreation","no in-program database"]})
    (evidence/"desk.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(report,ensure_ascii=False,indent=2))
