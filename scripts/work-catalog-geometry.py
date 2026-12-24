"""Playwright geometry audit. Only a supplied, isolated standalone runtime; no existing profile."""
import os, re, sys, subprocess, json, argparse
from datetime import datetime, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

arg = argparse.ArgumentParser(description=__doc__)
arg.add_argument("--runtime", type=Path, required=True)
arg.add_argument("--evidence", type=Path, required=True)
arg.add_argument("--engine", choices=["chromium", "firefox"], default="chromium")
opts = arg.parse_args()
out = opts.evidence.resolve()
out.mkdir(parents=True, exist_ok=False)

def utc():
    return datetime.now(timezone.utc).isoformat()

report = dict(start_utc=utc(), build=(opts.runtime / ".next/BUILD_ID").read_text().strip(), steps=[])
errors, work = [], []
server = subprocess.Popen(["node", "server.js"], cwd=opts.runtime, env={**os.environ, "PORT": "0", "WILDBENCH_SAMPLE_DIR": ""},
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
try:
    for line in server.stdout:
        found = re.search(r"port: (\d+)", line)
        if found:
            break
    else:
        raise RuntimeError("no local server")
    origin = "http://127.0.0.1:" + found[1]
    with sync_playwright() as pw, getattr(pw, opts.engine).launch(executable_path=os.getenv("QA_CHROMIUM") if opts.engine == "chromium" else None) as browser:
        report.update(browser=browser.version, engine=opts.engine)
        p = browser.new_page(viewport={"width":1500, "height":950}, reduced_motion="reduce")
        p.route("**/*", lambda r: r.continue_() if r.request.url.startswith((origin+"/", "data:", "blob:")) else r.abort())
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("request", lambda r: work.append(r.url) if re.search(r"/api/v1/(work-|packs|migrations)", r.url) else None)
        p.set_default_timeout(10000)
        p.goto(origin + "/builder/models")
        p.get_by_role("combobox", name="浏览方式").select_option("publisher")
        p.get_by_role("combobox", name="模型收录范围").select_option("all")
        query = p.get_by_role("searchbox", name="搜索模型名称、厂商、版本或用途")
        count = p.locator('p[id$="-counts"]').first
        def step(label, image=True):
            p.evaluate("async()=>{await document.fonts.ready;for(let n=0;n<4;n++) await new Promise(requestAnimationFrame)}")
            p.wait_for_timeout(220)
            data = p.evaluate("""() => {
              const grid=document.querySelector('[data-catalog-grid]'), root=document.documentElement;
              const cards=Array.from(grid.querySelectorAll('[data-catalog-card]')).map(c=>({
                id:c.dataset.catalogCard, y:c.getBoundingClientRect().top, x:c.getBoundingClientRect().left,
                bottom:c.getBoundingClientRect().bottom, trigger:c.dataset.testid
              })).filter(c=>c.y>=60 && c.bottom<=innerHeight);
              return {height:grid.offsetHeight, elements:grid.querySelectorAll('*').length, scrollY,
                overflow:root.scrollWidth-root.clientWidth, focus:document.activeElement?.dataset.catalogCard,
                rail:document.activeElement?.dataset.sectionJump, first:cards.at(0), last:cards.at(-1),
                sections:Array.from(grid.querySelectorAll('h3')).map(e=>[e.id,e.getBoundingClientRect().top+scrollY])};
            }""")
            data.update(label=label, inventory=count.inner_text(), utc=utc())
            report["steps"].append(data)
            print(label, data["height"], data["elements"], data["overflow"], (data.get("first") or {}).get("id"), flush=True)
            assert data["inventory"]=="当前对象 4137 项" and data["overflow"]<=1, data
            if image:
                p.screenshot(path=out/(label+".png"), animations="disabled")
            return data
        for width in [1500, 950, 680, 390, 1500]:
            p.set_viewport_size({"width":width,"height":950})
            query.fill("z-no-match-x-2389456")
            p.wait_for_function("!document.querySelector('[data-catalog-card]')")
            query.fill("")
            p.wait_for_function("!!document.querySelector('[data-catalog-card]')")
            result=step("width-"+str(width), width in [390,1500])
            if width==1500:
                assert result["first"]
        p.locator('[data-section-jump="publisher-M"]').first.click()
        middle=step("rail-M")
        assert middle["first"]
        target=middle["first"]
        p.get_by_test_id(target["trigger"]).first.click()
        p.locator("#studio-model-library-detail-back").click()
        restored=step("restored")
        assert restored["focus"]==target["id"] and abs(restored["first"]["y"]-target["y"])<=2
        rail=p.locator("[data-section-jump]")
        rail.first.focus()
        p.keyboard.press("End")
        end=step("rail-end")
        assert end["rail"] == rail.last.get_attribute("data-section-jump")
        p.keyboard.press("Home")
        home=step("rail-home")
        assert home["rail"] == rail.first.get_attribute("data-section-jump")
        # Focus the offscreen block entry, then require native Tab to move to the next card.
        sentinel=p.locator('[data-catalog-grid] button[aria-label^="浏览从 "]').first
        sentinel.focus()
        p.wait_for_function("!!document.activeElement?.dataset.catalogCard")
        first=p.evaluate("document.activeElement.dataset.catalogCard")
        p.keyboard.press("Tab")
        p.wait_for_function("a=>!!document.activeElement?.dataset.catalogCard && document.activeElement.dataset.catalogCard!==a",arg=first)
        focus=step("keyboard",False)
        assert focus["focus"]!=first
        p.evaluate("window.scrollTo(0,document.documentElement.scrollHeight)")
        tail=step("bottom")
        assert tail["last"]
        p.evaluate("window.scrollTo(0,0)")
        top=step("top")
        assert top["first"]["id"]==result["first"]["id"]
        assert not work and not errors
        report["status"]="passed"
finally:
    server.terminate()
    report.update(server_exit_after_terminate=server.wait(timeout=15), end_utc=utc(), errors=errors, work_requests=work)
    (out/"geometry.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
