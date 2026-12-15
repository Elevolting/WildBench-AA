"""One seven-row isolated board across browser Studio, overview, PK, JSON/CSV/PNG."""
import argparse
import csv
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
from PIL import Image
from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name("work-library-acceptance.py")))
service = runpy.run_path(str(Path(__file__).with_name("work-library-v2-boundary.py")))["service"]
STORE = "aa-builder-leaderboards-v2"
SCORES = [65, 97, 73, 54, 80, 61, 100]
COLORS = ["#164BCD", "#19B581", "#EB523F", "#9D4621", "#9E53BC", "#157986", "#DE7D2C"]
TOP = [0, 1, 4, 2, 5]


def fixture():
    models = [{"name": f"Model{i}", "provider": "Team" + str(i), "rowId": f"item-{i}",
               "score": score, "cost": 7.25, "publicApi": None,
               "customColor": COLORS[i], **({"hidden": True} if i == 6 else {})} for i, score in enumerate(SCORES)]
    models[0].update(ci=2.5, votes=1234, originalMeasurement={"score": 65, "ci": 2.5, "votes": 1234,
                     "source": "QA", "sourceUrl": "#", "cost": 7.25})
    models[1].update(ci=1.25, votes=2468)
    return {"activeId": "qa", "boards": [{"id": "qa", "updatedAt": "2026-12-12T00:00:00Z", "customColors": {},
             "dataset": {"title": "QA Book", "metric": "Score", "source": "QA", "sourceUrl": "#", "models": models}}]}


def download(page, selector, name):
    with page.expect_download(timeout=32000) as event:
        page.locator(selector).click()
    raw = event.value.path().read_bytes()
    (args.evidence / name).write_bytes(raw)
    return raw


def pixels(raw, expected):
    image = Image.open(BytesIO(raw)).convert("RGB")
    data = {rgb: count for count, rgb in image.getcolors(maxcolors=image.width * image.height)}
    counts = [data.get(tuple(bytes.fromhex(color[1:])), 0) for color in COLORS]
    print("PNG sentinel counts", counts, "expected", expected)
    assert {i for i, n in enumerate(counts) if n > 20} == set(expected), counts
    return counts


def routes(browser, url):
    with browser.new_context(viewport={"width": 1500, "height": 950}) as context:
        page = context.new_page()
        errors, requests = [], []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on("request", lambda req: requests.append(req.url) if "/api/v1/work-" in req.url or "/api/v1/migrations" in req.url else None)
        for suffix, target in [("", "#builder-main-card"), ("/studio", "#studio-ranking-batch-table"),
                               ("/charts", "#library-chart-body"), ("/models", "[data-catalog-grid]")]:
            assert page.goto(url + "/builder" + suffix).ok
            page.locator(target).first.wait_for(timeout=15000)
            toggle = page.locator("#workspace-theme-toggle")
            old = toggle.get_attribute("aria-label")
            toggle.click()
            expect(toggle).not_to_have_attribute("aria-label", old)
            toggle.click()
            expect(toggle).to_have_attribute("aria-label", old)
        assert not errors and not requests, (errors, requests)
        return {"routes": 4, "themeCycles": 4, "workRequests": requests, "errors": errors}


