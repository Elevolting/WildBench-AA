import assert from "node:assert/strict";
import { test } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { temporaryWorkStores } from "./temporary-work-stores";
import { centerTemplate } from "../src/app/builder/studio/center-entry-inputs";
import { apiPrefix } from "../src/shared/import-api";
import { legacyFixtures } from "../src/shared/work-fixtures";
import { itemsRoute, type Item } from "../src/shared/work-items";
import { workRoute, type WorkBoard, type WorkSummary } from "../src/shared/work-library";
import { bindLibrary, joinedHeaders } from "../src/app/builder/work-session-headers";
import { CenterGalleryIntervalRequired } from "../src/app/builder/studio/center-gallery-interval-open";
import { centerPrivateMatrixNotice } from "../src/app/builder/studio/center-private-matrix-policy";
import { centerIntervalNotice } from "../src/app/builder/studio/center-studio-open";
import { WorkConflict } from "../src/app/builder/studio/work-conflict";
import { readCenterVersion, requestOrdinaryCenter, writeCenterDocument, exportCenterPortable } from "../src/app/builder/studio/center-document-actions";

function target(id: string, kind: WorkSummary["kind"], version: number): WorkSummary {
  return {id,kind,version,title:"合成",updatedAt:"2026-12-12T00:00:00.000Z",count:1,trashed:false,lastOpened:null};
}
test("old ranking and chart use the bound library and exact id, body id, kind and head",async t=>{
  const previousFetch=globalThis.fetch, previousLibrary=joinedHeaders()["X-WildBench-Library"];
  t.after(()=>{globalThis.fetch=previousFetch; bindLibrary(previousLibrary);});
  const library="center-actions-synthetic";bindLibrary(library);
  // The existing legacy fixture's original work ID, row content and date, not a newly shaped ranking.
  const fixtures=legacyFixtures(), board=JSON.parse(fixtures[0].raw).boards[0] as WorkBoard;
  const chart:Item={id:"legacy-column",version:5,body:{id:"legacy-column",kind:"chart",document:JSON.parse(fixtures[3].raw).document}};
  const ranking={id:board.id,version:3,body:board};
  let reply: unknown=ranking;
  const calls:{path:string;method:string;body?:string}[]=[];
  globalThis.fetch=async(input,init)=>{
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),library);
    calls.push({path:String(input),method:init?.method??"GET",body:typeof init?.body==="string"?init.body:undefined});
    return Response.json(reply);
  };
  const original = await readCenterVersion(target(ranking.id,"ranking",3));
  assert.deepEqual(original,ranking);
  reply=chart;
  const checked=await readCenterVersion(target(chart.id,"chart",5)); assert.deepEqual(checked,chart);
  assert.deepEqual(calls.map(c=>[c.path,c.method]),[[apiPrefix+workRoute+"/"+board.id,"GET"],[apiPrefix+itemsRoute+"/"+chart.id,"GET"]]);
  for (const inconsistent of [{...chart,id:"other"}, {...chart,body:{...chart.body,id:"other"}},
    {...chart,body:{...chart.body,kind:"matrix"}},{...chart,version:6}]) {
    reply=inconsistent; await assert.rejects(()=>readCenterVersion(target(chart.id,"chart",5)),
      (e:unknown)=>e instanceof WorkConflict && e.message==="原作品已经变化，请刷新后再操作。");
  }
  assert.deepEqual(calls.slice(2).map(c=>c.method),["GET","GET","GET","GET"]);
  reply = chart;
  const late = readCenterVersion(target(chart.id, "chart", 5));
  bindLibrary("different-library");
  bindLibrary(library);
  await assert.rejects(late, WorkConflict);
});

test("a rejected rename leaves the original object and winning SQLite revision intact", async t => {
  const { dir, open } = temporaryWorkStores(t, "wa-center-rename-");
  const db = open(dir);
  const app = createServerApp({ version: "test", buildId: "center-rename" }, null, db);
  const previous = globalThis.fetch, before = joinedHeaders()["X-WildBench-Library"];
  t.after(() => { globalThis.fetch = previous; bindLibrary(before); });
  const library = libraryIdentity(db).id;
  bindLibrary(library);
  globalThis.fetch = async (path, init) => {
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), library);
    if (init?.method === "PUT") {
      const input = JSON.parse(String(init.body));
      assert.match(input.operationId, /^[0-9a-f-]{36}$/);
      assert.equal(input.body.id, String(path).split("/").at(-1));
    }
    return app.request("http://localhost" + path, init);
  };
  for (const kind of ["ranking", "chart", "matrix", "asset"] as const) {
    const first = await writeCenterDocument(centerTemplate(kind), "原始名称");
    const source = await readCenterVersion(target(first.id, kind, 1));
    const original = structuredClone(source);
    const winning = await writeCenterDocument(source, "新标题");
    assert.deepEqual(source, original);
    await assert.rejects(writeCenterDocument(source, "旧窗口的标题"), WorkConflict);
    assert.deepEqual(source, original);
    assert.equal(db.history(first.id).length, 2);
    assert.deepEqual(await readCenterVersion(target(first.id, kind, 2)), winning);
    const body = winning.body;
    if ("dataset" in body) {
      assert.equal(body.dataset.title, "新标题");
      assert.ok("dataset" in original.body);
      assert.deepEqual(body.dataset.models, original.body.dataset.models);
    } else {
      const doc = JSON.parse(body.document);
      assert.equal(kind === "matrix" ? doc.spec.title : kind === "asset" ? doc.alias : doc.title, "新标题");
      if (kind === "chart") {
        assert.ok("document" in original.body);
        assert.deepEqual(doc.rows, JSON.parse(original.body.document).rows);
      }
    }
  }
});

test("ordinary private policy preserves each existing refusal without a download or additional request",async t=>{
  const old=globalThis.fetch;
  const matrix:Item={id:"mine",version:2,body:{id:"mine",kind:"matrix",document:JSON.stringify({version:3})}};
  let reads=0;
  t.after(()=>{globalThis.fetch=old;});
  globalThis.fetch=async (input,init)=>{reads++;assert.equal(String(input),apiPrefix+itemsRoute+"/mine");assert.equal(init?.method,"GET");return Response.json(matrix);};
  const refuses=(e:unknown)=>e instanceof WorkConflict && e.message===centerPrivateMatrixNotice;
  await assert.rejects(()=>readCenterVersion(target("mine","matrix",2)),refuses);
  await assert.rejects(()=>exportCenterPortable(matrix),refuses);
  await assert.rejects(()=>writeCenterDocument({...matrix,body:{...matrix.body,kind:"chart",document:'{"type":"wildbench-protected-box"}'}},"不应写入"),
    (e:unknown)=>e instanceof WorkConflict && e.message==="受保护箱线图请通过「打开」前往图表库修改标题；原件未更改。");
  assert.equal(reads,1);
  for(const [key,check] of [
    ["PRIVATE_INTERVAL_WORK_REQUIRED",(e:unknown)=>e instanceof WorkConflict && e.message===centerIntervalNotice],
    ["PRIVATE_INTERVAL_CHART_REQUIRED",(e:unknown)=>e instanceof CenterGalleryIntervalRequired],
  ] as const) await assert.rejects(()=>requestOrdinaryCenter(Promise.reject(new Error("请求未完成："+key))),check);
  const original=new TypeError("保持原错");await assert.rejects(()=>requestOrdinaryCenter(Promise.reject(original)),e=>e===original);
});
