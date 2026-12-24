"""Supplementary ordinary chart gallery checks. Use:
python scripts/work-ordinary-acceptance.py --only visuals --evidence NEW_DIR --seed INT

A rendered-gallery and persistence smoke test; not a human design sign-off, a
pixel-perfect reference comparison, or exhaustive coverage of all presets.
"""
import base64, csv, io, re
from xml.etree import ElementTree
from PIL import Image,ImageDraw
from playwright.sync_api import expect


def definitions(root):
    text=(root/"src/shared/charts/chart-definitions.ts").read_text(encoding="utf8")
    def names(key):
        source=re.search(r"export const "+key+r" = \[(.*?)\] as const",text,re.S)
        assert source
        return set(re.findall(r'"([a-z-]+)"',source.group(1)))
    return names("chartKinds")|names("personalityKinds")


def screen(q,page,kind):
    page.evaluate("document.fonts.ready")
    page.evaluate("new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))")
    card=page.locator("section[data-chart-kind]")
    expect(card).to_have_attribute("data-chart-kind",kind)
    body=page.locator("#library-chart-body")
    expect(body).to_be_visible()
    dims=body.evaluate("""node=>({width:node.clientWidth,height:node.clientHeight,overflow:node.scrollWidth-node.clientWidth,
        marks:node.querySelectorAll("svg path,svg rect,svg line,svg polygon,svg circle,svg text, td,canvas").length,
        text:node.innerText.length,brokenImages:[...node.querySelectorAll('img')].filter(x=>x.complete&&!x.naturalWidth).length})""")
    assert dims["height"]>40 and dims["width"]>200 and (dims["marks"]>0 or dims["text"]>10) and not dims["brokenImages"],(kind,dims)
    path=q.out/f"visual-{kind}.png"
    raw=card.screenshot(path=path,animations="disabled")
    img=Image.open(io.BytesIO(raw)).convert("RGB")
    # No screenshot transformations are used as evidence: hashes refer to actual browser captures.
    assert min(img.size)>90 and (img.getcolors(maxcolors=32) is None),kind
    return dict(**dims,sha256=q.sha(raw),file=path.name)


