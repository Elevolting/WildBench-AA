"""Exercise standalone UI on generated temporary files only. Usage: python scripts/work-center.py NEW_DIRECTORY"""
from pathlib import Path
import os, runpy, sys, json
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
qa = runpy.run_path(str(Path(__file__).with_name('work-library-acceptance.py')))
out = Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=False, parents=True)
def locate(name):
    return page.locator('#' + name)
def click(name):
    locate(name).click()
    expect(locate('work-refresh')).to_be_enabled(timeout=18000)
def note():
    text=locate("work-feedback").inner_text()
    print(text,flush=True)
    return text
def downloaded(name):
    with page.expect_download() as pending:
        click(name)
    file = out / (name + ".json")
    pending.value.save_as(file)
    return json.loads(file.read_text())
def save_report():
    page.screenshot(path=out/'center.png')
def current():
    return locate('center-list').input_value()

with TemporaryDirectory() as temp, sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
    root=Path(temp)
    folder=root/'离线 作品中心'
    with qa["server"](folder, True) as url, browser.new_context(viewport=dict(width=1560,height=980)) as context:
        page=qa["join"](context,url)
        click('sample-library')
        locate("center-search").fill('default-example')
        portable=downloaded('center-portable')
        assert all(x.startswith('data:image/') for x in portable['body']['artwork']['logos'])
        assert len(portable['body']['artwork']['logos'])>0
        for kind,title in (("ranking","新榜"),("asset","厂商甲"),("chart","图表乙"),("matrix","矩阵丙")):
            locate('center-kind').select_option(kind)
            locate('center-title').fill(title)
            click("center-create")
            assert '新建' in note()
            assert title in locate("center-list").locator('option:checked').inner_text()
            if kind == "asset":
                icon=qa["ROOT"]/"public/img/builder-providers/jd-official.png"
                locate("work-icon").set_input_files(icon)
                expect(locate("work-feedback")).to_contain_text("图标已载入")
                locate("work-title").press("Control+Enter")
                expect(locate("work-feedback")).to_contain_text("已保存至 v2")
                saved_icon=downloaded("work-document")
                import base64
                assert base64.b64decode(saved_icon["logo"].split(",")[1])==icon.read_bytes()
                (out/"asset-v2.json").write_text(json.dumps(saved_icon,ensure_ascii=False))
                print("asset image matched after keyboard commit")
        original=current()
        before=downloaded('work-export')
        matrix=json.loads(before["body"]["document"])
        assert len(set(matrix["rowIds"])) == 3 and len(set(matrix["columnIds"])) == 3
        locate("work-cell-0-0").fill("74.375")
        page.keyboard.press("Escape")
        expect(locate('work-cell-0-0')).to_have_value('74.375')
        expect(locate("center-open")).to_be_disabled()
        click("work-undo")
        expect(locate('work-cell-0-0')).to_have_value('0')
        locate("work-cell-0-0").fill("74.375")
        click('work-save')
        assert 'v2' in note()
        locate('center-title').fill("迁入后改名")
        click('center-rename')
        assert '重命名' in note()
        click('center-history')
        click('center-version-1')
        assert 'v1' in note()
        expect(locate('work-cell-0-0')).to_have_value('0')
        click('center-copy')
        copy=current()
        assert copy != original
        locate("center-list").select_option(original)
        click("center-trash")
        locate('center-trash-view').check()
        assert current() == original
        click("center-trash")
        locate('center-trash-view').uncheck()
        locate("center-list").select_option(original)
        click("center-trash")
        locate("center-list").select_option(copy)
        click("center-open")
        expect(locate('work-title')).to_have_value("矩阵丙 副本")
        after=downloaded('work-document')
        assert after["rowIds"]==matrix["rowIds"] and after["columnIds"]==matrix["columnIds"]
        save_report()
        page.close()
    with qa["server"](folder, True) as url, browser.new_context() as context:
        page=qa["join"](context,url)
        click("sample-library")
        locate("center-search").fill("矩阵丙 副本")
        assert current()==copy
        click("center-open")
        locate("work-cell-0-1").fill("70.625")
        click('work-save')
        assert 'v2' in note()
        item=downloaded('work-export')
        assert item['id']==copy and json.loads(item['body']['document'])["spec"]["rows"][0]["values"]==[0,70.625,91.2]
        print("restart → search → edit → v2 verified")
    with qa["server"](root/'新中文 环境',True) as url, browser.new_context() as context:
        page=qa["join"](context,url)
        click('sample-library')
        bad={**portable,"id":"mismatched"}
        locate("center-file").set_input_files(dict(name="invalid.json", mimeType="application/json",buffer=json.dumps(bad).encode()))
        expect(locate("work-feedback")).to_contain_text("ID 不一致")
        assert len(qa["listed"](url))==1
        print("mismatched IDs rejected before write")
        locate("center-file").set_input_files(out/"center-portable.json")
        expect(locate('work-feedback')).to_contain_text("已导入独立副本")
        assert current() != portable["id"]
        restored=qa["api"](url,current())
        for key in ("dataset","artwork","customColors"):
            assert portable['body'][key] == restored['body'][key]
        locate("center-open").click()
        expect(locate("work-refresh")).to_have_count(0)
        expect(locate('sample-library')).to_be_visible()
        expect(locate('studio-model-score-0')).to_have_value('65')
        print("new independent library: portable self-contained JSON",len(portable["body"]["artwork"]["logos"]),"embedded logos, sample opens at 65")
        page.goto(url+"/builder?snapshot=default&tab=compare&snapshot-default-left=snapshot-5&snapshot-default-right=snapshot-0")
        expect(locate("share-mismatch")).to_be_visible()
        print("older positional comparison link blocked with explicit warning")
