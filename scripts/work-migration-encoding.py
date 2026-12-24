"""An invalid UTF-8 byte in legacy content must not silently mutate an archived original."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
import traceback
from playwright.sync_api import expect, sync_playwright

def utc():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")

def probe(directory, url, browser):
    page = browser.new_page(viewport={"width":1500,"height":990})
    page.set_default_timeout(10000)
    responses = report["responses"]
    page.on("response",lambda r: responses.append([utc(),r.request.method,r.url.removeprefix(url),r.status]) if "/api/v1/" in r.url else None)
    assert page.goto(url+"/builder/studio",wait_until="domcontentloaded").ok
    expect(page.locator("#work-connect")).to_be_visible()
    assert not responses
    page.locator("#work-connect").click()
    page.locator("#work-join").click()
    expect(page.locator("#work-session")).to_be_visible()
    page.locator("#sample-library").click()
    expected="原件-"+str(a.seed)+"-\ufffd\r\n"
    content = json.dumps({"source":"旧稿-"+str(a.seed), "entries":[{"key":"aa-builder-matrix-v2:work-broken","raw":expected}]},ensure_ascii=False).encode("utf-8-sig")
    invalid=content.replace(b"\xef\xbf\xbd",b"\xff")
    def choose(data):
        page.locator("#legacy-file").set_input_files(dict(name="legacy.json",mimeType="application/json",buffer=data))
        expect(page.locator("#work-close")).to_be_enabled()
    choose(content)
    page.locator("#legacy-preview").click()
    expect(page.locator("#legacy-plan [data-status=damaged]")).to_have_count(1)
    expect(page.locator("#legacy-commit")).to_be_enabled()
    snapshot = suite["logical_snapshot"](directory)
    choose(invalid)
    report.update(validSha256=sha256(content).hexdigest(),invalidSha256=sha256(invalid).hexdigest(),
                  message=page.locator("#work-feedback").inner_text(), disabled=page.locator("#legacy-preview").is_disabled())
    if not report["disabled"]:
        page.locator("#legacy-preview").click()
        page.locator("#legacy-commit").click()
        expect(page.locator("#work-feedback")).to_contain_text("迁入成功")
        raw = suite["capture"](page,page.locator("#legacy-raw"))
        report["silentlyReplaced"] = json.loads(raw.decode("utf-8-sig"))["records"][0]["raw"] == expected
        raise AssertionError("Invalid bytes imported as U+FFFD instead of rejecting malformed input")
    assert "UTF-8" in report["message"]
    expect(page.locator("#legacy-commit")).to_be_disabled()
    assert suite["logical_snapshot"](directory)==snapshot
    choose(content)
    page.locator("#legacy-preview").click()
    page.locator("#legacy-commit").click()
    expect(page.locator("#work-feedback")).to_contain_text("迁入成功")
    raw=suite["capture"](page,page.locator("#legacy-raw"))
    assert json.loads(raw.decode("utf-8-sig"))["records"][0]["raw"]==expected
    report["validReplacementPreserved"]=True
    assert len(suite["read_batches"](url))==1

if __name__=="__main__":
    if not __debug__: raise SystemExit("Assertions required")
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app", type=Path, default=Path(".next/standalone"))
    parser.add_argument("--seed",type=int,required=True)
    parser.add_argument("--evidence",type=Path,required=True)
    a=parser.parse_args()
    a.app=a.app.resolve()
    a.expected_version=json.loads((a.app/"package.json").read_text())["version"]
    a.evidence.mkdir(parents=True,exist_ok=False)
    suite=runpy.run_path(str(Path(__file__).with_name("work-library-v2.py")),init_globals={"args":a})
    report=dict(start=utc(),build=(a.app/".next/BUILD_ID").read_text(),seed=a.seed,command=sys.argv,responses=[],exit=1)
    try:
        with TemporaryDirectory() as t, sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
            folder=Path(t)/"isolated"
            report.update(browser=browser.version)
            with suite["installed"](a.app,folder) as url:
                probe(folder,url,browser)
            report["exit"]=0
    except BaseException:
        report["error"]=traceback.format_exc()
        raise
    finally:
        report["end"]=utc()
        (a.evidence/"result.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding="utf-8")
        print(report)
