"""Opt-in only regression: legacy files -> native UI -> selected board + matrix CAS.

Run after npm run build. Only generated input, disposable profiles and a temporary
loopback service. All writes use the normal UI. --part add isolates the
model-detail->single-board defect. --part queue also exercises a held PUT.
"""
import argparse
import hashlib
import json
import os
import runpy
import sys
import traceback
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CARD = "#studio-model-library-"
DETAIL = CARD + "detail-"
MATRIX = "#studio-matrix-"


def utc():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def dump(name, data):
    if not isinstance(data, bytes):
        data = json.dumps(data, indent=2, ensure_ascii=False).encode()
    (args.evidence / name).write_bytes(data)


def record(action, **data):
    item = {"utc": utc(), "step": action, **data}
    result["steps"].append(item)
    print(item, flush=True)
    dump("progress.json", result)


def inputs():
    seed = args.seed
    title = f"雨巷编辑稿 {seed}"
    provider = f"微海-{seed}"
    name = f"银鲳-{seed}"
    meta = {"source": "合成回归", "description": "隔离验收", "referenceUrl": "#"}
    measures = [{"label": "k" + str(i), "format": "number", "scale": "linear", "better": "higher", "reversed": False}
                for i in range(3)]
    rows = [{"name": "试样-" + str(i), "provider": provider, "group": provider,
             "publicApi": None, "values": values} for i, values in enumerate([[0, None, 11.125], [4.25, 1.25, 7.5]])]
    chart = dict(**meta, title=title, measures=measures, rows=rows, kind="column")
    matrix = dict(chart, kind="matrix")
    rank = dict(title=title, metric="峰值", source="合成回归", sourceUrl="#", models=[
        dict(name="起点", provider=provider, score=0, cost=None, publicApi=None)])
    ranking = {"activeId": "old", "boards": [{"id": "old", "customColors": {}, "dataset": rank}]}
    raw = {
        "aa-builder-leaderboards-v2": ranking,
        "aa-builder-matrix-v2:work-test": matrix,
        "wildbench.chart-library.v1:guard": {"needsDownload": True, "source": "QA", "document": json.dumps(chart)},
        "wildbench-custom-models-v1": [{"provider": provider, "name": name}],
        "aa-builder-custom-providers-v1": {provider: {"name": provider, "color": "#1d9236", "logo": None}},
    }
    entries = [{"key": key, "raw": json.dumps(value, ensure_ascii=False)} for key, value in raw.items()]
    entries.append({"key": "aa-builder-matrix-v2:work-damaged", "raw": '\ufeff{"bad":\r\n'})
    source = f"合成来源-{seed} @ http://127.0.0.1:31111"
    return {"source": source, "entries": entries}, title, provider, name


def track(page, label):
    def response(res):
        req = res.request
        route = urlsplit(req.url).path
        if not route.startswith("/api/v1/"):
            return
        event = dict(utc=utc(), page=label, path=route, status=res.status, method=req.method,
                     library=req.headers.get("x-wildbench-library"))
        if req.method == "PUT":
            event["baseVersion"] = req.post_data_json.get("baseVersion")
            event["operation"] = req.post_data_json.get("operationId")
            event["sha256"] = hashlib.sha256(req.post_data_buffer).hexdigest()
        result["requests"].append(event)
    page.on("response", response)
    page.on("pageerror", lambda error: result["pageErrors"].append(str(error)))
    page.set_default_timeout(12000)


def connect(page, url, label):
    track(page, label)
    assert page.goto(url + "/builder/studio", wait_until="domcontentloaded").ok
    expect(page.locator("#work-connect")).to_be_visible()
    assert not any(r["page"] == label for r in result["requests"])
    page.locator("#work-connect").click()
    page.locator("#work-join").click()
    expect(page.locator("#work-session")).to_be_visible()
    assert "?" not in page.url
    return page.locator("#work-session").get_attribute("data-library-id")


