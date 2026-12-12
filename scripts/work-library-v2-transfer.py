"""M2/M3 opt-in transfer through the real production file picker; no personal artwork."""
import argparse
import base64
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import random
import runpy
from tempfile import TemporaryDirectory
from PIL import Image
from playwright.sync_api import expect, sync_playwright

suite = runpy.run_path(str(Path(__file__).with_name("work-library-v2.py")))
qa = suite["qa"]
bad = "\ufeff{残缺样例\x00\r\n"


def packet(path):
    # Deterministic high-entropy image, valid RGB PNG rather than padding in an extension field.
    edge = 1700
    im = Image.frombytes("RGB", (edge, edge), random.Random(20261213).randbytes(edge * edge * 3))
    buffer = BytesIO()
    im.save(buffer, "PNG", compress_level=0)
    data = buffer.getvalue()
    assert len(data) > 8 * 1024**2
    logo = "data:image/png;base64," + base64.b64encode(data).decode()
    providers = {"LargeQA": {"color": "#135BA1", "logo": logo, "alias": "合成大图"}}
    payload = {"source": "Resume-A", "entries": [
        {"key": "aa-builder-custom-providers-v1", "raw": json.dumps(providers, ensure_ascii=False)},
        {"key": "aa-builder-matrix-v2:work-bad", "raw": bad}]}
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    return data


def choose(context, url, path, port):
    page = suite["enter"](context, url)
    page.set_default_timeout(45000)
    page.locator("#legacy-file").set_input_files(path)
    expect(page.locator("#work-feedback")).to_contain_text("已读取样例包", timeout=15000)
    expect(page.locator("#legacy-source")).to_have_value("Resume-A")
    page.locator("#legacy-origin").select_option(f"http://localhost:{port}")
    return page


def run(browser, root, report):
    folder, path = root / "sample", root / "large.json"
    data = packet(path)
    report.update(pngBytes=len(data), packetBytes=path.stat().st_size, pngSha256=sha256(data).hexdigest())
    print("Synthetic PNG, packet", len(data), path.stat().st_size)
    with qa["server"](folder, web=True) as url, browser.new_context() as context:
        p = choose(context, url, path, 3000)
        before = suite["logical_snapshot"](folder)
        held = []
        def pause(route):
            if route.request.method == "PUT" and route.request.post_data_json["n"] == 1:
                held.append(route)
            else:
                route.continue_()
        p.route("**/migrations/stage/*", pause)
        p.locator("#legacy-preview").click()
        for _ in range(300):
            if held:
                break
            p.wait_for_timeout(50)
        assert held, p.locator("#work-feedback").inner_text()
        p.locator("#legacy-pause").click()
        expect(p.locator("#work-feedback")).to_contain_text("已暂停")
        # Resolve the test-only interception after the UI has acknowledged user cancellation.
        held[0].abort("aborted")
        p.unroute("**/migrations/stage/*", pause)
        assert suite["logical_snapshot"](folder) == before
        report["paused"] = p.locator("#work-feedback").inner_text()
        p.screenshot(path=args.evidence / "paused.png")
        print("PASS paused during second chunk without changing workspace")
    with qa["server"](folder, web=True) as url, browser.new_context() as context:
        p = choose(context, url, path, 3000)
        parts = []
        def trace(r):
            if "/migrations/stage/" in r.url and r.method == "PUT":
                parts.append(r.post_data_json["n"])
        p.on("request", trace)
        before = suite["logical_snapshot"](folder)
        p.locator("#legacy-preview").click()
        expect(p.locator("#legacy-plan [data-status=new]")).to_have_count(1, timeout=45000)
        expect(p.locator("#legacy-plan [data-status=damaged]")).to_have_count(1)
        assert parts and parts == list(range(1, len(parts)+1)), parts
        report["resumedPartsZeroBased"] = parts.copy()
        assert suite["logical_snapshot"](folder) == before
        p.screenshot(path=args.evidence / "resumed.png")
        print("PASS resumed after service/browser context restart; sent parts", parts)
        p.locator("#legacy-commit").click()
        p.locator("#legacy-raw").wait_for()
        assert parts == report["resumedPartsZeroBased"]
        summary, = suite["read_batches"](url)
        assert summary["source"] == "Resume-A @ http://localhost:3000"
        raw = suite["capture"](p, p.locator("#legacy-raw"))
        archive = json.loads(raw.decode("utf-8-sig"))
        assert [r["raw"] for r in archive["records"]] == [r["raw"] for r in json.loads(path.read_text(encoding="utf-8"))["entries"]]
        damaged = suite["capture"](p, p.get_by_role("button", name="单独下载坏件", exact=False))
        assert json.loads(damaged.decode("utf-8-sig")) == bad
        (args.evidence / "damaged-string.json").write_bytes(damaged)
        exported = json.loads(suite["capture"](p, p.locator("#work-document")).decode("utf-8-sig"))
        actual = base64.b64decode(exported["logo"].split(",", 1)[1], validate=True)
        assert actual == data
        with Image.open(BytesIO(actual)) as image:
            image.load()
            assert image.size == (1700, 1700)
        report["editableSha256"] = sha256(actual).hexdigest()
        print("PASS original bulk archive, standalone broken string, editable asset PNG exact")
        # A small disk-backed legacy fixture tests final source-change detection without repeating the large transfer.
        small = root / "small.json"
        old = json.loads((qa["ROOT"] / "tests/work-library-v2-chromium-isolated-input.json").read_text(encoding="utf-8"))
        small.write_text(json.dumps({"source": "Resume-A", "entries": [{"key": k, "raw": v} for k,v in old.items()]}), encoding="utf-8")
        p.locator("#legacy-file").set_input_files(small)
        expect(p.locator("#work-feedback")).to_contain_text("已读取样例包")
        p.locator("#legacy-origin").select_option("http://localhost:31111")
        p.locator("#legacy-preview").click()
        expect(p.locator("#legacy-plan [data-status=new]")).to_have_count(3)
        small.write_text("{}", encoding="utf-8")
        p.locator("#legacy-commit").click()
        expect(p.locator("#work-feedback")).to_contain_text("原件已变化")
        assert len(suite["read_batches"](url)) == 1
        report["changed"] = p.locator("#work-feedback").inner_text()
        print("PASS file changed after preview: commit refused")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", type=Path, required=True)
    args = parser.parse_args()
    args.evidence.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory() as t, sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
        report = {"build": (qa["ROOT"] / ".next/standalone/.next/BUILD_ID").read_text().strip(), "browser": browser.version}
        try:
            run(browser, Path(t), report)
        finally:
            (args.evidence / "transfer.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
