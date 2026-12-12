"""Smoke-test four default routes and keep an isolated browser sample separate from SQLite."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import expect, sync_playwright
import os
import runpy

qa = runpy.run_path(str(Path(__file__).with_name("work-library-acceptance.py")))
key = "aa-builder-leaderboards-v2"
errors, requests = [], []

if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O; assertions required")
    with TemporaryDirectory(prefix="work-isolation-") as root, qa["server"](Path(root) / "sample", web=True) as url:
        with sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
            context = browser.new_context(viewport={"width": 1500, "height": 950})
            context.on("page", lambda p: p.on("pageerror", lambda error: errors.append(str(error))))
            context.on("request", lambda r: requests.append(r.url) if qa["ROUTE"] in r.url else None)
            page = context.new_page()
            page.set_default_timeout(12000)
            print("Chromium", browser.version)
            for path, selector in [("", "#builder-main-card"), ("/charts", "#library-chart-body"),
                                   ("/models", "[data-catalog-grid]"), ("/studio", "#studio-ranking-batch-table")]:
                assert page.goto(url + "/builder" + path, wait_until="domcontentloaded").ok
                page.locator(selector).first.wait_for()
                toggle = page.locator("#workspace-theme-toggle")
                before = toggle.get_attribute("aria-label")
                toggle.click()
                expect(toggle).not_to_have_attribute("aria-label", before)
                toggle.click()
                expect(toggle).to_have_attribute("aria-label", before)
                print("PASS /builder" + path, "render, theme toggle and return")
            page.locator("#studio-ranking-batch-table").click()
            qa["edit"](page, "score", 67.5)
            page.wait_for_function("key => JSON.parse(localStorage.getItem(key))?.boards?.[0].dataset.models[0].score === 67.5", arg=key)
            local = page.evaluate("key => localStorage.getItem(key)", key)
            assert not requests and qa["api"](url, "") == {"items": []}
            sample = qa["join"](context, url)
            expect(sample.locator("#studio-model-score-0")).to_have_value("65")
            qa["edit"](sample, "score", 74.375)
            qa["persisted"](sample, url, 74.375, 26.54)
            assert sample.evaluate("key => localStorage.getItem(key)", key) == local
            sample.locator("#inspector-tab-axes").click()
            assert sample.locator('input[type=file][aria-label^="上传"]').count() == 0
            page.reload(wait_until="domcontentloaded")
            page.locator("#studio-ranking-batch-table").click()
            expect(page.locator("#studio-model-score-0")).to_have_value("67.5")
            assert qa["first"](qa["api"](url))["score"] == 74.375
            assert not errors, errors
            print("PASS local 67.5 reload vs shared 74.375; raw local leaderboard unchanged, no page errors")