def contact_sheet(q,rows):
    # Unmodified full-size PNGs remain the source evidence. This index is for navigation only.
    for start in range(0,len(rows),9):
        count=min(9,len(rows)-start)
        index=Image.new("RGB",(min(3,count)*480,((count+2)//3)*332),"#dddde3")
        draw=ImageDraw.Draw(index)
        for i,item in enumerate(rows[start:start+9]):
            with Image.open(q.out/item["file"]) as thumb:
                thumb.thumbnail((470,300))
                left=(i%3)*480+4
                top=(i//3)*332+4
                draw.text((left,top),item["kind"],fill="#141620")
                index.paste(thumb,(left,top+18))
        index.save(q.out/f"index-{1+start//9}.png")


def gallery_preview_bytes(page):
    preview=page.locator("#library-preflight-image")
    expect(preview).to_be_visible()
    encoded=preview.evaluate("""async node=>{
        const file=await (await fetch(node.src)).blob()
        const reader=new FileReader()
        const loaded=new Promise((resolve,reject)=>{ reader.onload=()=>resolve(reader.result); reader.onerror=reject })
        reader.readAsDataURL(file)
        return (await loaded).split(",")[1]
    }""")
    return base64.b64decode(encoded)


def check_title_cancel(page):
    trigger=page.locator("#library-title-quick-edit")
    trigger.press("Enter")
    draft=page.locator("#library-title-draft")
    expect(draft).to_be_focused()
    draft.fill("未保存的图表标题")
    for key in ("refresh","undo","fork"):
        expect(page.locator("#joined-chart-"+key)).to_be_disabled()
    draft.press("Escape")
    expect(trigger).to_be_focused()
    expect(page.locator("#joined-chart-refresh")).to_be_enabled()
    expect(page.locator("#joined-chart-fork")).to_be_enabled()


def check_unframed_tools(q, page, url, browser, work):
    original_size=page.viewport_size
    check_title_cancel(page)
    image=q.export(page,"#library-card-png","column-wide.png")
    assert Image.open(io.BytesIO(image)).size[0]==3072
    studio=q.page_for(browser,url,"studio","column-work-center")
    studio.locator("#sample-library").click()
    studio.locator("#center-list").select_option(work)
    studio.locator("#center-open").click()
    expect(studio.locator("#work-items")).to_have_value(work)
    assert q.export(studio,"#work-png","column-studio.png")==image
    studio.close()
    page.set_viewport_size({"width":390,"height":844})
    assert q.export(page,"#library-card-png","column-mobile.png")==image
    page.set_viewport_size(original_size)
    q.step("column-paper",work=work,sha256=q.sha(image))
    opener=page.locator("#library-preflight")
    theme=page.locator("#workspace-theme-toggle")
    original=page.locator("html").get_attribute("data-ui-theme")
    transparent=q.export(page,"#library-transparent-png","column-transparent.png")
    alpha=Image.open(io.BytesIO(transparent))
    assert alpha.size==Image.open(io.BytesIO(image)).size and alpha.getchannel("A").getextrema()==(0,255)
    for index in range(2):
        theme.click()
        opener.press("Enter")
        assert gallery_preview_bytes(page)==image
        if not index:
            page.locator("#library-preflight-paper").click()
            expect(page.locator("#library-preflight-dark")).to_be_visible()
            page.locator("#library-preflight-dark").click()
            expect(page.locator("#library-preflight-stage")).to_have_attribute("data-backdrop","dark")
            assert gallery_preview_bytes(page)==transparent
        panel=page.locator("#library-preflight-dialog")
        colors=panel.evaluate("""node=>{
            const palette=e=>{const s=getComputedStyle(e);return [s.color,s.getPropertyValue("--surface-subtle")]}
            return [!!node.closest("[data-theme]"),palette(node.closest("main")),palette(node)]
        }""")
        assert not colors[0] and colors[1]==colors[2],colors
        page.locator("#library-preflight-close").press("Escape")
        expect(opener).to_be_focused()
    expect(page.locator("html")).to_have_attribute("data-ui-theme",original)
    page.locator("#library-toggle-editor").click()
    expect(page.locator("#library-edit-title")).to_be_visible()
    assert page.locator("#chart-editor-name-0").evaluate("input=>input.clientWidth>=144")
    page.locator("#library-visual-cancel").click()
    expect(page.locator("#library-toggle-editor")).to_be_focused()


def exercise(q,url,chrome,firefox):
    kinds=definitions(q.ROOT)
    a=q.page_for(chrome,url,"charts","chromium-visuals")
    # A taller real viewport keeps the sticky site toolbar outside tall card captures.
    # It does not alter document CSS or turn off scrollers within the chart.
    a.set_viewport_size({"width":1650,"height":2420})
    card=a.locator("section[data-chart-kind]")
    status=a.locator("#joined-chart-status")
    expect(status).to_have_attribute("data-state","template")
    nav=a.locator("#chart-navigation")
    buttons=nav.locator('button[data-testid^="chart-collection-"]').evaluate_all("items=>items.map(x=>x.dataset.testid)")
    families=[x for x in buttons if re.fullmatch("chart-collection-[0-9]+",x)]
    rows=[];saved={}
    for family in families:
        group=a.get_by_test_id(family)
        group.click()
        expect(group).to_have_attribute("aria-pressed","true")
        ids=nav.locator('button[data-testid^="library-"]').evaluate_all("items=>items.map(x=>x.dataset.testid)")
        assert ids,family
        for i,key in enumerate(ids):
            if group.get_attribute("aria-pressed")!="true":group.click()
            button=a.get_by_test_id(key)
            button.click()
            expect(button).to_have_attribute("aria-current","true")
            expect(status).to_have_attribute("data-state","template")
            kind=card.get_attribute("data-chart-kind")
            assert kind in kinds and kind not in saved,(kind,saved.keys())
            title=a.locator("#library-chart-title").inner_text().strip()
            assert title
            template=q.decoded(q.export(a,"#library-export",f"input-{kind}.json"))
            assert template["title"]==title and template["kind"]==kind
            theme=["warm","dark","academic"][(len(rows)+q.args.seed)%3]
            a.locator("#library-theme-select").select_option(theme)
            expect(status).to_have_attribute("data-state","saved",timeout=12000)
            expect(status).to_have_attribute("data-version","1")
            work=status.get_attribute("data-id")
            assert work and work not in [r["id"] for r in rows]
            item=q.v2["fetch"](url,"work-items/"+work)
            doc=q.v2["document"](item)
            assert item["version"]==1 and item["id"]==item["body"]["id"]==work
            assert doc["libraryAppearance"]["theme"]==theme
            # readChartSpec gives threshold-history step charts an explicit metric
            # role. The built-in pre-import template may omit this derived flag.
            if kind=="step" and "thresholdHistory" in template and "seriesRole" not in template:
                template={**template,"seriesRole":"metric"}
                q.step("canonicalized-default",kind=kind,field="seriesRole",value="metric")
            assert {k:v for k,v in doc.items() if k!="libraryAppearance"}=={k:v for k,v in template.items() if k!="libraryAppearance"},kind
            saved[kind]=doc
            if kind=="column":
                check_unframed_tools(q,a,url,chrome,work)
                expect(status).to_have_attribute("data-version","1")
            if kind in ("histogram","bullet","area-bubble","band-line"):
                svg=q.export(a,"#library-native-svg",kind+"-vector.svg")
                root=ElementTree.fromstring(svg)
                assert root.tag=="{http://www.w3.org/2000/svg}svg" and root.get("viewBox")
                assert len(root.findall(".//{*}text"))>3 and not root.findall(".//{*}image")
                assert not root.findall(".//{*}foreignObject") and not root.findall(".//{*}script")
                expect(status).to_have_attribute("data-version","1")
                q.step("gallery-svg",kind=kind,bytes=len(svg),sha256=q.sha(svg))
            capture=screen(q,a,kind)
            png=(i==0)
            if png:q.png(a,"#library-png",f"published-{kind}")
            row=dict(family=family,kind=kind,title=title,id=work,version=1,theme=theme,pngExport=png,**capture)
            rows.append(row)
            q.write("gallery.json",rows)
            q.step("gallery-saved",**row)
    assert set(saved)==kinds,(kinds-set(saved),set(saved)-kinds)
    contact_sheet(q,rows)
    a.close()
    b=q.page_for(firefox,url,"charts","firefox-visuals")
    status=b.locator("#joined-chart-status")
    for row in rows:
        work=row["id"]
        kind=row["kind"]
        b.locator("#joined-chart-select").select_option(work)
        expect(status).to_have_attribute("data-id",work)
        expect(status).to_have_attribute("data-state","saved")
        expect(b.locator("section[data-chart-kind]")).to_have_attribute("data-chart-kind",kind)
        doc=q.decoded(q.export(b,"#library-export",f"readback-{kind}.json"))
        assert doc==saved[kind],kind
        q.step("gallery-firefox",kind=kind,id=work)
    b.close()
    with (q.out/"gallery.csv").open("w",encoding="utf-8-sig",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=list(rows[0]))
        writer.writeheader();writer.writerows(rows)
    q.step("gallery-complete",definitions=len(kinds),families=len(families),screens=len(rows),
           pngExports=sum(row["pngExport"] for row in rows),firefoxReadBack=len(rows))
