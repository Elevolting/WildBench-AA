"""Production UI and local service regression on synthetic data, no installed profiles."""
from argparse import ArgumentParser
import csv
from contextlib import contextmanager
from hashlib import sha256
from io import StringIO
import json
import os
from pathlib import Path
import re
import runpy
from shutil import copytree
import sqlite3
import subprocess
from tempfile import TemporaryDirectory
from urllib.request import Request

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name("work-library-acceptance.py")))
ROOT = qa["ROOT"]
STORE = "aa-builder-leaderboards-v2"
MATRIX = "aa-builder-matrix-v2"


def emit(name, data):
    if args.evidence:
        path = args.evidence / name
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False, indent=2).encode()
        path.write_bytes(data)


def fetch(url, path):
    request = Request(url + "/api/v1/" + path, headers={"X-WildBench-Sample": "1"})
    with qa["OPENER"].open(request, timeout=8) as response:
        return json.load(response)


def inventory(url):
    entries = []
    for group in ("work-library", "work-items"):
        for row in fetch(url, group)["items"]:
            item = fetch(url, group + "/" + row["id"])
            assert item["version"] == row["version"]
            entries.append(item)
    by_id = {item["id"]: item for item in entries}
    assert len(entries) == len(by_id)
    return by_id


def logical_snapshot(folder):
    # Independent of HTTP responses; compares DB records, not checkpoint-dependent file bytes.
    with sqlite3.connect((folder / "workspace.sqlite").as_uri() + "?mode=ro", uri=True) as db:
        return list(db.iterdump())


@contextmanager
def installed(package, folder):
    build = (package / ".next/BUILD_ID").read_text().strip()
    env = dict(os.environ, PORT="0", WILDBENCH_SAMPLE_DIR=str(folder),
               WILDBENCH_SAMPLE_MODE="existing" if (folder / "workspace.sqlite").is_file() else "new")
    proc = subprocess.Popen(["node", "server.js"], cwd=package, env=env, stdout=subprocess.PIPE, text=True)
    try:
        for line in proc.stdout:
            port = re.search(r"port: (\d+)", line)
            if port:
                url = "http://127.0.0.1:" + port[1]
                health = fetch(url, "health")
                assert health == {"version": args.expected_version, "buildId": build}, health
                emit("health.json", health)
                yield url
                return
        raise RuntimeError("The isolated standalone copy did not start.")
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        proc.stdout.close()


def raw_local(page):
    return page.evaluate("""([rank,matrix]) => Object.fromEntries(Object.entries(localStorage)
        .filter(([k])=>k===rank || k===matrix || k.startsWith(matrix+':')))""", [STORE, MATRIX])


def capture(page, control):
    with page.expect_download() as pending:
        control.click()
    return pending.value.path().read_bytes()


def legacy(context, url, label):
    page = context.new_page()
    page.set_default_timeout(15000)
    assert page.goto(url + "/builder/studio", wait_until="domcontentloaded").ok
    page.locator("#studio-ranking-batch-table").click()
    qa["edit"](page, "score", 67.5)
    page.wait_for_function("k => JSON.parse(localStorage.getItem(k))?.boards[0].dataset.models[0].score === 67.5", arg=STORE)
    page.locator("#studio-mode-matrix").click()
    for name in ("publish", "wai"):
        path = ROOT / f"tests/work-library-v2-{name}.json"
        page.locator("#studio-matrix-project-file").set_input_files(path)
        page.locator("#studio-matrix-import-copy").click()
        page.locator("#studio-matrix-import-preview").wait_for(state="hidden")
        data = capture(page, page.locator("#studio-matrix-export-project"))
        exported = json.loads(data.decode("utf-8-sig"))
        assert exported["spec"]["rows"] == json.loads(path.read_text(encoding="utf-8"))["spec"]["rows"]
        emit(f"{label}-browser-{name}.json", data)
        if name == "publish":
            published = capture(page, page.locator("#studio-matrix-export-csv"))
            rows = list(csv.reader(StringIO(published.decode("utf-8-sig"))))
            assert rows[1:] == [["Complete", "QA", "0", "60", "90", "50", "3/3"]], rows
            emit(f"{label}-browser-published.csv", published)
    records = raw_local(page)
    assert STORE in records and sum(key.startswith(MATRIX + ":") for key in records) >= 2
    emit(label + "-isolated-input.json", records)
    page.close()
    print("PASS", label, "browser-only: 67.5, matrix WAI v2, CSV 0/60/90 weighted 50 coverage 3/3")
    return records


