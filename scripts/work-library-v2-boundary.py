"""M1.4 local configuration and opt-in checks. Never uses a supplied workstation path."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

qa = runpy.run_path(str(Path(__file__).with_name("work-library-acceptance.py")))
ROOT = qa["ROOT"]
ENV = {k: v for k, v in os.environ.items() if not k.startswith("WILDBENCH_")}
ENV["PORT"] = "0"


def start(folder=None, profile=None, mode=None):
    env = ENV.copy()
    if folder is not None:
        env["WILDBENCH_SAMPLE_DIR"] = str(folder)
    if profile:
        env["WILDBENCH_PROFILE"] = profile
    if mode:
        env["WILDBENCH_SAMPLE_MODE"] = mode
    return subprocess.Popen(["node", ".next/standalone/server.js"], cwd=ROOT, env=env,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)


@contextmanager
def service(*args):
    proc = start(*args)
    log = []
    try:
        for line in proc.stdout:
            log.append(line)
            matched = re.search(r"port: (\d+)", line)
            if matched:
                yield "http://127.0.0.1:" + matched[1]
                return
        raise AssertionError(log)
    finally:
        proc.terminate()
        proc.wait(timeout=8)
        proc.stdout.close()


def refused(folder, profile, mode, message):
    proc = start(folder, profile, mode)
    try:
        output = proc.communicate(timeout=5)[0]
        assert proc.returncode and message in output, output
        print("PASS startup refused:", message)
    finally:
        if proc.poll() is None:
            proc.terminate()
            proc.wait(timeout=5)


def boundary(root, browser):
    preview, dev = root / "preview", root / "development"
    refused(preview, "preview", None, "MISSING_LIBRARY")
    assert not preview.exists()
    with service() as url:
        with browser.new_context() as context:
            page = context.new_page()
            requested = []
            page.on("request", lambda req: requested.append(req.url) if qa["ROUTE"] in req.url else None)
            page.goto(url + "/builder/studio")
            page.locator("#studio-ranking-batch-table").wait_for()
            assert not requested
            page.locator("#work-connect").click()
            alert = page.locator('p[role="alert"]')
            expect(alert).to_contain_text("此本机服务没有启用工作库")
            assert len(requested) == 1 and requested[0].endswith("/work-library/internal/identity")
            expect(page.locator("#work-join")).to_have_count(0)
            assert not preview.exists()
            print("PASS ordinary explicit join unavailable:", alert.inner_text())
            requested.clear()
            page.goto(url + "/builder/studio?work=sample")
            page.locator("#join-sample").wait_for()
            assert not requested
            page.locator("#join-sample").click()
            alert = page.locator('p[role="alert"]')
            expect(alert).to_contain_text("无法连接工作库")
            print("PASS legacy explicit join unavailable:", alert.inner_text())
            assert requested and not preview.exists()
            print("PASS disabled service: default browser route independent, explicit join reports unavailable")
    with service(preview, "preview", "new") as url:
        with browser.new_context() as context:
            p = qa["join"](context, url)
            qa["edit"](p, "score", 71.25)
            qa["persisted"](p, url, 71.25, 26.54)
            qa["api"](url, "", headers={"X-WildBench-Sample": ""}, status=403)
            qa["api"](url, "", headers={"Origin": "https://example.invalid"}, status=403)
            qa["api"](url, "", headers={"Sec-Fetch-Site": "cross-site"}, status=403)
    refused(preview, "development", "existing", "different profile")
    refused(preview, "preview", "new", "Existing library")
    with service(dev, "development", "new") as url:
        with browser.new_context() as context:
            p = qa["join"](context, url)
            expect(p.locator("#studio-model-score-0")).to_have_value("65")
            qa["edit"](p, "score", 66.125)
            qa["persisted"](p, url, 66.125, 26.54)
    for folder, profile, value in [(preview, "preview", 71.25), (dev, "development", 66.125)]:
        with service(folder, profile, "existing") as url:
            assert qa["first"](qa["api"](url))["score"] == value
    print("PASS independent profiles after restart and request boundary")
    return {"preview": 71.25, "development": 66.125, "disabledJoin": "unavailable",
            "crossProfile": "refused", "missing": "refused", "newOverExisting": "refused"}


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", required=True, type=Path)
    args = parser.parse_args()
    args.evidence.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory() as temp, sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
        report = boundary(Path(temp), browser)
        report["build"] = (ROOT / ".next/standalone/.next/BUILD_ID").read_text().strip()
        report["browser"] = browser.version
        (args.evidence / "boundary.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
