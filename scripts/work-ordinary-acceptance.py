"""Black-box acceptance for explicit joining on ordinary routes. Run after npm run build.
All fixtures generated from --seed. Fresh temporary profiles; no real browser profile or user DB.
Example: python scripts/work-ordinary-acceptance.py --seed 239 --evidence NEW_DIRECTORY
"""
import subprocess, contextlib, sqlite3
import argparse, base64, csv, hashlib, io, json, os, random, re, runpy, sys, time, traceback
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
v2 = runpy.run_path(str(ROOT / "scripts/work-library-v2.py"))
qa = v2["qa"]
ROUTES = {"studio":"/builder/studio", "overview":"/builder", "charts":"/builder/charts", "models":"/builder/models"}
PREFIX = "#studio-model-library-"
CLOCK = lambda: datetime.now(timezone.utc).isoformat(timespec="milliseconds")
sha = lambda data: hashlib.sha256(data).hexdigest()


def write(name, data):
    path = out / name
    if isinstance(data, bytes):
        path.write_bytes(data)
    else:
        path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return path


def step(name, **fields):
    row = dict(utc=CLOCK(), check=name, **fields)
    report["steps"].append(row)
    print(row, flush=True)
    write("progress.json", report)


def fixtures(seed):
    rng = random.Random(seed)
    buf = io.BytesIO()
    rgb = (rng.randint(170,240),rng.randint(25,65),rng.randint(115,235))
    Image.new("RGB",(31,31),rgb).save(buf,format="PNG")
    logo = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
    title = "云灯 " + str(seed)
    models = [dict(name=name,provider="QA-" + str(seed),publicApi=None,rowId=f"r-{seed}-{i}",score=s,cost=c)
        for i,(name,s,c) in enumerate([("Lumen",rng.randint(32,53)+.125,1.75),("ValidZero",0,0),("MissingCost",22.875,None)])]
    data = dict(title=title, metric="评测分", source="合成测试",sourceUrl="#",sortDirection="desc",models=models,
                costLabel="每任务成本（USD）",artwork={"logos":[logo],"entries":[
                  dict(name="Lumen",provider=models[0]["provider"],color="#226DAA",logo=0)]})
    chart = dict(title="潮汐 " + str(seed),description="独立验收合成数据",source="QA",referenceUrl="#",kind="column",
                 measures=[dict(label="Q",format="percent",scale="linear",better="higher",reversed=False)],
                 rows=[dict(name=n,group="QA",provider="QA",publicApi=None,values=[v]) for n,v in
                       [("Zed",0),("Mira",rng.randint(60,87)+.375),("Lark",None)]],
                 libraryAppearance=dict(theme="warm",paletteMode="distinct",labelPosition="top"))
    write("ranking-input.json", data); write("chart-input.json", chart); write("logo-input.png",buf.getvalue())
    return data, chart, rgb


def page_for(browser, url, route, label, join=True):
    context = browser.new_context(viewport={"width":1650,"height":1060}, reduced_motion="reduce")
    contexts.append(context)
    page = context.new_page()
    page.set_default_timeout(15000)
    page.on("pageerror",lambda e:errors.append([label,str(e)]))
    def record(response):
        req=response.request
        path=urlsplit(req.url).path
        if not path.startswith("/api/v1/"):return
        record={"utc":CLOCK(),"page":label,"path":path,"method":req.method,"status":response.status}
        record["library"]=req.headers.get("x-wildbench-library")
        if req.method in ("POST","PUT"):
            post=req.post_data_buffer or b""
            record.update(bytes=len(post),sha256=sha(post))
            try:
                body=json.loads(post)
                if isinstance(body,dict):
                    record.update({k:body[k] for k in ("baseVersion","operationId") if k in body})
            except ValueError:pass
        traffic.append(record)
        with (out/"requests.jsonl").open("a",encoding="utf-8") as f:f.write(json.dumps(record,ensure_ascii=False)+"\n")
    def request(req):
        path=urlsplit(req.url).path
        if re.match(r"^/api/v1/(work-|migrations|packs)",path):
            started.append([label,req.method,path])
            if label not in activated:errors.append([label,"premature request",path])
    page.on("request",request)
    page.on("response",record)
    assert page.goto(url+ROUTES[route],wait_until="domcontentloaded").ok
    assert page.url==url+ROUTES[route],page.url
    connect=page.locator("#work-connect")
    expect(connect).to_be_visible(timeout=20000)
    page.evaluate("document.fonts.ready")
    assert not [r for r in started if r[0]==label]
    step("no-auto-connect",page=label,path=ROUTES[route],workRequests=0)
    if join:connect_page(page,label)
    return page


