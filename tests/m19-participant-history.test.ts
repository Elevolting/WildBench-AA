import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../src/backend/api";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { readMatrixFile, serializeMatrixDraft } from "../src/shared/matrix-document";
import { readBenchmarkParticipant, type BenchmarkMember, type BenchmarkParticipant } from "../src/shared/benchmark-participant";
import { compareWorkRevisions, type WorkComparison } from "../src/shared/work-comparison";
import { readDataset } from "../src/shared/ranking";
import { sampleHeaders, workRoute } from "../src/shared/work-library";
import { itemsRoute } from "../src/shared/work-items";
import type { JsonObject } from "../src/shared/document-json";

const iso = "2026-12-01T11:00:00.000Z";
const member = (name: string, role: string): BenchmarkMember => ({
  kind: "model", name, role, provider: "合成", catalogId: "private-catalog-" + name,
  endpoint: "private-endpoint-" + name, configuration: "private-config-" + name, version: "v1", effort: "max", serviceTier: null,
});
const A = member("A", "生成"), B = member("B", "复核");
const AB = readBenchmarkParticipant({schema:1, id:"private-entrant", displayName:"原别名", mode:"sequence", members:[A,B]});
type Kind = "ranking" | "matrix";
function body(kind: Kind, p?: BenchmarkParticipant, endpoint?: string, historicalOnly = false): JsonObject {
  const id = "comparison-" + kind, row = { name:"同名", provider:"合成", ...(p && {participant:p}) };
  if (kind === "ranking") {
    const dataset = readDataset(JSON.stringify({title:"合成对照", source:"私有原作", sourceUrl:"#", metric:"原分",
      models:[{...row, rowId:"same-row", score:0, cost:null, publicApi:null, ...(endpoint && {endpoint}),
        ...(historicalOnly && {originalMeasurement:{score:0,cost:null,source:"私有原测",sourceUrl:"#",participant:AB}})}]}));
    return JSON.parse(JSON.stringify({id,updatedAt:iso,customColors:{},dataset}));
  }
  const axis = {label:"得分",format:"number",better:"higher",unit:"分",scale:"linear",reversed:false};
  const d = readMatrixFile(JSON.stringify({kind:"matrix",title:"合成对照",description:"私有原作",source:"合成",referenceUrl:"#",
    measures:[axis,{...axis,label:"成本"}],rows:[{...row,group:"合成",values:[0,null]}]}));
  return {id,kind,updatedAt:iso,document:serializeMatrixDraft({...d,rowIds:["same-row"],columnIds:["raw","cost"]})};
}
const compare = (kind: Kind, l: JsonObject, r: JsonObject) => {
  const id = "comparison-" + kind;
  return compareWorkRevisions({library:"synth",kind,id,head:2}, {
    from:{id,version:1,body:l,eventAt:null},to:{id,version:2,body:r,eventAt:null},
  });
};
const edits: [BenchmarkParticipant | undefined, string[]][] = [
  [AB, []], [{...AB, displayName:"新别名"}, ["参评别名"]], [{...AB, members:[B,A]}, ["成员顺序"]],
  [{...AB, members:[{...A,role:"路由"},B]}, ["成员角色"]], [{...AB, members:[{...A,effort:"low"},B]}, ["成员档位"]],
  [{...AB, members:[{...A,endpoint:"private-new",configuration:"private-other"},B]}, ["私有运行设置有变化"]],
  [{...AB,id:"private-independent"},["更换参评对象"]], [undefined,["解除参评绑定"]],
  [{...AB,mode:"parallel"},["协作模式"]], [{...AB,members:[A,{...B,version:"v2"}]},["成员版本"]],
  [{...AB,members:[{...A,catalogId:"private-another"},B]},["成员构成"]],
  [{...AB,members:[{...A,name:"甲"},B]},["成员显示资料"]],
  [{...AB,members:[{...B,role:"生成"},A]},["成员顺序","成员角色"]],
];
for (const kind of ["ranking","matrix"] as const) test(kind + ": history distinguishes measured rows from recipe edits without exposing private lookup fields", () => {
  const left = body(kind, AB), original = JSON.stringify(left);
  for (const [p,expected] of edits) {
    const c = compare(kind,left,body(kind,p)), row = c.rows[0];
    assert.equal(row.id,"same-row"); assert.deepEqual(row.changes,expected);
    assert.deepEqual([row.from!.values,row.to!.values],[[0,null],[0,null]]);
    assert.deepEqual(row.from!.participants,row.to!.participants);
    assert.doesNotMatch(JSON.stringify(c), /private-|私有原|catalogId|configuration|sourceUrl|semanticKey/);
    if (p) {
      const view = row.to!.composition; assert.ok(view && view !== "withheld");
      assert.equal(view.displayName,p.displayName); assert.deepEqual(view.members.map(m=>[m.name,m.role,m.effort]),p.members.map(m=>[m.name,m.role,m.effort]));
    } else assert.equal(Object.hasOwn(row.to!, "composition"),false);
  }
  assert.deepEqual(compare(kind,body(kind),left).rows[0].changes,["登记参评绑定"]);
  assert.deepEqual(compare(kind,body(kind),body(kind)).rows[0].changes,[]);
  const unsafe = compare(kind,left,body(kind,{...AB,displayName:"https://private-marker.test"})).rows[0];
  assert.equal(unsafe.to!.composition,"withheld"); assert.deepEqual(unsafe.changes,["参评别名"]);
  assert.doesNotMatch(JSON.stringify(unsafe),/private-marker/);
  assert.equal(JSON.stringify(left),original);
});

test("joined history GET compares both actual immutable revisions, preserving pure endpoints and never restoring a historical binding", async t => {
  const dir = mkdtempSync(join(tmpdir(),"m19-joined-history-")), store = new WorkStore(dir);
  t.after(()=>{store.close();rmSync(dir,{force:true,recursive:true});});
  const api = createApi({version:"test",buildId:"history"},store), library = libraryIdentity(store).id;
  for (const kind of ["ranking","matrix"] as const) {
    const id = "comparison-" + kind, first = body(kind,AB,"private-outer-old"),
      second = body(kind,{...AB,members:[B,{...A,effort:"low"}]},"private-outer-new");
    for (const [i,data] of [first,second].entries()) store.save({id,baseVersion:i,operationId:"synthetic-" + id + i,body:data});
    const before = store.revisionPair(id,kind,2,1,2);
    const r = await api.request((kind === "ranking" ? workRoute : itemsRoute) + "/" + id + "/history/1/compare/2",
      {headers:{...sampleHeaders,"X-WildBench-Library":library,"X-WildBench-Head-Version":"2"}});
    assert.equal(r.status,200); const c = await r.json() as WorkComparison;
    assert.deepEqual(c.rows[0].changes,kind === "ranking" ? ["成员顺序","成员档位","私有运行设置有变化"] : ["成员顺序","成员档位"]);
    assert.doesNotMatch(JSON.stringify(c),/private-|私有原|sourceUrl/);
    assert.deepEqual(store.revisionPair(id,kind,2,1,2),before); assert.equal(store.get(id)?.version,2);
  }
  const legacy = body("ranking",undefined,"legacy-endpoint"), historical = body("ranking",undefined,"private-old-outer",true);
  assert.equal(compare("ranking",legacy,legacy).rows[0].from?.endpoint,"legacy-endpoint");
  const c = compare("ranking",historical,legacy); assert.deepEqual(c.rows[0].changes,["私有运行设置有变化"]);
  for (const side of [c.rows[0].from,c.rows[0].to]) {assert.equal(side?.endpoint,null);assert.equal(side?.composition,undefined);}
});
