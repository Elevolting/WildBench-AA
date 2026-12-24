"""Supplemental migrated-card and provider regression in ordinary Chromium and Firefox.
The source is a synthetic, explicit legacy package. No scan of browser profiles.
Requires Playwright, Pillow, an isolated standalone build, and the sibling guard scripts.
"""
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse, io, json, os, runpy, sqlite3, sys, traceback
from PIL import Image
from playwright.sync_api import sync_playwright, expect

if not __debug__:
    raise RuntimeError("Assertions required")
cli = argparse.ArgumentParser(description=__doc__)
cli.add_argument("--app", type=Path, default=Path(".next/standalone"))
cli.add_argument("--seed", type=int, required=True)
cli.add_argument("--evidence", type=Path, required=True)
args = cli.parse_args()
args.app = args.app.resolve()
args.evidence = args.evidence.resolve()
args.evidence.mkdir(parents=True, exist_ok=False)
args.expected_version = json.loads((args.app/"package.json").read_text())["version"]
here = Path(__file__).resolve().parent
if not (here/"work-library-v2.py").is_file():
    here = Path("scripts").resolve()
suite = runpy.run_path(str(here/"work-library-v2.py"), init_globals={"args": args})
utc = lambda: datetime.now(timezone.utc).isoformat()
result = dict(start=utc(), build=(args.app/".next/BUILD_ID").read_text().strip(), seed=args.seed,
              command=sys.argv, steps=[], requests=[], pageErrors=[], exit=1)
guard = runpy.run_path(str(here/"work-ordinary-guard.py"), init_globals={"args":args, "result":result, "suite":suite})
record, dump = guard["record"], guard["dump"]
C = "#studio-model-library-"

def select(page, batch, target):
    page.locator("#joined-catalog-select").select_option(batch)
    status = page.locator("#joined-catalog-status")
    expect(status).to_have_attribute("data-id", target)
    expect(status).to_have_attribute("data-state","saved")
    page.locator(C+"model-scope").select_option("all")
    page.locator(C+"category").select_option("custom")

def open_card(page, name):
    page.locator("[data-catalog-card]").filter(has_text=name).first.click()
    page.locator(C+"detail-edit").click()
    expect(page.locator(C+"custom-name")).to_have_value(name)

def save(page, key, text, version):
    page.locator(C+"custom-"+key).fill(text)
    page.locator(C+"custom-save").click()
    badge=page.locator("#joined-catalog-status")
    expect(badge).to_have_attribute("data-state","saved" if version else "conflict")
    if version:
        expect(badge).to_have_attribute("data-version",str(version))
    else:
        expect(page.locator(C+"custom-"+key)).to_have_value(text)

def provider_view(page, provider):
    page.locator(C+"view-providers").click()
    page.locator("#provider-lib-search").fill(provider)
    page.get_by_test_id("provider-lib-option-"+provider).click()
    expect(page.locator("#provider-lib-selected-alias")).to_be_visible()