def connect_page(page,label):
    activated.add(label)
    page.locator("#work-connect").click()
    confirm=page.locator("#work-join")
    expect(confirm).to_be_visible()
    assert not any(r["page"]==label and r["method"]=="PUT" for r in traffic)
    if label=="chromium-studio":page.screenshot(path=out/"join-confirm.png")
    declared=page.locator("#work-identity").get_attribute("data-library-id")
    confirm.click()
    status=page.locator("#work-session")
    expect(status).to_be_visible(timeout=20000)
    lid=status.get_attribute("data-library-id")
    assert lid and lid==declared, status.inner_text()
    assert "work=sample" not in page.url
    if libids: assert lid==libids[0],(lid,libids[0])
    libids.append(lid)
    step("explicit-join",page=label,library=lid,path=urlsplit(page.url).path)
    return lid


def choose(page, work, version, route="studio"):
    select=page.locator("#studio-board-select" if route=="studio" else "#builder-board-select")
    expect(select).to_be_enabled()
    if select.input_value()!=work:select.select_option(work)
    expect(select).to_have_value(work)
    status=page.locator("#work-session")
    expect(status).to_have_attribute("data-work-id",work)
    expect(status).to_have_attribute("data-version",str(version))


def cells(page):
    toggle=page.locator("#studio-ranking-batch-table")
    if toggle.get_attribute("aria-expanded")=="false":toggle.click()
    page.locator("#studio-model-score-0").wait_for()


def export(page,selector,name):
    with page.expect_download(timeout=40000) as pending:page.locator(selector).click()
    data=pending.value.path().read_bytes()
    write(name,data)
    return data


def decoded(data):return json.loads(data.decode("utf-8-sig"))


def assert_logo(data):
    artwork=data["artwork"]
    entry=next(e for e in artwork["entries"] if e["name"]=="Lumen" and e["provider"]==ranking["models"][0]["provider"])
    assert artwork["logos"][entry["logo"]]==ranking["artwork"]["logos"][0]


def verify_rows(data,score,cost):
    rows=data["models"]
    assert [(r["rowId"],r["name"]) for r in rows]==[(r["rowId"],r["name"]) for r in ranking["models"]]
    assert [(r["score"],r["cost"]) for r in rows]==[(score,cost),(0,0),(22.875,None)],rows


def saved(page,url,work,ver,score,cost):
    expect(page.locator("#work-session")).to_have_attribute("data-version",str(ver),timeout=15000)
    expect(page.locator("#studio-ranking-save-status")).to_have_attribute("data-state","saved")
    snap=qa["api"](url,work)
    assert snap["id"]==work and snap["version"]==ver
    verify_rows(snap["body"]["dataset"],score,cost)
    assert_logo(snap["body"])
    write(f"ranking-v{ver}.json",snap)
    step("saved",id=work,version=ver,score=score,cost=cost)
    return snap