def migrate(page, folder, url, packet):
    page.locator("#sample-library").click()
    file = args.evidence / "input.json"
    page.locator("#legacy-file").set_input_files(file)
    expect(page.locator("#legacy-source")).to_have_value(packet["source"])
    before = suite["logical_snapshot"](folder)
    page.locator("#legacy-file").set_input_files({"name":"bad.json","mimeType":"application/json","buffer":b"{"})
    expect(page.locator("#legacy-source")).to_have_value("")
    expect(page.locator("#legacy-preview")).to_be_disabled()
    expect(page.locator("#work-close")).to_be_enabled()
    assert suite["logical_snapshot"](folder) == before
    record("failed-replacement-clears-prior-packet", priorPreviewEnabled=False)
    page.locator("#legacy-file").set_input_files(file)
    expect(page.locator("#legacy-source")).to_have_value(packet["source"])
    page.locator("#legacy-preview").click()
    plan = page.locator("#legacy-plan")
    expect(plan.locator("[data-status=new]")).to_have_count(5)
    expect(plan.locator("[data-status=damaged]")).to_have_count(1)
    assert suite["logical_snapshot"](folder) == before
    page.screenshot(path=args.evidence / "migration-preview.png")
    page.locator("#legacy-commit").click()
    expect(page.locator("#work-feedback")).to_contain_text("迁入成功")
    batch, = suite["read_batches"](url)
    assert batch["source"] == packet["source"]
    dump("batch.json", batch)
    raw = suite["capture"](page, page.locator("#legacy-raw"))
    dump("raw.json", raw)
    restored = json.loads(raw.decode("utf-8-sig"))
    assert sorted(row["raw"] for row in restored["records"]) == sorted(row["raw"] for row in packet["entries"])
    page.locator("#legacy-preview").click()
    expect(plan.locator("[data-status=duplicate]")).to_have_count(6)
    expect(page.locator("#legacy-commit")).to_be_disabled()
    page.locator("#work-close").click()
    by_key = {entry["key"].split(":")[0]: entry["id"] for entry in batch["rows"] if entry["status"] == "new"}
    assert len(by_key) == 5
    record("explicit-only-migration", new=by_key, damaged=1, duplicate=6, originalStrings=6, batch=batch["batchId"])
    return batch["batchId"], by_key


def add_to_rank(page, url, ids, batch, title, name):
    target = ids["aa-builder-leaderboards-v2"]
    select = page.locator("#studio-board-select")
    select.select_option(target)
    expect(page.locator("#work-session")).to_have_attribute("data-work-id", target)
    old_local = suite["raw_local"](page)
    page.locator("#builder-model-library-nav").click()
    page.locator("#joined-catalog-select").select_option(batch)
    expect(page.locator("#joined-catalog-status")).to_have_attribute("data-id", ids["wildbench-custom-models-v1"])
    page.locator(CARD + "model-scope").select_option("all")
    page.locator(CARD + "category").select_option("custom")
    page.locator("[data-catalog-card]").filter(has_text=name).first.click()
    page.locator(DETAIL + "start-add").click()
    form = page.locator(DETAIL + "add-form")
    expect(form).to_be_visible()
    displayed = form.inner_text()
    page.screenshot(path=args.evidence / "ranking-target.png")
    page.locator(DETAIL + "score").fill("0")
    page.locator(DETAIL + "submit-add").click()
    expect(page.locator(DETAIL + "added")).to_be_visible()
    current = suite["qa"]["api"](url, target)
    rows = current["body"]["dataset"]["models"]
    local = suite["raw_local"](page)
    writes = [r for r in result["requests"] if r["method"] == "PUT" and r["path"].endswith("/" + target)]
    record("detail-add-to-selected", selected=target, expectedTitle=title, displayed=displayed,
           reported=page.locator(DETAIL + "added").inner_text(), localUnchanged=local == old_local,
           version=current["version"], rows=len(rows), targetPut=len(writes))
    dump("selected-after-add.json", current)
    page.screenshot(path=args.evidence / "rank-after-add.png")
    assert title in displayed and local == old_local, "model details targeted browser-local data instead of the selected library"
    assert current["version"] == 2 and len(writes) == 1 and writes[0]["status"] == 200
    assert len(rows) == 2 and rows[-1]["name"] == name and rows[-1]["score"] == 0 and rows[-1]["cost"] is None
    assert rows[-1]["rowId"] and rows[0]["rowId"] != rows[-1]["rowId"]
    assert any(item["name"]==name and item["provider"]==rows[-1]["provider"] and item["color"]=="#1d9236"
               for item in current["body"]["artwork"]["entries"])
    page.locator(DETAIL + "open-board").click()
    expect(page.locator("#studio-board-select")).to_have_value(target)
    expect(page.locator("#work-session")).to_have_attribute("data-version", "2")


def edit(page, row, col, value):
    field = page.locator(f"{MATRIX}score-{row}-{col}")
    field.fill(str(value))
    field.press("Tab")