def assert_preserved(page, records, label):
    assert raw_local(page) == records, "existing browser sample changed"
    emit(label + "-browser-source-hashes.json", {key: sha256(value.encode()).hexdigest() for key, value in records.items()})
    print("PASS", label, "unchanged ranking and matrix localStorage strings", len(records))


def browser_mode(context, url, label):
    records = legacy(context, url, label)
    p = qa["join"](context, url)
    assert_preserved(p, records, label)
    p.close()



def enter(context, url):
    page = qa["join"](context, url)
    page.locator("#sample-library").click()
    page.locator("#legacy-source").wait_for()
    return page


def read_batches(url):
    return fetch(url, "migrations")["batches"]


def preview(page, folder, source, duplicate=False):
    before = logical_snapshot(folder)
    page.locator("#legacy-source").fill(source)
    with page.expect_response(lambda r: r.url.endswith("/migrations/preview")) as pending:
        page.locator("#legacy-preview").click()
    assert pending.value.ok, pending.value.text()
    entries = pending.value.request.post_data_json["entries"]
    plan = page.locator("#legacy-plan")
    expect(plan.locator("[data-status=duplicate]" if duplicate else "[data-status=new]")).to_have_count(6 if duplicate else 5)
    expect(plan.locator("[data-status=damaged]")).to_have_count(0 if duplicate else 1)
    if duplicate:
        expect(page.locator("#legacy-commit")).to_be_disabled()
    assert logical_snapshot(folder) == before, "preview modified SQLite"
    return {row["key"]: row["raw"] for row in entries}


def commit(page, url, source, entries):
    with page.expect_response(lambda r: r.url.endswith("/migrations/commit")) as pending:
        page.locator("#legacy-commit").click()
    assert pending.value.ok, pending.value.text()
    batch, = [batch for batch in read_batches(url) if batch["source"] == source]
    select = page.locator("#legacy-batch")
    select.select_option(batch["batchId"])
    raw = capture(page, page.locator("#legacy-raw"))
    archive = json.loads(raw.decode("utf-8-sig"))
    assert archive["source"] == source
    # A legacy store can split into records with a :board or :provider suffix.
    for key, value in entries.items():
        assert any((r["key"] == key or r["key"].startswith(key + ":")) and r["raw"] == value
                   for r in archive["records"]), key
    broken, = [r for r in archive["records"] if r["body"] is None]
    assert broken["raw"] and broken.get("reason")
    emit(source + "-archive.json", raw)
    ids = {row["id"] for row in batch["rows"] if row["status"] == "new"}
    assert len(ids) == 5 and not batch["rolledBack"]
    return batch["batchId"], ids, archive


def rollback(page, batch_id, should_succeed):
    page.locator("#legacy-batch").select_option(batch_id)
    page.locator("#rollback-ack").check()
    with page.expect_response(lambda r: "/migrations/" in r.url and r.request.method == "POST") as pending:
        page.locator("#legacy-rollback").click()
    assert pending.value.status == (200 if should_succeed else 409), pending.value.text()


def document(item):
    return json.loads(item["body"]["document"])