def ranking_test(url,chrome,firefox):
    a=page_for(chrome,url,"studio","chromium-studio",join=False)
    cells(a)
    qa["edit"](a,"score",12.375)
    a.wait_for_function("() => JSON.parse(localStorage.getItem('aa-builder-leaderboards-v2'))?.boards[0].dataset.models[0].score === 12.375")
    local=a.evaluate("localStorage.getItem('aa-builder-leaderboards-v2')")
    assert not [r for r in traffic if r["page"]=="chromium-studio" and "/work-" in r["path"]]
    connect_page(a,"chromium-studio")
    a.locator("#studio-ranking-file").set_input_files(out/"ranking-input.json")
    expect(a.locator("#studio-title-input")).to_have_value(ranking["title"])
    work=a.locator("#studio-board-select").input_value()
    assert work and work!="default-example"
    initial=ranking["models"][0]["score"]
    saved(a,url,work,1,initial,1.75)
    cells(a)
    b=page_for(firefox,url,"studio","firefox-studio")
    choose(b,work,1);cells(b)
    expect(b.locator("#studio-model-score-0")).to_have_value(str(initial))
    qa["edit"](a,"score",73.625)
    saved(a,url,work,2,73.625,1.75)
    qa["edit"](b,"cost",4.375)
    saved(b,url,work,3,73.625,4.375)
    a.locator("#studio-undo").click()
    saved(a,url,work,4,initial,4.375)
    assert a.evaluate("localStorage.getItem('aa-builder-leaderboards-v2')")==local
    step("isolation",originalBrowserScore=12.375,unchangedSha256=sha(local.encode()))
    # A single joined tab must keep its opt-in, not a global flag or URL switch.
    for selector,route,control in [("#library-back","overview","#builder-board-select"),
                                  ("#builder-chart-library","charts","#joined-chart-select"),
                                  ("#builder-model-library-nav","models","#joined-catalog-status"),
                                  ("#builder-studio-nav","studio","#studio-board-select")]:
        a.locator(selector).click()
        expect(a).to_have_url(url+ROUTES[route])
        expect(a.locator(control)).to_be_visible(timeout=12000)
        expect(a.locator("#work-session")).to_have_attribute("data-library-id",libids[0])
        if route in ("studio","overview"):
            expect(a.locator(control)).to_have_value(work)
        step("joined-navigation",path=ROUTES[route],library=libids[0],currentWork=work)
    a.locator("#work-session").click()
    a.locator("#work-leave").click()
    expect(a.locator("#work-connect")).to_be_visible()
    cells(a)
    expect(a.locator("#studio-model-score-0")).to_have_value("12.375")
    assert a.evaluate("localStorage.getItem('aa-builder-leaderboards-v2')")==local
    step("leave-restores-local-work",score=12.375)
    for p in (a,b):p.close()
    a=page_for(chrome,url,"studio","chromium-conflict")
    b=page_for(firefox,url,"studio","firefox-conflict")
    for p in (a,b):choose(p,work,4);cells(p)
    qa["edit"](a,"score",78.875)
    final=saved(a,url,work,5,78.875,4.375)
    qa["edit"](b,"score",89.125)
    b.get_by_test_id("studio-data-failed").wait_for()
    b.screenshot(path=out/"conflict.png")
    draft=decoded(export(b,'[data-testid="studio-ranking-export-unsaved"]',"conflict-draft.json"))
    verify_rows(draft,89.125,4.375)
    assert qa["api"](url,work)==final
    step("same-field-conflict",stored=78.875,unsaved=89.125)
    b.close()
    a.locator("#work-session").click()
    a.locator("#work-leave").click()
    expect(a.locator("#work-connect")).to_be_visible()
    a.close()
    view=page_for(firefox,url,"overview","firefox-overview")
    choose(view,work,5,"overview")
    expect(view.locator("#builder-title")).to_have_text(ranking["title"])
    original=decoded(export(view,"#builder-export","overview-v5.json"))
    verify_rows(original,78.875,4.375);assert_logo(original)
    view.screenshot(path=out/"overview.png")
    view.locator("#builder-duplicate-board").click()
    expect(view.locator("#builder-board-select")).not_to_have_value(work)
    copy=view.locator("#builder-board-select").input_value()
    assert copy!=work and qa["api"](url,copy)["version"]==1 and qa["api"](url,work)==final
    step("overview-copy",source=work,new=copy)
    view.close()
    puts=[r for r in traffic if r["path"].endswith("/work-library/"+work) and r["method"]=="PUT" and r["status"]==200]
    assert [r["baseVersion"] for r in puts]==[0,1,2,3,4],puts
    assert len(set(r["operationId"] for r in puts))==5
    return final


