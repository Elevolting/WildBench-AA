"""Native Studio matrix checks loaded by work-ordinary-acceptance.py --only matrix.
Use only UI actions to change the isolated library. The calling harness handles
server lifecycle, origin continuity, opt-in and comparison with SQLite.
"""
import base64, csv, io, json, random
from PIL import Image
from playwright.sync_api import expect


def new_input(q):
    seed=q.args.seed
    rng=random.Random(seed+4589)
    spec=json.loads((q.ROOT/"tests/work-library-v2-publish.json").read_text(encoding="utf8"))
    spec["completeOnly"]=False
    spec["presentation"]["viewMode"]="table"
    spec["spec"]["title"]=f"夜航 {seed}"
    spec["spec"]["measures"][1]["better"]="lower"
    spec["rowIds"]=[f"r{seed}-{j}" for j in range(3)]
    spec["columnIds"]=[f"c{seed}-{j}" for j in range(3)]
    spec["version"]=2
    spec["publicMeasurements"]=[
        dict(rowId=spec["rowIds"][i],columnId=spec["columnIds"][j],dataset="Synthetic",
             datasetVersion="v1",sourceUrl="https://example.org/results",handEdited=False)
        for i,j in [(0,0),(0,1),(1,0)]]
    spec["spec"]["rows"]=[]
    colors=[]
    for i,values in enumerate([[0,rng.randint(56,77)+.375,81.625],[34.5,5.25,0],[49.375,None,18.5]]):
        name=["Aurora","Aurora","Mistral"][i]
        provider=["East-","West-","South-"][i]+str(seed)
        spec["spec"]["rows"].append(dict(name=name,group=provider,provider=provider,values=values,publicApi=None))
        if i==2:continue
        rgb=(rng.randint(10,38),rng.randint(160,212),rng.randint(8,65)) if i else (rng.randint(30,85),rng.randint(20,60),rng.randint(185,249))
        colors.append(rgb)
        buf=io.BytesIO()
        Image.new("RGB",(23,23),rgb).save(buf,format="PNG")
        spec["artwork"]["logos"].append("data:image/png;base64,"+base64.b64encode(buf.getvalue()).decode())
        spec["artwork"]["entries"].append(dict(name=name,provider=provider,logo=i,color=["#733AEE","#18AFCC"][i]))
    q.write("matrix-input.json",spec)
    return spec,colors


def open_matrix(q,browser,url,label,work=None):
    page=q.page_for(browser,url,"studio",label)
    page.locator("#studio-mode-matrix").click()
    doc=page.locator("#studio-matrix-document")
    expect(doc).to_be_visible(timeout=10000)
    if work:
        if doc.input_value()!=work:doc.select_option(work)
        expect(doc).to_have_value(work)
    return page


def toggle(page):
    control=page.locator("#studio-matrix-toggle-batch-table")
    if control.get_attribute("aria-expanded")=="false":control.click()
    page.locator("#studio-matrix-score-0-1").wait_for()


def update(page,row,col,value):
    toggle(page)
    field=page.locator(f"#studio-matrix-score-{row}-{col}")
    field.fill(str(value));field.press("Tab")


def validate(spec,doc,x,y):
    assert doc["rowIds"]==spec["rowIds"] and doc["columnIds"]==spec["columnIds"]
    assert doc["spec"]["title"]==spec["spec"]["title"]
    assert [m["better"] for m in doc["spec"]["measures"]]==["higher","lower","higher"]
    rows=doc["spec"]["rows"]
    assert [r["values"] for r in rows]==[[0,x,81.625],[y,5.25,0],[49.375,None,18.5]],rows
    assert [r["provider"] for r in rows]==[r["provider"] for r in spec["spec"]["rows"]]
    for expected in spec["artwork"]["entries"]:
        entry=next(e for e in doc["artwork"]["entries"] if e["name"]==expected["name"] and e["provider"]==expected["provider"])
        assert doc["artwork"]["logos"][entry["logo"]]==spec["artwork"]["logos"][expected["logo"]]


def check(q,page,url,spec,work,version,x,y):
    status=page.locator("#studio-matrix-save-status")
    expect(status).to_have_attribute("data-id",work,timeout=12000)
    expect(status).to_have_attribute("data-version",str(version),timeout=12000)
    expect(status).to_have_attribute("data-state","saved")
    obj=q.v2["fetch"](url,"work-items/"+work)
    assert obj["id"]==obj["body"]["id"]==work and obj["version"]==version
    document=q.v2["document"](obj)
    validate(spec,document,x,y)
    assert document["publicMeasurements"]==[
        {**citation,"handEdited":changed} for citation,changed in
        zip(spec["publicMeasurements"],[False,version>=2,version>=3],strict=True)]
    q.write(f"matrix-v{version}.json",obj)
    toggle(page)
    for i,j,v in [(0,0,"0"),(0,1,str(x)),(1,0,str(y)),(2,1,"")]:
        expect(page.locator(f"#studio-matrix-score-{i}-{j}")).to_have_value(v)
    q.step("matrix-saved",work=work,version=version,values=[x,y])
    return obj