def publication(page, url, report):
    page.goto(url + "/builder")
    source = fixture()
    (args.evidence / "input.json").write_text(json.dumps(source, indent=2), encoding="utf-8")
    page.evaluate("([k,s])=>localStorage.setItem(k,s)", [STORE, json.dumps(source)])
    page.goto(url + "/builder/studio")
    page.locator("#studio-ranking-batch-table").click()
    expect(page.locator("#studio-model-score-0")).to_have_value("65")
    qa["edit"](page, "score", 99)
    page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).boards[0].dataset.models[0].score===99", arg=STORE)
    page.locator("#studio-top-n").click()
    page.locator('#studio-top-n-list [data-value="5"]').click()
    expect(page.locator("#studio-top-n")).to_have_attribute("data-value", "5")
    names = ["Model" + str(i) for i in TOP]
    expect(page.locator("#studio-export-csv")).to_have_attribute("title", "下载发布名单的 5 项")
    rows = list(csv.reader(StringIO(download(page, "#studio-export-csv", "studio.csv").decode("utf-8-sig"))))
    assert [r[0] for r in rows[1:]] == names, rows
    for field, val in [("票数", "2468"), ("置信区间半宽", "1.25")]:
        col = rows[0].index(field)
        assert rows[1][col] == "" and rows[2][col] == val
    page.goto(url + "/builder")
    page.locator("#builder-score-selection").click()
    page.locator('#builder-score-selection-list [data-value="5"]').click()
    expect(page.locator("#builder-score-selection")).to_have_attribute("data-value", "5")
    table = page.locator("#builder-ranking tbody tr[data-model]")
    expect(table).to_have_count(5)
    assert table.evaluate_all("rows=>rows.map(r=>r.dataset.model)") == names
    text = table.first.inner_text()
    assert "已编辑" in text and "原始分数 65" in text and "±2.5" not in text and "1,234 票" not in text, text
    report["table"] = table.all_inner_texts()
    page.locator("#builder-ranking").screenshot(path=args.evidence / "table.png")
    published = json.loads(download(page, "#builder-export-publication", "published.json").decode("utf-8-sig"))
    assert [r["name"] for r in published["models"]] == names
    full = json.loads(download(page, "#builder-export", "editable.json").decode("utf-8-sig"))
    assert len(full["models"]) == 7 and full["models"][-1]["hidden"]
    first = full["models"][0]
    assert first["score"] == 99 and "votes" not in first and "ci" not in first
    for key in ["score", "votes", "ci"]:
        assert first["originalMeasurement"][key] == source["boards"][0]["dataset"]["models"][0][key]
    print("PASS 65 -> 99 provenance; CI/votes only on historical value; Top 5 table, CSV, JSON; 7 editable")
    report["png"] = pixels(download(page, "#builder-export-png", "rank.png"), TOP)
    for index, side in [(0, "left"), (3, "right")]:
        table.nth(index).locator(f'[data-testid^="pk-{side}-"]').click()
    page.locator("#builder-pk-open").click()
    for side, index in [("A", 0), ("B", 3)]:
        expect(page.get_by_test_id("compare-card-" + side)).to_contain_text(names[index])
    report["pk"] = pixels(download(page, "#builder-export-png", "pk.png"), [TOP[0], TOP[3]])
    pk = json.loads(download(page, "#builder-export-publication", "pk-publication.json").decode("utf-8-sig"))
    report["pkPublication"] = [m["name"] for m in pk["models"]]
    assert report["pkPublication"] == names
    page.locator("#builder-publication-scope").click()
    page.locator('#builder-publication-scope-list [data-value="all"]').click()
    expect(page.locator("#builder-publication-scope")).to_have_attribute("data-value", "all")
    expect(table.first).to_have_attribute("data-model", "Model6")
    assert table.count() == 5
    print("PASS PK selected two from same five; all-scope includes hidden high score")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", required=True, type=Path)
    parser.add_argument("--part", choices=["both", "routes", "publication"], default="both")
    args = parser.parse_args()
    args.evidence.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory() as t, sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
        report = {"build": (qa["ROOT"] / ".next/standalone/.next/BUILD_ID").read_text().strip(), "browser": browser.version}
        try:
            if args.part != "publication":
                with service() as url:
                    report["disabled"] = routes(browser, url)
            with qa["server"](Path(t) / "test", web=True) as url:
                if args.part != "publication":
                    report["enabled"] = routes(browser, url)
                    print("PASS four non-opt-in routes, themes, enabled and disabled")
                if args.part != "routes":
                    page = browser.new_page(viewport={"width": 1540, "height": 1000}, reduced_motion="reduce")
                    page.set_default_timeout(12000)
                    try:
                        publication(page, url, report)
                    except Exception:
                        page.screenshot(path=args.evidence / "failure.png")
                        raise
        finally:
            (args.evidence / "publication-result.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