def item_check(page,url,kind,version,work=None):
    status=page.locator("#joined-"+kind+"-status")
    expect(status).to_have_attribute("data-version",str(version),timeout=12000)
    expect(status).to_have_attribute("data-state","saved",timeout=9000)
    key=status.get_attribute("data-id")
    if work is not None:assert key==work,(key,work)
    obj=v2["fetch"](url,"work-items/"+key)
    assert obj["id"]==obj["body"]["id"]==key and obj["version"]==version
    write(f"{kind}-v{version}.json",obj)
    return obj


def card_check(page,url,version,expected):
    obj=item_check(page,url,"catalog",version,"workspace-models")
    doc=json.loads(v2["document"](obj)["modelLibrary"])
    assert {m["name"]:m["details"]["purpose"] for m in doc["models"]}==expected,doc
    assert all(m["provider"]==ranking["models"][0]["provider"] for m in doc["models"])
    downloaded=decoded(export(page,"#joined-catalog-export",f"cards-{page.context.browser.browser_type.name}-v{version}.json"))
    assert downloaded==doc
    step("model-library",work=obj["id"],version=version,models=expected)
    return obj


def new_card(page,name,purpose):
    page.locator(PREFIX+"custom-toggle").click()
    for field,value in (("name",name), ("provider",ranking["models"][0]["provider"]),("version","3.21"),("purpose",purpose)):
        page.locator(PREFIX+"custom-"+field).fill(value)
    page.locator(PREFIX+"custom-save").click()


def models_test(url,chrome,firefox):
    a=page_for(chrome,url,"models","chromium-models")
    first={"流星 "+str(args.seed):"跨浏览器回读"}
    second={"霜露 "+str(args.seed):"撤销用模型"}
    for name,purpose in first.items(): new_card(a,name,purpose)
    card_check(a,url,1,first)
    b=page_for(firefox,url,"models","firefox-models")
    card_check(b,url,1,first)
    for name,purpose in second.items():new_card(b,name,purpose)
    card_check(b,url,2,{**first,**second})
    b.screenshot(path=out/"firefox-models.png")
    b.locator("#joined-catalog-undo").click()
    final=card_check(b,url,3,first)
    a.locator("#joined-catalog-refresh").click()
    assert card_check(a,url,3,first)==final
    a.close();b.close()
    return first


def chart_check(page,url,ver,theme,palette,work=None):
    item=item_check(page,url,"chart",ver,work)
    doc=v2["document"](item)
    assert doc["title"]==chart["title"]
    assert [(r["name"],r["values"]) for r in doc["rows"]]==[(r["name"],r["values"]) for r in chart["rows"]]
    expect(page.locator("#library-chart-title")).to_have_text(doc["title"])
    for key,selector,expected in (("theme","#library-theme-select",theme),("paletteMode","#library-palette-select",palette)):
        assert doc["libraryAppearance"][key]==expected,(key,doc)
        expect(page.locator(selector)).to_have_value(expected)
    step("chart",id=item["id"],version=ver,theme=theme,palette=palette,values=[r["values"] for r in doc["rows"]])
    return item


def charts_test(url,chrome,firefox):
    a=page_for(chrome,url,"charts","chromium-charts")
    a.locator("#library-file").set_input_files(out/"chart-input.json")
    obj=chart_check(a,url,1,"warm","distinct")
    work=obj["id"]
    b=page_for(firefox,url,"charts","firefox-charts")
    b.locator("#joined-chart-select").select_option(work)
    assert chart_check(b,url,1,"warm","distinct",work)==obj
    a.locator("#library-theme-select").select_option("dark")
    chart_check(a,url,2,"dark","distinct",work)
    b.locator("#library-palette-select").select_option("provider")
    chart_check(b,url,3,"dark","provider",work)
    b.screenshot(path=out/"firefox-charts.png")
    a.locator("#joined-chart-undo").click()
    final=chart_check(a,url,4,"warm","provider",work)
    b.locator("#joined-chart-refresh").click()
    assert chart_check(b,url,4,"warm","provider",work)==final
    assert decoded(export(b,"#library-export","chart-firefox.json"))==v2["document"](final)
    a.locator("#library-theme-select").select_option("academic")
    final=chart_check(a,url,5,"academic","provider",work)
    b.locator("#library-theme-select").select_option("dark")
    expect(b.locator("#joined-chart-status")).to_have_attribute("data-state","conflict")
    b.screenshot(path=out/"chart-conflict.png")
    draft=decoded(export(b,"#library-export","chart-draft.json"))
    assert draft["libraryAppearance"]["theme"]=="dark"
    assert v2["fetch"](url,"work-items/"+work)==final
    b.locator("#joined-chart-fork").click()
    copy=chart_check(b,url,1,"dark","provider")
    assert copy["id"]!=work and v2["document"](copy)==draft
    assert v2["fetch"](url,"work-items/"+work)==final
    step("chart-conflict-fork",original=work,created=copy["id"],version=copy["version"])
    a.close();b.close()
    return final