def show_sheet(page, work):
    page.locator("#studio-mode-matrix").click()
    select = page.locator(MATRIX + "document")
    expect(select).to_be_visible()
    if select.input_value() != work:
        select.select_option(work)
    expect(select).to_have_value(work)
    status = page.locator(MATRIX + "save-status")
    expect(status).to_have_attribute("data-id", work)
    expect(status).to_have_attribute("data-version", "1")
    page.locator(MATRIX + "toggle-batch-table").click()
    expect(page.locator(MATRIX + "score-0-0")).to_have_value("0")
    expect(page.locator(MATRIX + "score-0-1")).to_have_value("")
    return status


def queue(browser, page, url, ids, identity):
    work = ids["aa-builder-matrix-v2"]
    path = "work-items/" + work
    raw_local = suite["raw_local"](page)
    a = show_sheet(page, work)
    other = browser.new_page(viewport={"width": 1700, "height": 1050}, reduced_motion="reduce")
    assert connect(other, url, "writer") == identity
    b = show_sheet(other, work)
    # Hold an actual HTTP PUT from the first page while a second UI commits.
    # Confirm the first page can still accept a new input before the retry.
    held = []
    def intercept(route):
        if route.request.method == "PUT" and not held:
            held.append(route)
        else:
            route.continue_()
    page.route("**/" + path, intercept)
    edit(page, 0, 2, 91.75)
    for _ in range(100):
        if held:
            break
        page.wait_for_timeout(25)
    assert held and held[0].request.post_data_json["baseVersion"] == 1
    expect(a).to_have_attribute("data-state", "saving")
    expect(page.locator(MATRIX + "export-project")).to_be_disabled()
    expect(page.locator(MATRIX + "new")).to_be_disabled()
    edit(page, 1, 0, 83.625)
    edit(other, 1, 1, 56.375)
    expect(b).to_have_attribute("data-version", "2")
    held[0].continue_()
    expect(a).to_have_attribute("data-version", "4", timeout=15000)
    page.unroute("**/" + path, intercept)
    expect(a).to_have_attribute("data-state", "saved")
    snap = suite["fetch"](url, path)
    data = suite["document"](snap)
    values = [row["values"] for row in data["spec"]["rows"]]
    assert values == [[0, None, 91.75], [83.625, 56.375, 7.5]], values
    requests = [r for r in result["requests"] if r["method"] == "PUT" and r["path"].endswith("/" + work)]
    assert [(r["status"], r["baseVersion"]) for r in requests] == [(200, 1), (409, 1), (200, 2), (200, 3)], requests
    record("queued-rebase", id=work, version=snap["version"], cells=values,
           bases=[r["baseVersion"] for r in requests], statuses=[r["status"] for r in requests])
    dump("queued-rebase.json", snap)
    page.screenshot(path=args.evidence / "queued-rebase.png")
    # IDs must track surviving rows/columns, and add operations must mint new IDs.
    row_ids, col_ids = data["rowIds"], data["columnIds"]
    page.locator(MATRIX + "add-row").click()
    expect(a).to_have_attribute("data-version", "5")
    page.locator(MATRIX + "remove-row-1").click()
    expect(a).to_have_attribute("data-version", "6")
    page.locator(MATRIX + "inspector-columns").click()
    page.locator(MATRIX + "add-col").click()
    expect(a).to_have_attribute("data-version", "7")
    page.locator(MATRIX + "remove-col-0").click()
    expect(a).to_have_attribute("data-version", "8")
    changed = suite["document"](suite["fetch"](url, path))
    assert changed["rowIds"][0] == row_ids[0] and changed["rowIds"][1] not in row_ids
    assert changed["columnIds"][:2] == col_ids[1:] and changed["columnIds"][2] not in col_ids
    assert changed["spec"]["rows"][0]["values"] == [None, 91.75, None]
    assert suite["raw_local"](page) == raw_local
    record("structural-identities", rows=changed["rowIds"], columns=changed["columnIds"])
    # An edit based on the now-deleted row is never applied to its replacement.
    edit(other, 1, 2, 52.875)
    expect(b).to_have_attribute("data-state", "failed")
    recovery = other.locator(MATRIX + "export-unsaved-0")
    raw = suite["capture"](other, recovery)
    dump("stale-matrix-draft.json", raw)
    original = json.loads(raw.decode("utf-8-sig"))
    assert original["spec"]["rows"][1]["values"] == [4.25, 56.375, 52.875]
    assert suite["fetch"](url, path)["version"] == 8
    expect(other.locator(MATRIX + "export-project")).to_be_disabled()
    other.locator("#work-session").click()
    expect(other.locator("#work-leave")).to_have_count(0)
    expect(other.locator("dialog[open] [role=alert]")).to_be_visible()
    other.keyboard.press("Escape")
    other.locator(MATRIX + "discard-unsaved-0").click()
    other.locator(MATRIX + "reload-draft").click()
    expect(b).to_have_attribute("data-version", "8")
    record("stale-row-rejected", unchangedVersion=8, preservedDraft=52.875)
    return work


