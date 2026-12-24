"""Run after npm run build. Only isolated synthetic browser storage and loopback requests."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import runpy
from urllib.request import Request
from playwright.sync_api import sync_playwright, expect

qa = runpy.run_path(str(Path(__file__).with_name("work-library-acceptance.py")))
root = qa["ROOT"]
fixture = root / "tests/work-pack-synthetic.json"
bundled = json.loads((root / "src/backend/work-library/pack-builtin.json").read_text())
synthetic = json.loads(fixture.read_text())
evidence = os.getenv("QA_PACK_EVIDENCE")


def fetch(url, path):
    req = Request(url + "/api/v1/" + path, headers={"X-WildBench-Sample": "1"})
    with qa["OPENER"].open(req, timeout=10) as res:
        return json.load(res)


def enter(browser, url, mobile=False):
    context = browser.new_context(viewport={"width": 390 if mobile else 1400, "height": 844})
    context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url + "/") else route.abort())
    if mobile:
        page = context.new_page()
        page.set_default_timeout(6000)
        page.goto(url + "/builder/studio?work=sample", wait_until="domcontentloaded")
        page.locator("#join-sample").click()
        page.wait_for_load_state("networkidle")
        if evidence:
            page.screenshot(path=str(Path(evidence) / "mobile-entry.png"))
        page.get_by_role("button", name="工具", exact=True).click()
    else:
        page = qa["join"](context, url)
    page.locator("#sample-library").click()
    page.locator("#packs-load").click()
    expect(page.locator("#packs-select")).to_be_visible()
    return page


def capture(page, name):
    if evidence:
        page.locator("#packs-create").scroll_into_view_if_needed()
        page.screenshot(path=str(Path(evidence) / (name + ".png")))


def snapshot(page):
    with page.expect_download() as pending:
        page.locator("#sample-export").click()
    return json.loads(pending.value.path().read_bytes())


with TemporaryDirectory(prefix="wildbench-pack-ui-") as tmp, sync_playwright() as p:
    directory = Path(tmp) / "isolated"
    with p.chromium.launch(executable_path=os.environ.get("QA_CHROMIUM")) as browser:
        with qa["server"](directory, web=True) as url:
            print("build", fetch(url, "health"))
            page = enter(browser, url)
            untouched = qa["api"](url)
            expect(page.locator("#packs-select")).to_have_value(bundled["sha256"])
            page.locator("#packs-create").click()
            expect(page.get_by_text("已用该版测量值新建单榜", exact=False)).to_be_visible()
            page.locator("#work-close").click()
            before = snapshot(page)
            assert before["body"]["packSource"]["sha256"] == bundled["sha256"]
            assert before["body"]["dataset"]["models"][0]["score"] == 65
            qa["edit"](page, "score", 99)
            expect(page.locator("#studio-ranking-save-status")).to_have_attribute("data-state", "saved")
            edited = snapshot(page)
            row = edited["body"]["dataset"]["models"][0]
            assert row["score"] == 99 and row["originalMeasurement"]["score"] == 65
            page.locator("#sample-library").click()
            page.locator("#packs-load").click()
            page.locator("#packs-file").set_input_files(fixture)
            expect(page.locator("#packs-select")).to_have_value(synthetic["sha256"])
            assert fetch(url, "packs")["active"] == bundled["sha256"]
            page.locator("#packs-activate").click()
            expect(page.locator("#packs-create")).to_be_enabled()
            capture(page, "pack-active")
            with page.expect_download() as out:
                page.locator("#packs-export").click()
            assert json.loads(out.value.path().read_bytes()) == synthetic
            page.locator("#packs-create").click()
            expect(page.get_by_text("已用该版测量值新建单榜", exact=False)).to_be_visible()
            page.locator("#work-close").click()
            added = snapshot(page)
            assert added["body"]["dataset"]["models"][0]["score"] == 74.375
            assert added["id"] != edited["id"]
            assert qa["api"](url, edited["id"]) == edited and qa["api"](url) == untouched
            page.context.close()
            print("PASS install without auto-switch, activation, export, independent rankings, manual 99 vs original 65")
        with qa["server"](directory, web=True) as url:
            page = enter(browser, url, True)
            expect(page.locator("#packs-select")).to_have_value(synthetic["sha256"])
            page.locator("#packs-select").select_option(bundled["sha256"])
            page.locator("#packs-activate").click()
            expect(page.locator("#packs-create")).to_be_enabled()
            assert fetch(url, "packs")["active"] == bundled["sha256"]
            assert qa["api"](url, edited["id"]) == edited and qa["api"](url, added["id"]) == added
            capture(page, "pack-return-mobile")
            page.context.close()
            print("PASS restart, mobile rollback, both snapshots intact")