def inspect_items(page, url, ids):
    all_items = inventory(url)
    items = [all_items[i] for i in ids]
    board, = [x for x in items if "dataset" in x["body"]]
    rows = board["body"]["dataset"]["models"]
    assert any(r.get("hidden") and r["cost"] == 7.25 for r in rows)
    assert any(r["score"] == 99 and r.get("originalMeasurement", {}).get("score") == 65 for r in rows)
    assert sorted(x["body"]["kind"] for x in items if x != board) == ["asset", "chart", "matrix", "matrix"]
    by_kind = {}
    for item in items:
        if item == board:
            continue
        page.locator("#work-items").select_option(item["id"])
        raw = capture(page, page.locator("#work-export"))
        assert json.loads(raw.decode("utf-8-sig")) == item
        original = capture(page, page.locator("#work-document"))
        assert json.loads(original.decode("utf-8-sig")) == document(item)
        kind = item["body"]["kind"]
        if kind == "matrix":
            draft = document(item)
            rows = draft["spec"]["rows"]
            if len(rows) == 3:
                kind = "publish"
                assert draft["completeOnly"] and rows[2]["hidden"] and rows[1]["values"][1] is None
                assert rows[0]["values"] == [0, 82, 91.2]
                data = capture(page, page.locator("#work-publish"))
                csv_rows = list(csv.reader(StringIO(data.decode("utf-8-sig"))))
                assert len(csv_rows) == 2 and csv_rows[1][-5:-2] == ["0", "82", "91.2"], csv_rows
                assert csv_rows[1][-1] == "3/3" and abs(float(csv_rows[1][-2]) - (0 + 82 + 91.2) / 3) < 1e-12
                print("PASS M7 published CSV", csv_rows[1])
                emit("sqlite-published.csv", data)
            else:
                kind = "wai"
                assert any("WAI v2" in r["name"] and r["values"] == [74.375, None, None, None] for r in rows)
        assert kind not in by_kind
        by_kind[kind] = item["id"]
        emit("sqlite-" + kind + ".json", raw)
        emit(kind + "-editable.json", original)
    assert sorted(by_kind) == ["asset", "chart", "publish", "wai"]
    print("PASS hidden row, 99/65, WAI v2, full matrix 3 rows vs CSV 1 row, chart/asset export")
    return by_kind


def save_title(page, url, item_id, title, conflict=False):
    if not conflict:
        page.locator("#work-items").select_option(item_id)
        if title.endswith("chart"):
            page.locator("#work-theme").select_option("dark")
        if title.endswith("publish"):
            page.locator("#work-cell-1-1").fill("0")
        page.locator("#work-title").fill(title)
    else:
        expect(page.locator("#work-title")).to_have_value(title)
    with page.expect_response(lambda r: r.request.method == "PUT" and r.url.endswith("/work-items/" + item_id)) as pending:
        page.locator("#work-save").click()
    assert pending.value.status == (409 if conflict else 200), pending.value.text()
    item = inventory(url)[item_id]
    if conflict:
        draft = capture(page, page.locator("#work-draft"))
        assert title.encode() in draft and title not in item["body"]["document"]
        emit("conflict-draft.json", draft)
    else:
        assert title in item["body"]["document"] and item["version"] == 2
        if title.endswith("chart"):
            assert document(item)["libraryAppearance"]["theme"] == "dark"
        if title.endswith("publish"):
            assert document(item)["spec"]["rows"][1]["values"][1] == 0
        assert json.loads(capture(page, page.locator("#work-export")).decode("utf-8-sig")) == item
    return item


