"""Black-box regression. Makes its own temporary library and loopback server only.
After npm run build: python scripts/work-library-acceptance.py
API only (no Playwright required): npm run build:api then add --api-only.
"""
import argparse
import base64
import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import time
from urllib.request import build_opener, ProxyHandler, Request
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parents[1]
ROUTE = "/api/v1/work-library"
ID = "default-example"
OPENER = build_opener(ProxyHandler({}))


@contextlib.contextmanager
def server(directory, web=False, project=ROOT):
    entry = ".next/standalone/server.js" if web else "build/api/backend/server.js"
    env = dict(os.environ, PORT="0", WILDBENCH_API_PORT="0", WILDBENCH_SAMPLE_DIR=str(directory),
               WILDBENCH_SAMPLE_MODE="existing" if (directory / "workspace.sqlite").is_file() else "new")
    proc = subprocess.Popen(["node", entry], cwd=project, env=env, stdout=subprocess.PIPE, text=True)
    try:
        for line in proc.stdout:
            port = re.search(r"port: (\d+)", line)
            if port:
                yield "http://127.0.0.1:" + port[1]
                return
        raise RuntimeError(f"server did not start: {entry}")
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        proc.stdout.close()


def api(url, key=ID, payload=None, status=200, headers=None):
    query = url + ROUTE + ("/" + key if key else "")
    fields = {"Content-Type": "application/json", "X-WildBench-Sample": "1"}
    fields.update(headers or {})
    req = Request(query, headers=fields, data=None if payload is None else json.dumps(payload).encode(),
                  method="GET" if payload is None else "PUT")
    try:
        res = OPENER.open(req, timeout=8)
    except HTTPError as error:
        res = error
    with res:
        raw = res.read()
        assert res.status == status, (query, res.status, raw[:200])
        return json.loads(raw)


def listed(url):
    summaries = api(url, "")["items"]
    records = [api(url, row["id"]) for row in summaries]
    assert [r["version"] for r in records] == [r["version"] for r in summaries]
    return records


def restore(directory):
    def cli(*args):
        return subprocess.check_output(["node", "scripts/work-library.mjs", *args], cwd=ROOT, text=True).strip()
    backup = cli("backup", directory)
    restored = directory.with_name(directory.name + "-restored")
    cli("restore", backup, restored)
    return restored


def fixture():
    dataset = json.loads((ROOT / "src/shared/catalog/example.json").read_text(encoding="utf-8"))
    for index, row in enumerate(dataset["models"]):
        row["rowId"] = f"qa-{index}"
    logo = (ROOT / "public/img/builder-providers/jd-official.png").read_bytes()
    row = dataset["models"][0]
    artwork = {"logos": ["data:image/png;base64," + base64.b64encode(logo).decode()],
               "entries": [{"provider": row["provider"], "name": row["name"], "color": "#11996E", "logo": 0}]}
    return {"id": ID, "updatedAt": "2026-12-12T01:00:00Z", "customColors": {},
            "dataset": dataset, "artwork": artwork}


def first(snapshot):
    return snapshot["body"]["dataset"]["models"][0]


def api_checks(directory):
    create = {"baseVersion": 0, "operationId": "create-1", "body": fixture()}
    with server(directory) as url:
        api(url, "", headers={"X-WildBench-Sample": ""}, status=403)
        api(url, "", headers={"Origin": "https://example.invalid"}, status=403)
        assert api(url, "") == {"items": []}
        invalid = fixture()
        del invalid["dataset"]["models"][0]["rowId"]
        api(url, payload={**create, "body": invalid}, status=422)
        created = api(url, payload=create)
        assert created == {"snapshot": {"id": ID, "version": 1, "body": create["body"]}, "replayed": False}
        edit = {"baseVersion": 1, "operationId": "edit-1", "body": fixture()}
        first(edit).update(score=74.375, cost=7.25)
        rows = edit["body"]["dataset"]["models"]
        rows[1], rows[2] = rows[2], rows[1]
        saved = api(url, payload=edit)
        expected = {"id": ID, "version": 2, "body": edit["body"]}
        assert saved == {"snapshot": expected, "replayed": False}
        for op, code in [("edit-1", "OPERATION_CONFLICT"), ("edit-2", "VERSION_CONFLICT")]:
            conflict = api(url, payload={**edit, "operationId": op, "body": fixture()}, status=409)
            assert conflict == {"error": code, "current": expected}
        assert api(url, payload=edit) == {"snapshot": expected, "replayed": True}
    for phase in ["restart", "restore"]:
        if phase == "restore":
            directory = restore(directory)
        with server(directory) as url:
            assert api(url) == expected
            assert api(url, payload=create) == {**created, "replayed": True}
            assert api(url, payload=edit) == {"snapshot": expected, "replayed": True}
            assert listed(url) == [expected]
            print("PASS HTTP", phase, "full JSON + reordered rows + embedded PNG + historical receipts")



def join(context, url):
    page = context.new_page()
    page.set_default_timeout(12000)
    page.on("pageerror", lambda error: print("Page error:", error))
    contacted = []
    page.on("request", lambda r: contacted.append(r.url) if ROUTE in r.url else None)
    page.goto(url + "/builder/studio?work=sample", wait_until="domcontentloaded")
    page.locator("#join-sample").wait_for()
    assert not contacted, "library contacted before consent"
    page.locator("#join-sample").click()
    batch = page.locator("#studio-ranking-batch-table")
    batch.wait_for()
    if batch.get_attribute("aria-expanded") == "false":
        batch.click()
    page.locator("#studio-model-score-0").wait_for()
    return page


