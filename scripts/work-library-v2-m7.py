"""M7: rank/price filters, round trip through paste, and visual identity sentinels."""
from argparse import ArgumentParser
import base64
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
ROOT = qa["ROOT"]
KEY = "aa-builder-leaderboards-v2"
COLORS = [(239, 13, 129), (22, 225, 159)]


def download(page, selector, filename):
    with page.expect_download(timeout=30000) as event:
        page.locator(selector).click()
    raw = event.value.path().read_bytes()
    (args.evidence / filename).write_bytes(raw)
    return raw


def budget(page, url):
    source = json.loads((ROOT / "tests/work-library-v2-chromium-isolated-input.json").read_text(encoding="utf-8"))
    stored = json.loads(source[KEY])
    board = stored["boards"][0]
    board["dataset"] = {
        "title": "QA Budget", "metric": "误差", "sortDirection": "asc", "source": "QA", "sourceUrl": "#",
        "costLabel": "每任务成本（USD）",
        "models": [{"name": f"Probe{i}", "provider": "QA", "score": score, "cost": cost,
                    "publicApi": None, "rowId": f"qa-{i}"} for i, (cost, score) in enumerate([(.45, 7), (.20, 2), (.15, 2)])],
    }
    page.goto(url + "/builder")
    page.evaluate("([key,value]) => localStorage.setItem(key, value)", [KEY, json.dumps(stored)])
    page.reload()
    rows = page.locator("#builder-ranking tbody tr[data-model]")
    expect(rows).to_have_count(3)
    current = rows.evaluate_all("rows=>rows.map(r=>[r.dataset.model,r.cells[0].innerText])")
    print("ties", current)
    assert current[0][0] in ["Probe1", "Probe2"] and current[0][1] == current[1][1] == "01" and current[2][0] == "Probe0"
    page.locator("#builder-budget").fill("0.20")
    expect(rows).to_have_count(2)
    kept = rows.evaluate_all("rows=>rows.map(r=>r.dataset.model)")
    assert sorted(kept) == ["Probe1", "Probe2"]
    page.locator("#builder-ranking").screenshot(path=args.evidence / "budget.png")
    board["dataset"]["costLabel"] = "每百万 Token（USD）"
    page.evaluate("([key,value]) => localStorage.setItem(key, value)", [KEY, json.dumps(stored)])
    page.reload()
    expect(page.locator("#builder-budget")).to_have_value("0.20")
    expect(page.locator("#builder-empty-results")).to_be_visible()
    assert not rows.count()
    print("PASS ties, lower-first, budget USD/task 0.20, non-task rate excluded")
    return {"ranks": current, "kept": kept, "tokenRows": 0}


def matrix(page, url, draft):
    page.goto(url + "/builder/studio")
    page.locator("#studio-mode-matrix").click()
    page.locator("#studio-matrix-project-file").set_input_files({
        "name": "same-name.json", "mimeType": "application/json", "buffer": json.dumps(draft).encode()})
    page.locator("#studio-matrix-import-copy").click()
    page.locator("#studio-matrix-import-preview").wait_for(state="hidden")


def fixture():
    data = json.loads((ROOT / "tests/work-library-v2-publish.json").read_text(encoding="utf-8"))
    data["completeOnly"] = False
    data["presentation"]["viewMode"] = "table"
    data["spec"]["measures"][1]["better"] = "lower"
    data["spec"]["rows"] = []
    for i, rgb in enumerate(COLORS):
        image = BytesIO()
        Image.new("RGB", (22, 22), rgb).save(image, format="PNG")
        provider = ["North", "South"][i]
        data["artwork"]["logos"].append("data:image/png;base64," + base64.b64encode(image.getvalue()).decode())
        data["artwork"]["entries"].append({"name": "Twin", "provider": provider, "logo": i, "color": ["#6844AA", "#1177BB"][i]})
        data["spec"]["rows"].append({"name": "Twin", "group": provider, "provider": provider,
            "values": [[0, 82, 91.2], [74.375, 5.03125, 0]][i], "publicApi": None})
    return data