def run_v2(root, a, b):
    # Copy to a different path including spaces and non-ASCII; no source tree at runtime.
    package = root / "WildBench 安装副本"
    copytree(ROOT / ".next/standalone", package)
    folder = root / "isolated sample"
    with installed(package, folder) as url:
        print("PASS fresh standalone copy", fetch(url, "health"))
        a_old, b_old = legacy(a, url, "chromium"), legacy(b, url, "firefox")
        assert not inventory(url) and not read_batches(url)
        pa = enter(a, url)
        initial = inventory(url)
        assert list(initial) == [qa["ID"]]
        src_a, src_b = "Chromium-A", "Firefox-B"
        entries = preview(pa, folder, src_a)
        batch_a, ids_a, archived = commit(pa, url, src_a, entries)
        first = inventory(url)
        assert set(first) == set(initial) | ids_a
        assert preview(pa, folder, src_a, duplicate=True) == entries
        assert len(read_batches(url)) == 1 and inventory(url) == first
        print("PASS SQLite preview no logical write, confirmation, exact raw archive and duplicate blocking")
        ids = inspect_items(pa, url, ids_a)
        pb = enter(b, url)
        assert preview(pb, folder, src_b) == entries
        batch_b, ids_b, raw_b = commit(pb, url, src_b, entries)
        assert not ids_a.intersection(ids_b) and set(inventory(url)) == set(first) | ids_b
        rollback(pb, batch_b, True)
        assert inventory(url) == first
        assert next(x for x in read_batches(url) if x["batchId"] == batch_b)["rolledBack"]
        pb.locator("#legacy-batch").select_option(batch_b)
        assert json.loads(capture(pb, pb.locator("#legacy-raw")).decode("utf-8-sig")) == raw_b
        print("PASS same keys different sources; rollback removes B only; original archive remains")
        pb.close()
        pb = enter(b, url)
        pb.locator("#work-items").select_option(ids["chart"])
        pb.locator("#work-title").fill("Firefox-retained")
        for kind in ("publish", "asset", "chart"):
            save_title(pa, url, ids[kind], "Chromium-" + kind)
        before = inventory(url)
        save_title(pb, url, ids["chart"], "Firefox-retained", conflict=True)
        assert inventory(url) == before
        rollback(pa, batch_a, False)
        assert inventory(url) == before
        assert not next(x for x in read_batches(url) if x["batchId"] == batch_a)["rolledBack"]
        print("PASS title changes; stale edit retained as draft; rollback blocked after edit")
        assert_preserved(pa, a_old, "chromium")
        assert_preserved(pb, b_old, "firefox")
        batches = read_batches(url)
        emit("batches.json", batches)
        emit("final-items.json", before)
        pa.close()
        pb.close()
    with installed(package, qa["restore"](folder)) as url:
        assert inventory(url) == before and read_batches(url) == batches
        restored = enter(b, url)
        restored.locator("#legacy-batch").select_option(batch_a)
        assert json.loads(capture(restored, restored.locator("#legacy-raw")).decode("utf-8-sig")) == archived
        restored.close()
        print("PASS fresh restore: items, versions, batch state, archived originals")
    assert not list(package.rglob("*.sqlite*"))


def migrate_api(url, action, payload, status=200):
    from urllib.error import HTTPError
    request = Request(url + "/api/v1/migrations/" + action, data=json.dumps(payload).encode(),
                      headers={"X-WildBench-Sample": "1", "Content-Type": "application/json"})
    try:
        response = qa["OPENER"].open(request, timeout=8)
    except HTTPError as error:
        response = error
    with response:
        response_body = json.load(response)
        assert response.status == status, (action, response.status, response_body)
        return response_body


def append_regression(root):
    # The raw container changes when another project is appended. Only the new item is new.
    with qa["server"](root / "append") as url:
        inputs = json.loads((ROOT / "tests/work-library-v2-chromium-isolated-input.json").read_text(encoding="utf-8"))
        archive = json.loads(inputs[STORE])
        asset = {"Alpha": {"color": "#ffcc00", "logo": None}}
        def preview_container():
            data = {"source": "browser-append", "entries": [
                {"key": STORE, "raw": json.dumps(archive)},
                {"key": "aa-builder-custom-providers-v1", "raw": json.dumps(asset)}]}
            plan = migrate_api(url, "preview", data)
            return dict(data, planId=plan["planId"]), [r["status"] for r in plan["rows"]]
        first, results = preview_container()
        assert results == ["new", "new"]
        migrate_api(url, "commit", first)
        before = inventory(url)
        archive["boards"].append({**archive["boards"][0], "id": "new-board"})
        asset["Beta"] = {"color": "#9900aa", "logo": None}
        second, results = preview_container()
        assert results == ["duplicate", "new", "duplicate", "new"], results
        second_batch = migrate_api(url, "commit", second)
        assert len(inventory(url)) == 4
        asset["Alpha"]["color"] = "#004477"
        changed, results = preview_container()
        assert results == ["duplicate", "duplicate", "conflict", "duplicate"]
        migrate_api(url, "commit", changed, 409)
        migrate_api(url, second_batch["batchId"] + "/rollback", {})
        assert inventory(url) == before
        emit("append-regression.json", second_batch)
        print("PASS grouped leaderboard and provider append, changed asset conflict, selective rollback")


