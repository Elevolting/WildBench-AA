"""Same-environment sampling on localhost. Not a comparison to the user's Windows PC."""
import argparse
import json
import os
from pathlib import Path
import runpy
from statistics import median
from tempfile import TemporaryDirectory
from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name("work-library-acceptance.py")))
PREFIX = "#studio-model-library-"
GRID = "[data-catalog-grid]"
CARD = "[data-catalog-card]"


def frames(page, n=3):
    page.evaluate("n=>new Promise(done=>{function f(){if(--n<=0)done();else requestAnimationFrame(f)}requestAnimationFrame(f)})", n)


def open_catalog(page, url):
    page.set_default_timeout(12000)
    assert page.goto(url + "/builder/models", wait_until="domcontentloaded").ok
    page.locator(CARD).first.wait_for()
    page.evaluate("document.fonts.ready")
    frames(page)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")


def sample(page):
    page.locator(PREFIX + "model-scope").select_option("all")
    page.locator(PREFIX + "browse-mode").select_option("publisher")
    frames(page)
    count = page.locator(PREFIX + "counts").inner_text()
    print("Sampling", count)
    search = page.locator(PREFIX + "search")
    values = []
    for _ in range(5):
        search.fill("no-match-wildbench-qa")
        expect(page.locator(CARD)).to_have_count(0)
        page.evaluate("""() => {
            window.qaTimings = {};
            document.addEventListener("input",()=>{
              const start = performance.now(), out = window.qaTimings;
              requestAnimationFrame(()=>requestAnimationFrame(()=>out.second=performance.now()-start));
              const visible=()=>{
                const first=document.querySelector('[data-catalog-card]')?.getBoundingClientRect();
                if(first && first.height>0 && first.top<innerHeight && first.bottom>0)out.first=performance.now()-start;
                else requestAnimationFrame(visible)
              };requestAnimationFrame(visible)
            },{once:true,capture:true})
        }""")
        search.fill("")
        page.wait_for_function("window.qaTimings.first !== undefined && window.qaTimings.second !== undefined")
        values.append(page.evaluate("window.qaTimings"))
    stats = page.evaluate("""async () => {
        const frame = () => new Promise(r=>requestAnimationFrame(r));
        const seen=new Set();let peak=0, tail, end=0;
        for(let i=0;i<550;i++){
          await frame();await frame();
          const cards=Array.from(document.querySelectorAll('[data-catalog-card]'));
          peak=Math.max(peak,cards.length);
          for(const c of cards) seen.add(c.dataset.catalogCard);
          if(scrollY + innerHeight >= document.documentElement.scrollHeight-2){
            if(++end===4){tail=cards.at(-1)?.innerText;break}
          }else{end=0;scrollBy(0,Math.round(innerHeight*.86))}
        }
        return {peak,unique:seen.size,tail,scrollY}
    }""")
    assert stats.get("tail") and stats["scrollY"] > 1000, stats
    stats.update(count=count, samples=values, medianMs={k: median(v[k] for v in values) for k in ["second", "first"]})
    print("PASS long list", stats)
    return stats


def mobile(page, url, output):
    open_catalog(page, url)
    page.locator(PREFIX + "category").select_option("universities")
    expect(page.locator(PREFIX + "counts")).to_have_text("共 147 所高校")
    result = page.evaluate("""async () => {
      const frame=()=>new Promise(r=>requestAnimationFrame(r)), seen=new Map();
      let ended=0; scrollTo(0,0);
      for(let i=0;i<180;i++){
        await frame();await frame();await frame();
        for(const c of document.querySelectorAll('[data-university]')){
          const n=c.querySelector('[data-university-name]'), m=c.querySelector('[data-university-memberships]');
          if(!n || !m || !n.textContent || !m.textContent || n.getBoundingClientRect().top>=m.getBoundingClientRect().top
             || c.textContent.trim()!==(n.textContent+m.textContent).trim()) throw Error('unexpected label '+c.innerText);
          seen.set(c.dataset.catalogCard,[n.textContent,m.textContent]);
        }
        if(scrollY+innerHeight>=document.documentElement.scrollHeight-2){if(++ended===4)break}
        else {ended=0; scrollBy(0,Math.floor(innerHeight*.55))}
      }
      return Object.fromEntries(seen)
    }""")
    assert len(result) == 147, len(result)
    page.evaluate("scrollTo(0,0)")
    search = page.locator(PREFIX + "search")
    for query in ["PKU", "北大"]:
        search.fill(query)
        page.locator("[data-university-name]").filter(has_text="北京大学").first.wait_for(timeout=3000)
    page.screenshot(path=output / "mobile-alias.png")
    search.fill("")
    page.locator(PREFIX + "category").select_option("all")
    expect(page.locator(CARD).first).to_be_visible()
    frames(page, 5)
    return {"labels": result, **effort(page, output)}


def effort(page, output):
    search = page.locator(PREFIX + "search")
    search.fill("GPT")
    import re
    card = page.locator(CARD).filter(has_text=re.compile(r"[2-9] 个思考档位")).first
    for _ in range(25):
        frames(page)
        if card.count():
            break
        page.mouse.wheel(0, 500)
    card.evaluate("node=>node.scrollIntoView({block:'center'})")
    frames(page)
    card.focus()
    ident = card.get_attribute("data-catalog-card")
    offset = card.bounding_box()["y"]
    card.press("Enter")
    variants = page.locator('[data-testid^="model-effort-"]')
    variants.last.press("Enter")
    selected = variants.last.get_attribute("data-testid")
    expect(variants.last).to_have_attribute("aria-pressed", "true")
    page.locator(PREFIX + "detail-back").press("Enter")
    target = page.locator('[data-catalog-card="' + ident + '"]')
    expect(target).to_be_focused()
    frames(page, 6)
    final = target.bounding_box()["y"]
    page.screenshot(path=output / "mobile-return.png")
    target.press("Enter")
    current = page.locator('[data-testid^="model-effort-"][aria-pressed=true]').first.get_attribute("data-testid")
    print("Mobile return", ident, offset, final, selected, current)
    assert selected == current and abs(offset - final) < 4, (offset, final, selected, current)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    return {"card": ident, "before": offset, "after": final, "effort": current}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--project", type=Path, default=qa["ROOT"])
    parser.add_argument("--evidence", type=Path, required=True)
    parser.add_argument("--part", choices=["mobile", "list", "both", "effort"], default="both")
    args = parser.parse_args()
    args.evidence.mkdir(parents=True, exist_ok=False)
    server = qa["server"]
    report = {"build": (args.project / ".next/standalone/.next/BUILD_ID").read_text().strip()}
    with TemporaryDirectory() as t, server(Path(t) / "sample", web=True, project=args.project.resolve()) as url, sync_playwright() as p, \
            p.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
        report["version"] = browser.version
        try:
            if args.part in ("list", "both"):
                page = browser.new_page(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
                open_catalog(page, url)
                report["long"] = sample(page)
                page.close()
            if args.part != "list":
                page = browser.new_page(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
                if args.part == "effort":
                    open_catalog(page, url)
                    report["effort"] = effort(page, args.evidence)
                else:
                    report["mobile"] = mobile(page, url, args.evidence)
        except Exception:
            page.screenshot(path=args.evidence / "failure.png")
            raise
        finally:
            (args.evidence / "catalog.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions must be enabled")
    main()