def png(page,selector,name):
    data=export(page,selector,name+".png")
    image=Image.open(io.BytesIO(data)).convert("RGB")
    assert image.width>300 and image.height>120
    colors=dict((c,n) for n,c in image.getcolors(maxcolors=image.width*image.height))
    assert len(colors)>25,len(colors)
    step("png",file=name,size=image.size,colors=len(colors),logoPixels=colors.get(rgb,0),sha256=sha(data))
    return colors.get(rgb,0)


def restored_checks(url,chrome,firefox,rank,chart_snapshot,cards):
    if cards:
        m=page_for(firefox,url,"models","restored-models")
        card_check(m,url,3,cards)
        m.close()
    if chart_snapshot:
        c=page_for(chrome,url,"charts","restored-charts")
        c.locator("#joined-chart-select").select_option(chart_snapshot["id"])
        assert chart_check(c,url,5,"academic","provider",chart_snapshot["id"])==chart_snapshot
        assert decoded(export(c,"#library-export","chart-restored.json"))==v2["document"](chart_snapshot)
        png(c,"#library-png","chart-restored")
        c.close()
    if not rank:return
    a=page_for(chrome,url,"studio","restored-studio")
    choose(a,rank["id"],5)
    cells(a)
    expect(a.locator("#studio-model-score-0")).to_have_value("78.875")
    expect(a.locator("#studio-model-cost-0")).to_have_value("4.375")
    raw=export(a,"#studio-export-csv","ranking-restored.csv")
    rows=list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
    assert {r[0]:r[2:4] for r in rows[1:]}=={"Lumen":["78.875","4.375"],"ValidZero":["0","0"],"MissingCost":["22.875",""]},rows
    step("csv-readback",rows=rows)
    a.close()
    b=page_for(chrome,url,"overview","restored-overview")
    choose(b,rank["id"],5,"overview")
    doc=decoded(export(b,"#builder-export","ranking-restored.json"))
    assert doc==decoded((out/"overview-v5.json").read_bytes())
    assert_logo(doc)
    verify_rows(doc,78.875,4.375)
    assert png(b,"#builder-export-png","ranking-restored")>10,"custom logo not visible"
    b.close()


@contextlib.contextmanager
def run_server(folder,port=0):
    entry=args.app/"server.js"
    mode="existing" if (folder/"workspace.sqlite").is_file() else "new"
    env=dict(os.environ,PORT=str(port),WILDBENCH_API_PORT="0",WILDBENCH_SAMPLE_DIR=str(folder),WILDBENCH_SAMPLE_MODE=mode)
    proc=subprocess.Popen(["node",str(entry)],cwd=ROOT,env=env,stdout=subprocess.PIPE,text=True)
    try:
        for line in proc.stdout:
            found=re.search(r"port: (\d+)",line)
            if not found: continue
            url="http://127.0.0.1:"+found[1]
            health=v2["fetch"](url,"health")
            assert health["buildId"]==report["build"]
            identity=v2["fetch"](url,"work-library/internal/identity")
            step("server",command="node server.js",directory=folder.name,mode=mode,health=health,url=url,identity=identity)
            yield url,identity["id"]
            return
        raise RuntimeError("server exited before binding")
    finally:
        proc.terminate()
        step("server-stop",exitCode=proc.wait(timeout=10))
        proc.stdout.close()


