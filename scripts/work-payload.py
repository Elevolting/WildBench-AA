"""Count actual uncompressed application payloads from Studio saves, not TCP overhead."""
import json, os, re, sqlite3, subprocess, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
app = Path(os.getenv("QA_APP", root / ".next/standalone")).resolve()
mode = os.getenv("PAYLOAD_MODE", "after")
with sync_playwright() as pw, pw.chromium.launch(executable_path=os.getenv("QA_CHROMIUM")) as browser:
    for count in (1, 100, 1000):
        with tempfile.TemporaryDirectory(prefix="wb-payload-") as directory:
            subprocess.run(["node", "-e", """
              const { WorkStore } = require(process.argv[1]);
              const store = new WorkStore(process.argv[2]);
              const data = require("./src/shared/catalog/example.json");
              data.models.forEach((m,i)=>m.rowId="r-"+i);
              data.sortDirection = "desc";
              for(let i=0;i<Number(process.argv[3]);i++){
                const id=i?"decoy-"+i:"default-example";
                store.save({id,operationId:"seed-"+i,baseVersion:0,
                  body:{id,updatedAt:"2026-01-01T00:00:00.000Z",customColors:{},dataset:{...data,title:id}}});
              }
              store.close();
            """, str(app / "api/backend/work-library/store.js"), directory, str(count)], cwd=root, check=True)
            proc = subprocess.Popen(["node", str(app / "server.js")], cwd=root, stdout=subprocess.PIPE, text=True,
                env=dict(os.environ, PORT="0", WILDBENCH_SAMPLE_DIR=directory))
            try:
                for line in proc.stdout:
                    found = re.search(r"port: (\d+)", line)
                    if found:
                        break
                assert found
                page = browser.new_page(viewport={"width":1500,"height":950})
                page.goto(f"http://127.0.0.1:{found[1]}/builder/studio?work=sample")
                page.click("#join-sample")
                page.click("#studio-ranking-batch-table")
                cell = page.locator("#studio-model-score-0")
                expect(cell).to_have_value("65")
                replies=[]
                page.on("response", lambda r: replies.append(r) if "/api/v1/" in r.url else None)
                with page.expect_response(lambda r: r.request.method == "PUT" and "default-example" in r.url):
                    cell.fill("74.375")
                    cell.press("Tab")
                expect(page.locator("#studio-ranking-save-status")).to_have_attribute("data-state","saved")
                log=[]
                for r in replies:
                    raw=r.body()
                    data=r.request.post_data_buffer or b""
                    if mode=="after":
                        assert b"decoy-" not in raw and b"decoy-" not in data
                    log.append(dict(method=r.request.method,path=r.url.split("/api/v1")[-1],sent=len(data),received=len(raw)))
                with sqlite3.connect(Path(directory)/"workspace.sqlite") as db:
                    versions=dict(db.execute("SELECT id, max(version) FROM revisions GROUP BY id"))
                    assert versions.pop("default-example")==2 and len(versions)==count-1 and all(v==1 for v in versions.values())
                print(json.dumps(dict(phase=mode,build=(app/".next/BUILD_ID").read_text().strip(),browser=browser.version,
                    count=count,version=[1,2],other_versions_changed=0,requests=log)),flush=True)
                page.close()
            finally:
                proc.terminate()
                proc.wait(timeout=8)