def preflight(root):
    # These are only test outputs created with the v1.1.2 sample checkpoint, never user profiles.
    folder = root / "legacy-api"
    with qa["server"](folder) as url:
        for name in ("chromium", "firefox"):
            path = ROOT / f"tests/work-library-v2-{name}-isolated-input.json"
            inputs = json.loads(path.read_text(encoding="utf-8"))
            bad = "\ufeff{损坏\x00\r\n"
            entries = [{"key": k, "raw": v} for k, v in inputs.items()] + [{"key": MATRIX + ":work-bad", "raw": bad}]
            payload = {"source": "old-" + name, "entries": entries}
            before = logical_snapshot(folder)
            plan = migrate_api(url, "preview", payload)
            assert logical_snapshot(folder) == before
            assert sorted(row["status"] for row in plan["rows"]) == ["damaged", "new", "new", "new"], plan
            body = dict(payload, planId=plan["planId"])
            wrong = dict(body, source="wrong")
            migrate_api(url, "commit", wrong, 409)
            assert logical_snapshot(folder) == before
            batch = migrate_api(url, "commit", body)
            assert migrate_api(url, "commit", body) == batch
            fetched = fetch(url, "migrations/" + batch["batchId"] + "/raw")
            assert sorted(r["raw"] for r in fetched["records"]) == sorted([*inputs.values(), bad])
            rows = [x["body"] for x in fetched["records"] if x["body"]]
            board, = [r for r in rows if "dataset" in r]
            assert board["dataset"]["models"][0]["score"] == 67.5
            specs = [json.loads(r["document"])["spec"] for r in rows if r.get("kind") == "matrix"]
            assert len(specs) == 2
            for spec in specs:
                ref = "publish" if len(spec["rows"]) == 3 else "wai"
                fixture = json.loads((ROOT / f"tests/work-library-v2-{ref}.json").read_text(encoding="utf-8"))
                assert spec["rows"] == fixture["spec"]["rows"]
            assert all(r["status"] == "duplicate" for r in migrate_api(url, "preview", payload)["rows"])
            print("PASS", name, "legacy v1.1.2 checkpoint persisted strings -> v2 HTTP, exact bad raw, replay and stale plan")
        assert len(inventory(url)) == 6 and len(read_batches(url)) == 2


def main(root):
    if not args.browser_only:
        preflight(root)
        append_regression(root)
    if args.api_only:
        return
    with sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as chrome, \
            pw.firefox.launch(executable_path=os.getenv("QA_FIREFOX")) as firefox:
        print("Chromium", chrome.version, "Firefox", firefox.version)
        errors = []
        with chrome.new_context(viewport={"width": 1500, "height": 950}) as a, \
                firefox.new_context(viewport={"width": 1500, "height": 950}) as b:
            for context in (a, b):
                context.on("page", lambda page: page.on("pageerror", lambda error: errors.append(str(error))))
            if args.browser_only:
                with qa["server"](root / "sample", web=True) as url:
                    browser_mode(a, url, "chromium")
                    browser_mode(b, url, "firefox")
            else:
                run_v2(root, a, b)
            assert not errors, errors


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Do not use Python -O: assertions are required")
    parser = ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--api-only", action="store_true", help="Check the API using synthetic historical browser fixtures")
    mode.add_argument("--browser-only", action="store_true", help="Check legacy browser compatibility only")
    parser.add_argument("--expected-version", default=json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"])
    parser.add_argument("--evidence", type=Path, help="New, non-existing evidence directory")
    args = parser.parse_args()
    if args.evidence:
        args.evidence.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory(prefix="wildbench-v2-") as temp:
        main(Path(temp))