def network_summary():
    from collections import Counter
    counts=Counter((r["page"],r["method"],r["path"],r["status"],r.get("library")) for r in traffic)
    with (out/"network.csv").open("w",encoding="utf-8-sig",newline="") as f:
        writer=csv.writer(f)
        writer.writerow(["entry","method","path","status","library","count"])
        for key,n in counts.items(): writer.writerow([*key,n])


def verify_sqlite(folder,inventory,rank,phase):
    with contextlib.closing(sqlite3.connect((folder/"workspace.sqlite").as_uri()+"?mode=ro",uri=True)) as db:
        assert db.execute("PRAGMA integrity_check").fetchall()==[("ok",)]
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        heads=dict(db.execute("select id, version from work_catalog where not trashed"))
        assert heads=={k:v["version"] for k,v in inventory.items()}
        log=list(db.execute("select id, version, operation_id from revisions order by id,version"))
        imgs={}
        for digest,data,size in db.execute("select hash,data,bytes from work_images"):
            payload=base64.b64decode(data,validate=True)
            assert sha(payload)==digest and len(payload)==size
            imgs[digest]=size
        refs=list(db.execute("select id,version,hash from work_image_refs order by id,version,hash"))
        if rank:
            logo=sha((out/"logo-input.png").read_bytes())
            assert logo in imgs
            assert [v for key,v,img in refs if key==rank["id"] and img==logo]==list(range(1,6))
        for r in traffic:
            if r["method"]=="PUT" and r["status"]==200:
                assert (r["path"].split("/")[-1],r["baseVersion"]+1,r["operationId"]) in log,r
        assert len(log)==len([r for r in traffic if r["method"]=="PUT" and r["status"]==200])
        summary={"heads":heads,"operations":log,"assets":imgs,"refs":refs}
        write("sqlite-"+phase+".json",summary)
        step("sqlite-verified",phase=phase,heads=heads,revisions=len(log),images=imgs,refs=len(refs))
        return summary


def run(folder,chrome,firefox):
    rank=chart_snapshot=cards=matrix_result=None
    matrix=runpy.run_path(str(ROOT/"scripts/work-ordinary-matrix.py")) if "matrix" in args.only else None
    shared=SimpleNamespace(**globals())
    with run_server(folder) as (url,lid):
        assert not v2["inventory"](url)
        if "ranking" in args.only:rank=ranking_test(url,chrome,firefox)
        if "charts" in args.only:chart_snapshot=charts_test(url,chrome,firefox)
        if "models" in args.only:cards=models_test(url,chrome,firefox)
        if matrix:matrix_result=matrix["exercise"](shared,url,chrome,firefox)
        if "visuals" in args.only:
            visuals=runpy.run_path(str(ROOT/"scripts/work-ordinary-visuals.py"))
            visuals["exercise"](shared,url,chrome,firefox)
        assert set(libids)=={lid}
        inventory=v2["inventory"](url)
        write("before-restart.json",inventory)
        port=urlsplit(url).port
        tab=page_for(chrome,url,"overview","surviving-tab")
        if rank:choose(tab,rank["id"],5,"overview")
        writes=[r for r in traffic if r["method"]=="PUT"]
        assert all(r["library"]==lid for r in writes),writes
        for kind,suffix in (("ranking","studio"),("ranking","overview"),("models","models"),("charts","charts"),("matrix","matrix"),("visuals","visuals")):
            if kind in args.only:
                assert any(r["page"].endswith("-"+suffix) and r["status"]==200 for r in writes),suffix
        step("ui-writes",count=len(writes),library=lid)
    original=verify_sqlite(folder,inventory,rank,"original")
    with run_server(folder,port) as (origin,restarted):
        assert url==origin and lid==restarted
        tab.reload(wait_until="domcontentloaded")
        expect(tab.locator("#work-session")).to_have_attribute("data-library-id",lid,timeout=15000)
        if rank:
            expect(tab.locator("#work-session")).to_have_attribute("data-work-id",rank["id"])
            expect(tab.locator("#builder-title")).to_have_text(ranking["title"])
        after=v2["inventory"](url)
        write("after-restart.json",after)
        assert inventory==after
        step("same-origin-restart",versions={s:v["version"] for s,v in after.items()})
    restored=qa["restore"](folder)
    assert restored!=folder and restored.exists()
    step("backup-restore",commands=["node scripts/work-library.mjs backup <db-dir>","node scripts/work-library.mjs restore <backup> <new-dir>"],exitCodes=[0,0])
    with run_server(restored,port) as (origin,new):
        assert url==origin and new!=lid
        assert qa["api"](url,"",status=409,headers={"X-WildBench-Library":lid})["error"]=="LIBRARY_CHANGED"
        tab.reload(wait_until="domcontentloaded")
        expect(tab.locator("#work-forget")).to_be_visible(timeout=12000)
        tab.screenshot(path=out/"old-identity-blocked.png")
        tab.locator("#work-forget").click()
        expect(tab.locator("#work-connect")).to_be_visible()
        libids.clear()
        assert connect_page(tab,"surviving-tab")==new
        tab.close()
        step("new-library-requires-opt-in",oldId=lid,newId=new,oldIdentityStatus=409)
        # Preserve the original tab across the same-origin stale-identity check above.
        # Only then close both browser processes and launch entirely fresh engines.
        if rank or chart_snapshot or cards or matrix:
            chrome.close();firefox.close()
            assert not chrome.is_connected() and not firefox.is_connected()
            step("browsers-exited",chromiumConnected=chrome.is_connected(),firefoxConnected=firefox.is_connected())
            with p.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as restarted_chrome,p.firefox.launch() as restarted_firefox:
                step("browsers-relaunched",chromium=restarted_chrome.version,firefox=restarted_firefox.version)
                try:
                    restored_checks(url,restarted_chrome,restarted_firefox,rank,chart_snapshot,cards)
                    if matrix:matrix["readback"](shared,url,restarted_chrome,matrix_result)
                except BaseException:
                    capture_failure()
                    raise
        after=v2["inventory"](url)
        assert inventory==after
        write("after-restore.json",after)
        step("restore-exact",ids=list(after))
    assert original==verify_sqlite(restored,inventory,rank,"restored")
    assert not errors,errors
    assert not [r for r in traffic if r["status"]>=400],traffic[-10:]


