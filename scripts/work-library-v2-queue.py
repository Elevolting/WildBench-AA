"""M1.2/M1.4/M4.1. Use Playwright network controls on isolated test server only."""
import argparse
import json
import os
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import time
from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name("work-library-acceptance.py")))
ID = qa["ID"]
API = qa["api"]


def wait(page, condition):
    deadline = time.monotonic() + 10
    while not condition():
        if time.monotonic() >= deadline:
            raise AssertionError(page.locator("#studio-ranking-save-status").inner_text())
        page.wait_for_timeout(60)


def run(page, url, report):
    path = url + qa["ROUTE"] + "/" + ID
    state = {"next": None, "pending": None}
    writes = []
    def intercept(route):
        if route.request.method != "PUT":
            route.continue_()
            return
        payload = route.request.post_data_json
        writes.append(payload)
        action, state["next"] = state["next"], None
        if action == "drop":
            result = route.fetch()
            assert result.status == 200
            report["lostResponseCommitted"] = result.json()["snapshot"]["version"]
            route.abort("failed")
        elif action == "hold":
            state["pending"] = route
        else:
            route.continue_()
    page.route(path, intercept)
    def hold():
        state["pending"] = None
        state["next"] = "hold"
    def release():
        state["pending"].continue_()
        state["pending"] = None
    def saved():
        expect(page.locator("#studio-ranking-save-status")).to_have_attribute("data-state", "saved")
    # Simulate response loss *after* the real Hono service has accepted a save.
    state["next"] = "drop"
    qa["edit"](page, "score", 73.625)
    wait(page, lambda: len(writes) >= 2)
    saved()
    assert len(writes) == 2 and writes[0] == writes[1] and report["lostResponseCommitted"] == 2
    assert API(url)["version"] == 2
    report["retry"] = [x["operationId"] for x in writes]
    print("PASS lost PUT response: identical replay, one revision")
    # Enter more text while the first save is held open; board switch must remain locked.
    hold()
    qa["edit"](page, "score", 74.375)
    wait(page, lambda: state["pending"])
    select = page.locator("#studio-board-select")
    expect(select).to_be_disabled()
    report["switchBlocked"] = select.input_value()
    qa["edit"](page, "cost", 7.25)
    expect(select).to_have_value(ID)
    release()
    snap = qa["persisted"](page, url, 74.375, 7.25)
    report["queuedVersion"] = snap["version"]
    assert snap["version"] == 4
    expect(select).to_be_enabled()
    select.select_option("other")
    expect(page.locator("#studio-model-score-0")).to_have_value("32")
    assert API(url, "other")["version"] == 1
    select.select_option(ID)
    expect(page.locator("#studio-model-score-0")).to_have_value("74.375")
    print("PASS queue kept both writes; switch held, other board unmodified")
    # Perform another edit to ensure undo has a current target after an explicit board change.
    qa["edit"](page, "score", 70)
    qa["persisted"](page, url, 70, 7.25)
    hold()
    page.locator("#studio-undo").click()
    wait(page, lambda: state["pending"])
    back = page.locator('a[href="/builder"]').first
    back.click(no_wait_after=True)
    assert "/builder/studio" in page.url
    release()
    wait(page, lambda: qa["first"](API(url))["score"] == 74.375)
    page.wait_for_url(url + "/builder")
    report["undoBeforeLeave"] = API(url)["version"]
    assert qa["first"](API(url))["cost"] == 7.25
    assert report["undoBeforeLeave"] == 6
    if report["ordinary"]:
        expect(page.locator("#work-session")).to_have_attribute("data-work-id", ID)
        expect(page.locator("#work-session")).to_have_attribute("data-version", "6")
    assert not report["dialogs"]
    print("PASS immediate overview navigation after undo saved the pending version")


def keyboard(page, url, report):
    # Chromium composition protocol, not a physical OS IME.
    title = page.locator("#studio-title-input")
    title.fill("QA")
    title.press("End")
    title.press("Space")
    cdp = page.context.new_cdp_session(page)
    cdp.send("Input.imeSetComposition", {"text": "汉字", "selectionStart": 2, "selectionEnd": 2})
    cdp.send("Input.insertText", {"text": "汉字"})
    title.press("Escape")
    expect(title).to_have_value("QA 汉字")
    title.press("Tab")
    wait(page, lambda: API(url)["body"]["dataset"]["title"] == "QA 汉字")
    report["composition"] = title.input_value()
    print("PASS Chromium composition, literal space and Escape retain title")
    initial = API(url)
    initial_ids = [x["rowId"] for x in initial["body"]["dataset"]["models"]]
    button = page.get_by_test_id("studio-delete-model-0")
    button.focus()
    try:
        page.keyboard.down("Enter")
        wait(page, lambda: API(url)["version"] > initial["version"])
        for _ in range(6):
            page.keyboard.down("Enter")
    finally:
        page.keyboard.up("Enter")
    expect(page.locator("#studio-ranking-save-status")).to_have_attribute("data-state", "saved")
    page.wait_for_timeout(300)
    result = API(url)
    remaining = [x["rowId"] for x in result["body"]["dataset"]["models"]]
    assert remaining == initial_ids[1:] and result["version"] == initial["version"] + 1
    report["heldEnterRows"] = [len(initial_ids), len(remaining)]
    print("PASS held Enter: 1 initial and 6 repeat keydowns remove exactly one row")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", type=Path, required=True)
    parser.add_argument("--part", choices=["run", "keyboard", "both"], default="both")
    parser.add_argument("--ordinary", action="store_true", help="Use the ordinary Studio selector and retain its library in Overview")
    args = parser.parse_args()
    args.evidence.mkdir(parents=True, exist_ok=False)
    failures = []
    with TemporaryDirectory() as t, sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
        for case in (run, keyboard):
            if args.part not in (case.__name__, "both"):
                continue
            with qa["server"](Path(t) / case.__name__, web=True) as url, browser.new_context(viewport={"width": 1500, "height": 950}) as context:
                report = {"browser": browser.version, "build": (qa["ROOT"] / ".next/standalone/.next/BUILD_ID").read_text().strip()}
                API(url, ID, {"baseVersion": 0, "operationId": "test-default", "body": qa["fixture"]()})
                other = qa["fixture"]()
                other["id"] = "other"
                other["dataset"]["models"][0]["score"] = 32
                API(url, "other", {"baseVersion": 0, "operationId": "other-create", "body": other})
                if args.ordinary:
                    page = context.new_page()
                    page.set_default_timeout(12000)
                    page.goto(url + "/builder/studio", wait_until="domcontentloaded")
                    page.locator("#work-connect").click()
                    page.locator("#work-join").click()
                    page.locator("#work-session").wait_for()
                    batch = page.locator("#studio-ranking-batch-table")
                    if batch.get_attribute("aria-expanded") == "false": batch.click()
                    page.locator("#studio-model-score-0").wait_for()
                else:
                    page = qa["join"](context, url)
                report.update({"ordinary":args.ordinary, "entry":page.url, "dialogs":[]})
                def dismiss(dialog):
                    report["dialogs"].append(dialog.message)
                    dialog.dismiss()
                page.on("dialog", dismiss)
                try:
                    case(page, url, report)
                except Exception as error:
                    import traceback
                    traceback.print_exc()
                    failures.append(case.__name__)
                    report["failure"] = str(error)
                    page.screenshot(path=args.evidence / (case.__name__ + ".png"))
                finally:
                    report["finalURL"] = page.url
                    (args.evidence / (case.__name__ + ".json")).write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    assert not failures, failures
