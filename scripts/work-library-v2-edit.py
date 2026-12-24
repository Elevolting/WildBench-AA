"""Exercise the saved chart and matrix, then compare their exports after backup/restore."""
import argparse
import csv
import base64
from hashlib import sha256
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
from PIL import Image, ImageChops
from playwright.sync_api import expect, sync_playwright

suite = runpy.run_path(str(Path(__file__).with_name("work-library-v2.py")))
qa = suite["qa"]


def download(page, selector, name):
    raw = suite["capture"](page, page.locator("#" + selector))
    (args.evidence / name).write_bytes(raw)
    return raw


def saved(page):
    expect(page.locator("#work-refresh")).to_be_enabled()
    expect(page.locator("#work-export")).to_be_visible()


def new(page, kind, title):
    page.locator("#center-kind").select_option(kind)
    page.locator("#center-title").fill(title)
    page.locator("#center-create").click()
    expect(page.locator("#work-title")).to_have_value(title)
    saved(page)
    return page.locator("#work-items").input_value()


def export_png(page, label):
    page.evaluate("document.fonts.ready")
    raw = download(page, "work-png", label + ".png")
    im = Image.open(BytesIO(raw)).convert("RGB")
    assert im.width > 300 and im.height > 200 and len(im.getcolors(im.width * im.height)) > 50
    return im


def run(browser, directory):
    report = {"browser": browser.version}
    with qa["server"](directory, web=True) as url, browser.new_context(viewport={"width": 1520, "height": 1000}) as ctx:
        report.update(suite["fetch"](url, "health"))
        page = suite["enter"](ctx, url)
        chart = new(page, "chart", "验证图卡")
        page.locator("#work-theme").select_option("dark")
        expect(page.locator("#work-png")).to_have_count(0)
        page.locator("#work-save").click()
        saved(page)
        before = export_png(page, "dark-edited")
        report["dimensions"] = list(before.size)
        doc = json.loads(download(page, "work-document", "chart.json").decode("utf-8-sig"))
        assert doc["libraryAppearance"]["theme"] == "dark"
        assert doc["title"] == "验证图卡" and [r["values"] for r in doc["rows"]] == [[50], [75]]
        print("PASS chart: dirty not published, saved dark theme and series, PNG", before.size)
        matrix = new(page, "matrix", "验证权重")
        page.get_by_label("M1 权重", exact=True).fill("2")
        expect(page.locator("#work-publish")).to_have_count(0)
        page.locator("#work-save").click()
        saved(page)
        rows = list(csv.reader(StringIO(download(page, "work-publish", "weights.csv").decode("utf-8-sig"))))
        assert len(rows) == 2 and rows[1][-1] == "3/3" and abs(float(rows[1][-2]) - 43.3) < 1e-10, rows
        report["result"] = rows[1]
        if args.icons:
            original = new(page, "asset", "素材一")
            checked = {}
            for fmt in ("PNG", "JPEG", "WEBP"):
                buffer = BytesIO()
                Image.new("RGB", (36, 36), (33, 170, 241)).save(buffer, format=fmt)
                data = buffer.getvalue()
                page.locator("#work-icon").set_input_files({"name": "图片." + fmt.lower(),
                    "mimeType": "image/" + fmt.lower(), "buffer": data})
                expect(page.locator("#work-save")).to_be_enabled()
                page.locator("#work-title").press("Control+Enter")
                saved(page)
                snapshot = suite["inventory"](url)[original]
                logo = suite["document"](snapshot)["logo"]
                assert base64.b64decode(logo.split(",")[1]) == data
                checked[fmt] = sha256(data).hexdigest()
            assert snapshot["version"] == 4
            page.locator("#work-icon").set_input_files({"name": "损坏.png", "mimeType": "image/png", "buffer": b"qa broken"})
            expect(page.locator("#work-feedback")).to_contain_text("无法读取图标")
            assert suite["inventory"](url)[original] == snapshot
            page.locator("#center-list").select_option(original)
            page.locator("#center-copy").click()
            expect(page.locator("#work-title")).to_have_value("素材一 副本")
            saved(page)
            copy_id = page.locator("#work-items").input_value()
            assert copy_id != original
            page.locator("#center-list").select_option(original)
            page.locator("#center-trash").click()
            expect(page.locator("#work-feedback")).to_contain_text("已移入回收站")
            page.locator("#center-list").select_option(copy_id)
            portable = json.loads(download(page, "center-portable", "asset-copy.json").decode("utf-8-sig"))
            assert portable["id"] == copy_id and suite["document"](portable)["logo"] == logo
            report["assetDigests"] = checked
            print("PASS PNG/JPEG/WebP, Ctrl+Enter, broken upload rejected, copy exports after original trashed")
        prior = suite["inventory"](url)
        assert prior[chart]["version"] == prior[matrix]["version"] == 2
        print("PASS 2:1:1 weights on 0,82,91.2:", rows[1])
    restored = qa["restore"](directory)
    with qa["server"](restored, web=True) as url, browser.new_context(viewport={"width": 1520, "height": 1000}) as ctx:
        page = suite["enter"](ctx, url)
        assert suite["inventory"](url) == prior
        page.locator("#work-items").select_option(chart)
        expect(page.locator("#work-theme")).to_have_value("dark")
        after = export_png(page, "dark-restored")
        assert before.size == after.size
        report["changedBoundingBox"] = ImageChops.difference(before, after).getbbox()
        assert json.loads(download(page, "work-document", "chart-restored.json").decode("utf-8-sig")) == doc
        page.locator("#work-items").select_option(matrix)
        expect(page.get_by_label("M1 权重", exact=True)).to_have_value("2")
        assert list(csv.reader(StringIO(download(page, "work-publish", "weights-restored.csv").decode("utf-8-sig")))) == rows
        print("PASS restored documents and CSV, PNG difference bbox", report["changedBoundingBox"])
        page.get_by_label("M1 权重", exact=True).fill("1")
        page.locator("#work-save").click()
        saved(page)
        assert suite["inventory"](url)[matrix]["version"] == 3
        report["restoredEditedVersion"] = 3
        print("PASS resumed editing from backup, v3")
    (args.evidence / "edit.json").write_text(json.dumps(report, indent=2), encoding="utf-8")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", type=Path, required=True)
    parser.add_argument("--icons", action="store_true", help="Verify PNG, JPEG, WebP and Ctrl+Enter")
    args = parser.parse_args()
    args.evidence.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory() as t, sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
        run(browser, Path(t) / "隔离库")