def exercise(a,b,folder,url):
    packet, _, provider, name = guard["inputs"]()
    dump("input.json",packet)
    library=guard["connect"](a,url,"Chromium")
    batch,ids=guard["migrate"](a,folder,url,packet)
    a.locator("#builder-model-library-nav").click()
    guard["track"](b,"Firefox")
    b.goto(url+"/builder/models")
    b.locator("#work-connect").click()
    b.locator("#work-join").click()
    expect(b.locator("#work-session")).to_have_attribute("data-library-id",library)
    card,mark=ids["wildbench-custom-models-v1"],ids["aa-builder-custom-providers-v1"]
    def read(work, version):
        source=suite["fetch"](url,"work-items/"+work)
        assert source["id"]==source["body"]["id"]==work and source["version"]==version,source
        return json.loads(source["body"]["document"])
    for p in [a,b]:
        select(p,batch,card)
        open_card(p,name)
    save(a,"version","v-"+str(args.seed),2)
    save(b,"purpose","摘录",3)
    fields=json.loads(read(card,3)["modelLibrary"])["models"][0]["details"]
    assert fields["purpose"]=="摘录" and fields["version"]=="v-"+str(args.seed)
    a.locator("#joined-catalog-undo").click()
    expect(a.locator("#joined-catalog-status")).to_have_attribute("data-version","4")
    mine=json.loads(read(card,4)["modelLibrary"])["models"][0]["details"]
    assert mine["purpose"]=="摘录" and not mine.get("version")
    record("same-card-nonoverlap-undo",id=card,versions=[1,2,3,4],saved=fields,afterUndo=mine)
    for p in [a,b]:
        p.locator("#joined-catalog-refresh").click()
        expect(p.locator("#joined-catalog-status")).to_have_attribute("data-version","4")
        open_card(p,name)
    save(a,"purpose","遥感",5)
    save(b,"purpose","校对",None)
    draft=suite["capture"](b,b.locator("#joined-catalog-recovery"))
    dump("local-draft.json",draft)
    remote=suite["capture"](a,a.locator("#joined-catalog-export"))
    dump("remote-cards.json",remote)
    assert json.loads(draft.decode("utf-8-sig"))["models"][0]["details"]["purpose"]=="校对"
    assert json.loads(remote.decode("utf-8-sig"))==json.loads(read(card,5)["modelLibrary"])
    assert json.loads(remote.decode("utf-8-sig"))["models"][0]["details"]["purpose"]=="遥感"
    b.screenshot(path=args.evidence/"conflict.png")
    record("same-card-conflict",id=card,version=5,remote="遥感",draft="校对")
    b.close()
    a.reload()
    expect(a.locator("#joined-catalog-select")).to_have_value(batch)
    provider_view(a,provider)
    a.locator("#provider-lib-selected-alias").fill("海试-"+str(args.seed))
    with a.expect_response(lambda r:r.url.endswith("/work-items/"+mark) and r.request.method=="PUT") as event:
        a.locator("#provider-lib-save-alias").click()
    assert event.value.ok and read(mark,2)["alias"]=="海试-"+str(args.seed)
    data=io.BytesIO()
    Image.new("RGB",(27,27),(126,60,180)).save(data,"PNG")
    with a.expect_response(lambda r:r.url.endswith("/work-items/"+mark) and r.request.method=="PUT") as event:
        a.locator("#provider-lib-selected-file").set_input_files({"name":"mark.png","mimeType":"image/png","buffer":data.getvalue()})
    assert event.value.ok
    saved=read(mark,3)
    assert saved["logo"].startswith("data:image/") and saved["alias"]=="海试-"+str(args.seed)
    a.reload()
    expect(a.locator("#joined-catalog-select")).to_have_value(batch)
    provider_view(a,provider)
    expect(a.locator("#provider-lib-selected-alias")).to_have_value(saved["alias"])
    expect(a.get_by_test_id("provider-clear-uploaded-logo")).to_be_visible()
    a.screenshot(path=args.evidence/"provider-restored.png")
    dump("provider-restored.json",saved)
    record("provider-reload",id=mark,version=3,alias=saved["alias"],logoBytes=len(saved["logo"]))
    assert not result["pageErrors"]
    for req in result["requests"]:
        if req["path"].startswith(("/api/v1/work-","/api/v1/migrations")) and not req["path"].endswith("/internal/identity"):
            assert req["library"]==library,req
    a.close()
    return card,mark

try:
    with TemporaryDirectory() as d,sync_playwright() as pw,pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as chrome,pw.firefox.launch() as firefox:
        folder=Path(d)/"isolated-cards"
        record("browser",chromium=chrome.version,firefox=firefox.version)
        with suite["installed"](args.app,folder) as origin:
            a,b=[browser.new_page(viewport={"width":1560,"height":1000},reduced_motion="reduce") for browser in (chrome,firefox)]
            for p in [a,b]:
                p.route("**/*",lambda route:route.continue_() if route.request.url.startswith((origin+"/","blob:","data:")) else route.abort())
            try:
                card,mark=exercise(a,b,folder,origin)
            except BaseException:
                for label,page in [("Chrome",a),("Firefox",b)]:
                    if not page.is_closed():
                        page.screenshot(path=args.evidence/("failed-"+label+".png"))
                raise
        with sqlite3.connect((folder/"workspace.sqlite").as_uri()+"?mode=ro",uri=True) as db:
            rows=dict(db.execute("SELECT id,version FROM work_catalog WHERE id IN (?,?)",(card,mark)).fetchall())
            assert rows=={card:5,mark:3}
            assert db.execute("PRAGMA integrity_check").fetchone()==("ok",)
            record("database",rows=rows)
        result["exit"]=0
except BaseException:
    result["error"]=traceback.format_exc()
    raise
finally:
    result["end"]=utc()
    dump("result.json",result)
    print("END",result["end"],"exit",result["exit"])