def rollback_guard(page, url, batch, packet):
    if page.locator(MATRIX + "save-status").count():
        page.locator("#studio-mode-ranking").click()
    page.locator("#sample-library").click()
    before = suite["inventory"](url)
    suite["rollback"](page, batch, False)
    expect(page.locator("#work-close")).to_be_enabled()
    assert suite["inventory"](url) == before
    # A different source is independently reversible; the old retained strings and
    # the newly edited version in the first batch must remain intact.
    second = {"source": packet["source"].replace("31111", "3000"), "entries": [packet["entries"][1]]}
    dump("second-source.json", second)
    page.locator("#legacy-file").set_input_files(args.evidence / "second-source.json")
    expect(page.locator("#legacy-source")).to_have_value(second["source"])
    page.locator("#legacy-preview").click()
    expect(page.locator("#legacy-plan [data-status=new]")).to_have_count(1)
    page.locator("#legacy-commit").click()
    expect(page.locator("#work-feedback")).to_contain_text("迁入成功")
    other, = [b for b in suite["read_batches"](url) if b["source"] == second["source"]]
    assert len(suite["inventory"](url)) == len(before) + 1
    suite["rollback"](page, other["batchId"], True)
    expect(page.locator("#work-feedback")).to_contain_text("已回退此批")
    assert suite["inventory"](url) == before
    retained, = [b for b in suite["read_batches"](url) if b["batchId"] == other["batchId"]]
    assert retained["rolledBack"]
    raw = suite["capture"](page, page.locator("#legacy-raw"))
    assert json.loads(raw.decode("utf-8-sig"))["records"][0]["raw"] == second["entries"][0]["raw"]
    dump("second-after-rollback.json", raw)
    record("rollback-protection", edited=409, second=200, preservedHeads=len(before), secondRawRetained=True)


def exercise(browser, folder, url):
    packet, title, _, name = inputs()
    dump("input.json", packet)
    page = browser.new_page(viewport={"width": 1670, "height": 1080}, reduced_motion="reduce")
    identity = connect(page, url, "primary")
    batch, ids = migrate(page, folder, url, packet)
    if args.part in ("all", "add"):
        add_to_rank(page, url, ids, batch, title, name)
    if args.part in ("all", "queue"):
        queue(browser, page, url, ids, identity)
    rollback_guard(page, url, batch, packet)
    assert not result["pageErrors"], result["pageErrors"]
    for row in result["requests"]:
        if not row["path"].endswith("/internal/identity") and row["path"].startswith(("/api/v1/work-", "/api/v1/migrations")):
            assert row["library"] == identity, row


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Assertions required")
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--app", type=Path, default=ROOT / ".next/standalone")
    cli.add_argument("--seed", type=int, required=True)
    cli.add_argument("--evidence", type=Path, required=True)
    cli.add_argument("--part", choices=["all", "add", "queue"], default="all")
    args = cli.parse_args()
    args.app = args.app.resolve()
    args.evidence = args.evidence.resolve()
    args.evidence.mkdir(parents=True, exist_ok=False)
    args.expected_version = json.loads((args.app / "package.json").read_text())["version"]
    suite = runpy.run_path(str(ROOT / "scripts/work-library-v2.py"), init_globals={"args": args})
    result = dict(start=utc(), build=(args.app / ".next/BUILD_ID").read_text().strip(), seed=args.seed,
                  command=sys.argv, steps=[], requests=[], pageErrors=[], exit=1)
    try:
        with TemporaryDirectory() as t, sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
            record("production", build=result["build"], browser=browser.version)
            folder = Path(t) / ("ordinary-guard-" + str(args.seed))
            try:
                with suite["installed"](args.app, folder) as url:
                    exercise(browser, folder, url)
                result["exit"] = 0
            except BaseException:
                for i, context in enumerate(browser.contexts):
                    for j, page in enumerate(context.pages):
                        try:
                            dump(f"failed-{i}-{j}.json", {"url": page.url, "text": page.locator("body").inner_text()[:3500]})
                            page.screenshot(path=args.evidence / f"failed-{i}-{j}.png", timeout=2000)
                        except Exception:
                            pass
                raise
    except BaseException:
        result["error"] = traceback.format_exc()
        raise
    finally:
        result["end"] = utc()
        dump("result.json", result)
        print("END", result["end"], "exit", result["exit"])