def icons(page, data, name):
    scope = "#studio-matrix-preview "
    if name == "table":
        controls = page.locator(scope + "tbody tr")
    else:
        page.locator("#studio-matrix-tab-radar").click()
        controls = page.locator(scope + '[data-testid^="chart-series-"]')
    expect(controls).to_have_count(2)
    pairs = controls.evaluate_all("""rows=>rows.map(r=>[r.innerText, r.querySelector('image')?.getAttribute('href')])""")
    print("Checking", name, [(s, bool(icon)) for s, icon in pairs])
    for provider, expected in zip(["North", "South"], data["artwork"]["logos"]):
        assert any(provider in text and icon == expected for text, icon in pairs), provider
    page.locator("#studio-matrix-preview").screenshot(path=args.evidence / (name + "-screen.png"))


def visual(page, url):
    data = fixture()
    (args.evidence / "twins-input.json").write_text(json.dumps(data, indent=2), encoding="utf-8")
    matrix(page, url, data)
    icons(page, data, "table")
    icons(page, data, "radar")
    page.evaluate("document.fonts.ready")
    raw = download(page, "#studio-matrix-export-png", "radar.png")
    image = Image.open(BytesIO(raw)).convert("RGB")
    colors = {color: n for n, color in image.getcolors(maxcolors=image.width * image.height)}
    counts = {str(color): colors.get(color, 0) for color in COLORS}
    print("Radar PNG sentinel pixels", counts)
    assert min(counts.values()) > 15
    full = json.loads(download(page, "#studio-matrix-export-project", "twins-full.json").decode("utf-8-sig"))
    assert full["spec"]["rows"] == data["spec"]["rows"]
    matrix(page, url, full)
    icons(page, data, "restored-radar")
    print("PASS two providers, table, radar, exported PNG and re-imported editable document")
    return {"pixels": counts, "dimensions": list(image.size)}


def paste(page, url):
    data = fixture()
    matrix(page, url, data)
    raw = download(page, "#studio-matrix-export-csv", "mixed-direction.csv").decode("utf-8-sig")
    parsed = list(csv.reader(StringIO(raw)))
    assert len(parsed) == 3 and "越低越好" in parsed[0][3]
    page.locator("#studio-matrix-toggle-paste").click()
    page.locator("#studio-matrix-paste-input").fill(raw)
    page.locator("#studio-matrix-paste-keep-measures").uncheck()
    with page.expect_response(lambda r: r.url.endswith("/matrices/import")) as pending:
        page.locator("#studio-matrix-paste-apply").click()
    assert pending.value.ok, pending.value.text()
    result = pending.value.json()
    assert [m["better"] for m in result["measures"]] == ["higher", "lower", "higher"]
    rows = {r["provider"]: r["values"] for r in result["rows"]}
    assert rows == {"North": [0, 82, 91.2], "South": [74.375, 5.03125, 0]}, rows
    page.locator("#studio-matrix-paste-input").wait_for(state="hidden", timeout=5000)
    after = json.loads(download(page, "#studio-matrix-export-project", "after-paste.json").decode("utf-8-sig"))
    assert {r["provider"]: r["values"] for r in after["spec"]["rows"]} == rows
    assert [m["better"] for m in after["spec"]["measures"]] == ["higher", "lower", "higher"]
    print("PASS CSV and pasted document preserve zero, fractions and mixed directions")
    return rows


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    parser = ArgumentParser()
    parser.add_argument("--evidence", required=True, type=Path)
    parser.add_argument("--part", choices=["visual", "budget", "paste", "all"], default="all")
    args = parser.parse_args()
    args.evidence.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory() as t, qa["server"](Path(t) / "db", web=True) as url, sync_playwright() as pw, \
            pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
        report = {"browser": browser.version, "build": (ROOT / ".next/standalone/.next/BUILD_ID").read_text().strip()}
        failures = []
        for test in (budget, visual, paste):
            if args.part not in ("all", test.__name__):
                continue
            page = browser.new_page(viewport={"width": 1540, "height": 1000}, reduced_motion="reduce")
            page.set_default_timeout(10000)
            try:
                report[test.__name__] = test(page, url)
            except Exception as error:
                import traceback
                traceback.print_exc()
                failures.append(test.__name__)
                report[test.__name__] = str(error)
                page.screenshot(path=args.evidence / (test.__name__ + "-failure.png"))
            finally:
                page.close()
                (args.evidence / "m7.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        assert not failures, failures
