"""Offline regression: interrupted legacy transfer + one damaged staged chunk.

Use a fresh synthetic ordinary Studio library, never real user storage.
Fault injection touches only staging.sqlite while the service is stopped.
"""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import runpy
import sqlite3
import sys
from tempfile import TemporaryDirectory
import traceback
from playwright.sync_api import expect, sync_playwright

def utc():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")

def save():
    (a.evidence / "result.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")

def main():
    entry = {"key":"aa-builder-matrix-v2:work-bad", "raw":"\ufeff" + "合成数据" * 102400 + str(a.seed)}
    packet = {"source":"隔离稿-" + str(a.seed),"entries":[entry, {"key":"wildbench-custom-models-v1", "raw":json.dumps([{"name":"潮汐-" + str(a.seed), "provider":"测试"}],ensure_ascii=False)}]}
    content = json.dumps(packet,ensure_ascii=False,separators=(",",":")).encode()
    report.update(packetBytes=len(content),packetSha256=sha256(content).hexdigest())
    assert 2*524288 < len(content) <= 3*524288
    with TemporaryDirectory() as t, sync_playwright() as pw:
        directory = Path(t) / "work"
        for phase in ("interrupted","resume"):
            with suite["installed"](a.app, directory) as url, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
                page = browser.new_page(viewport={"width":1500,"height":990})
                page.set_default_timeout(10000)
                calls = []
                state = {"phase":phase,"calls":calls,"started":utc(),"browser":browser.version}
                report["steps"].append(state)
                def on_response(r):
                    if "/api/v1/" in r.url:
                        item = dict(utc=utc(), path=r.url.removeprefix(url), status=r.status, method=r.request.method)
                        if r.request.method == "PUT" and "/stage/" in r.url:
                            item["n"] = r.request.post_data_json["n"]
                        calls.append(item)
                page.on("response",on_response)
                assert page.goto(url + "/builder/studio",wait_until="domcontentloaded").ok
                expect(page.locator("#work-connect")).to_be_visible()
                assert not calls
                page.locator("#work-connect").click()
                page.locator("#work-join").click()
                expect(page.locator("#work-session")).to_be_visible()
                state["identity"]=page.locator("#work-session").get_attribute("data-library-id")
                page.locator("#sample-library").click()
                page.locator("#legacy-file").set_input_files(dict(name="legacy.json",mimeType="application/json",buffer=content))
                expect(page.locator("#legacy-source")).to_have_value(packet["source"])
                before = suite["logical_snapshot"](directory)
                def stop(route):
                    if route.request.method=="PUT" and route.request.post_data_json["n"]==2:
                        route.abort("internetdisconnected")
                    else:
                        route.continue_()
                if phase == "interrupted":
                    page.route("**/migrations/stage/*",stop)
                page.locator("#legacy-preview").click()
                expect(page.locator("#work-close")).to_be_enabled()
                state["feedback"] = page.locator("#work-feedback").inner_text()
                state["partsSent"] = [row["n"] for row in calls if "n" in row]
                state["workspaceUnchanged"] = before == suite["logical_snapshot"](directory)
                state["end"] = utc()
                save()
                print(phase,state["partsSent"],state["feedback"],flush=True)
                assert state["workspaceUnchanged"]
                if phase == "interrupted":
                    assert state["partsSent"]==[0,1] and not suite["read_batches"](url)
                else:
                    assert state["identity"]==report["steps"][0]["identity"]
                    if "预览完成" not in state["feedback"]:
                        page.locator("#legacy-preview").click()
                        expect(page.locator("#work-close")).to_be_enabled()
                        state["secondTry"]=page.locator("#work-feedback").inner_text()
                        save()
                    assert "预览完成" in state["feedback"], state["feedback"]
                    assert state["partsSent"]==[0,2], "retain intact part 1, repair part 0, finish part 2"
                    page.locator("#legacy-commit").click()
                    expect(page.locator("#work-feedback")).to_contain_text("迁入成功")
                    batch, = suite["read_batches"](url)
                    assert [r["status"] for r in batch["rows"]]==["damaged","new"]
                    raw=suite["capture"](page,page.locator("#legacy-raw"))
                    assert [r["raw"] for r in json.loads(raw.decode("utf-8-sig"))["records"]]==[r["raw"] for r in packet["entries"]]
                    state["rawExact"]=True
                    state["batch"]=batch
                    page.locator("#legacy-preview").click()
                    expect(page.locator("#legacy-plan [data-status=duplicate]")).to_have_count(2)
                    expect(page.locator("#legacy-commit")).to_be_disabled()
                    assert suite["read_batches"](url)==[batch]
                    assert [row["n"] for row in calls if "n" in row]==[0,2]
                    state["duplicateCount"]=2
            if phase=="interrupted":
                with sqlite3.connect(directory / "staging.sqlite") as db:
                    original,=db.execute("SELECT encoded FROM parts WHERE n=0").fetchone()
                    assert db.execute("SELECT count(*) FROM parts").fetchone()[0]==2
                    changed=original[:6]+("f" if original[6]!="f" else "a")+original[7:]
                    db.execute("UPDATE parts SET encoded=? WHERE n=0",(changed,))
                    state["simulatedFault"]="one hex digit in staging chunk 0; service stopped"
                    state["oldSha256"]=sha256(bytes.fromhex(original)).hexdigest()
                    state["damagedSha256"]=sha256(bytes.fromhex(changed)).hexdigest()
                    save()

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
    report=dict(start=utc(),build=(a.app/".next/BUILD_ID").read_text(),seed=a.seed,command=sys.argv,steps=[],exit=1)
    try:
        main()
        report["exit"]=0
    except BaseException:
        report["error"]=traceback.format_exc()
        raise
    finally:
        report["end"]=utc()
        save()
        print(report["end"],"exit",report["exit"])