def edit(page, field, value):
    cell = page.locator("#studio-model-" + field + "-0")
    cell.fill(str(value))
    cell.press("Tab")


def persisted(page, url, score, cost):
    from playwright.sync_api import expect
    end = time.monotonic() + 10
    while True:
        snap = api(url)
        row = first(snap)
        if (row["score"], row["cost"]) == (score, cost):
            break
        if time.monotonic() > end:
            raise AssertionError((row, page.get_by_role("alert").all_text_contents()))
        page.wait_for_timeout(100)
    expect(page.locator("#studio-ranking-save-status")).to_have_attribute("data-state", "saved")
    return snap


def download(page, button):
    with page.expect_download() as pending:
        button.click()
    return json.loads(pending.value.path().read_text(encoding="utf-8-sig"))


def logo_hashes(url, snapshot):
    logos = snapshot["body"]["artwork"]["logos"]
    assert logos
    result = {}
    for path in logos:
        assert path.startswith("/img/builder-providers/")
        with OPENER.open(url + path, timeout=5) as response:
            raw = response.read()
            assert raw and response.headers.get_content_type().startswith("image/")
            result[path] = hashlib.sha256(raw).hexdigest()
    return result


def ui_checks(directory, left, right, label):
    with contextlib.ExitStack() as stack:
        a_ctx = stack.enter_context(left.new_context(viewport={"width": 1500, "height": 950}))
        b_ctx = a_ctx if left is right else stack.enter_context(right.new_context(viewport={"width": 1500, "height": 950}))
        with server(directory, web=True) as url:
            a, b = join(a_ctx, url), join(b_ctx, url)
            assert len(api(url, "")["items"]) == 1
            assert all(p.locator("#studio-model-score-0").input_value() == "65" for p in (a, b))
            edit(a, "score", 74.375)
            persisted(a, url, 74.375, 26.54)
            edit(b, "cost", 7.25)
            persisted(b, url, 74.375, 7.25)
            a.locator("#studio-undo").click()
            expected = persisted(a, url, 65, 7.25)
            print("PASS", label, "different fields + undo", expected["version"])
            assert expected["version"] == 4
            assets = logo_hashes(url, expected)
            assert download(a, a.locator("#sample-export")) == expected
            a.close()
            b.close()
            a, b = join(a_ctx, url), join(b_ctx, url)
            edit(a, "score", 74.375)
            saved = persisted(a, url, 74.375, 7.25)
            edit(b, "score", 81.125)
            b.get_by_test_id("studio-data-failed").wait_for()
            if args.evidence:
                b.get_by_test_id("studio-data-failed").scroll_into_view_if_needed()
                b.screenshot(path=args.evidence / (directory.name + "-conflict.png"))
            draft = download(b, b.get_by_test_id("studio-ranking-export-unsaved"))
            assert draft["models"][0]["score"] == 81.125 and draft["models"][0]["cost"] == 7.25
            assert api(url) == saved
            print("PASS", label, "conflicting scores: stored 74.375, downloaded 81.125")
            a.close()
            b.close()
        with server(directory, web=True) as url:
            assert api(url) == saved
        with server(restore(directory), web=True) as url:
            c = join(b_ctx, url)
            assert download(c, c.locator("#sample-export")) == saved == api(url)
            assert assets == logo_hashes(url, saved)
            print("PASS", label, "restart, restore, UI export exact including row order and", len(assets), "logo hashes")
            if args.evidence:
                base = args.evidence / directory.name
                base.mkdir(exist_ok=True)
                for name, value in [("undo", expected), ("conflict-draft", draft),
                                    ("restored", saved), ("logo-sha256", assets)]:
                    (base / (name + ".json")).write_text(json.dumps(value, indent=2, ensure_ascii=False), encoding="utf-8")
            for snap, message in [(saved, "已打开相同快照，未创建副本。"), (expected, "同 ID 的作品已有其他修改，未覆盖。")]:
                with c.expect_file_chooser() as chooser:
                    c.locator("#sample-import").click()
                chooser.value.set_files({"name": "sample.json", "mimeType": "application/json",
                                         "buffer": json.dumps(snap).encode()})
                c.get_by_text(message, exact=False).first.wait_for()
                assert listed(url) == [saved]
            print("PASS", label, "same-source import no-op; older divergent snapshot rejected")


def browser_checks(root):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as chromium:
            print("Chromium", chromium.version)
            ui_checks(root / "tabs", chromium, chromium, "two tabs")
            with pw.firefox.launch(executable_path=os.getenv("QA_FIREFOX")) as firefox:
                print("Firefox", firefox.version)
                ui_checks(root / "browsers", chromium, firefox, "Chromium + Firefox")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O; assertions required")
    parser = argparse.ArgumentParser()
    parser.add_argument("--api-only", action="store_true")
    parser.add_argument("--evidence", type=Path, help="New folder for isolated example evidence (must not exist)")
    args = parser.parse_args()
    if args.evidence:
        args.evidence.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory(prefix="wildbench-qa-") as temp:
        api_checks(Path(temp) / "api")
        if not args.api_only:
            browser_checks(Path(temp))