def exercise(q,url,chrome,firefox):
    spec,colors=new_input(q)
    initial=spec["spec"]["rows"][0]["values"][1]
    a=open_matrix(q,chrome,url,"chromium-matrix")
    a.locator("#studio-matrix-project-file").set_input_files(q.out/"matrix-input.json")
    a.locator("#studio-matrix-import-copy").click()
    a.locator("#studio-matrix-import-preview").wait_for(state="hidden")
    work=a.locator("#studio-matrix-document").input_value()
    assert work
    check(q,a,url,spec,work,1,initial,34.5)
    b=open_matrix(q,firefox,url,"firefox-matrix",work)
    check(q,b,url,spec,work,1,initial,34.5)
    update(a,0,1,31.125)
    check(q,a,url,spec,work,2,31.125,34.5)
    update(b,1,0,67.625)
    peer=check(q,b,url,spec,work,3,31.125,67.625)
    # Never restore a whole old snapshot over another window's newer edit.
    a.locator("#studio-matrix-undo").click()
    expect(a.locator("#studio-matrix-error")).to_be_visible()
    assert q.v2["fetch"](url,"work-items/"+work)==peer
    a.locator("#studio-matrix-refresh").click()
    check(q,a,url,spec,work,3,31.125,67.625)
    update(a,0,1,initial)
    check(q,a,url,spec,work,4,initial,67.625)
    a.locator("#studio-matrix-undo").click()
    check(q,a,url,spec,work,5,31.125,67.625)
    b.locator("#studio-matrix-refresh").click()
    check(q,b,url,spec,work,5,31.125,67.625)
    update(a,0,1,42.875)
    final=check(q,a,url,spec,work,6,42.875,67.625)
    update(b,0,1,86.125)
    expect(b.locator("#studio-matrix-save-status")).to_have_attribute("data-state","failed",timeout=12000)
    draft=q.decoded(q.export(b,"#studio-matrix-export-unsaved-0","matrix-conflict-draft.json"))
    validate(spec,draft,86.125,67.625)
    assert q.v2["fetch"](url,"work-items/"+work)==final
    b.screenshot(path=q.out/"matrix-conflict.png")
    q.step("matrix-same-cell-conflict",work=work,saved=42.875,draft=86.125)
    b.close();a.close()
    return spec,colors,final


def check_frame_resize(page):
    original=page.viewport_size
    page.locator("#studio-matrix-inspector-style").click()
    trigger=page.get_by_test_id("frame-open")
    trigger.click()
    dialog=page.get_by_test_id("frame-dialog")
    dialog.locator('[role=combobox][id$="-rank-column"]').click()
    dialog.locator('[role=listbox]:visible [role=option]:not([data-value=""]):not([aria-disabled=true])').first.click()
    width=dialog.locator('[id$="-rank-width"]')
    width.fill("1")
    expect(dialog.locator("[data-frame-footer=apply]")).to_be_disabled()
    width.fill("135")
    expect(dialog.locator("[data-frame-footer=apply]")).to_be_enabled()
    page.set_viewport_size({"width":320,"height":800})
    expect(dialog).to_be_visible()
    expect(width).to_have_value("135")
    page.set_viewport_size(original)
    dialog.locator("[data-frame-footer=cancel]").click()
    expect(trigger).to_be_focused()
    expect(page.locator("#studio-matrix-save-status")).to_have_attribute("data-version","6")


def readback(q,url,chrome,result):
    spec,colors,final=result
    work=final["id"]
    page=open_matrix(q,chrome,url,"restored-matrix",work)
    assert check(q,page,url,spec,work,6,42.875,67.625)==final
    data=q.decoded(q.export(page,"#studio-matrix-export-project","matrix-restored.json"))
    validate(spec,data,42.875,67.625)
    raw=q.export(page,"#studio-matrix-export-csv","matrix-restored.csv")
    rows=list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
    assert len(rows)==4 and "越低越好" in rows[0][3]
    assert {r[1]:r[2:5] for r in rows[1:]}=={r["provider"]:["" if v is None else str(v) for v in r["values"]] for r in data["spec"]["rows"]},rows
    page.locator("#studio-matrix-preview").screenshot(path=q.out/"matrix-table.png")
    image=Image.open(io.BytesIO(q.export(page,"#studio-matrix-export-png","matrix-table-export.png"))).convert("RGB")
    px={c:n for n,c in image.getcolors(maxcolors=image.width*image.height)}
    counts=[px.get(c,0) for c in colors]
    assert min(counts)>15,counts
    q.step("matrix-readback",work=work,logoPixels=counts,size=image.size,csv=rows)
    check_frame_resize(page)
    page.close()