def capture_failure():
    for i,ctx in enumerate(contexts):
        for page in ctx.pages:
            try:
                page.screenshot(path=out/f"failed-{i}.png",timeout=3000)
                write(f"failed-{i}.json",dict(url=page.url,text=page.locator("body").inner_text(timeout=2500)[:4000]))
            except Exception:pass


if __name__=="__main__":
    if not __debug__: raise SystemExit("Assertions required (remove -O)")
    parser=argparse.ArgumentParser()
    parser.add_argument("--seed",required=True,type=int)
    parser.add_argument("--evidence",required=True,type=Path)
    parser.add_argument("--app",type=Path,default=ROOT/".next/standalone")
    parser.add_argument("--only",nargs="+",choices=["ranking","charts","models","matrix","visuals"],default=["ranking","charts","models","matrix"])
    args=parser.parse_args()
    args.app=args.app.resolve()
    out=args.evidence.resolve();out.mkdir(parents=True,exist_ok=False)
    contexts=[];errors=[];traffic=[];libids=[];activated=set();started=[]
    report=dict(start=CLOCK(),command=[sys.executable,*sys.argv],build=(args.app/".next/BUILD_ID").read_text().strip(),
                seed=args.seed,tests=args.only,steps=[],pageErrors=errors,exitCode=1)
    ranking,chart,rgb=fixtures(args.seed)
    try:
        with TemporaryDirectory() as t,sync_playwright() as p,p.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as chrome,p.firefox.launch() as firefox:
            step("browsers",chromium=chrome.version,firefox=firefox.version,build=report["build"])
            try:run(Path(t)/("隔离库-"+str(args.seed)),chrome,firefox)
            except BaseException:
                capture_failure()
                raise
        report["exitCode"]=0
    except BaseException:
        report["traceback"]=traceback.format_exc()
        raise
    finally:
        report["end"]=CLOCK()
        network_summary()
        write("requests-started.json",started)
        write("result.json",report)
        print("END",report["end"],"exit",report["exitCode"],"page errors",errors,flush=True)
