import assert from "node:assert/strict";
import test from "node:test";
import { centerAssetInput, centerChartInput, centerMatrixInput, centerTemplate, type CenterEntry } from "../src/app/builder/studio/center-entry-inputs";
import { WorkConflict } from "../src/app/builder/studio/work-conflict";
import { readPortable, type Item } from "../src/shared/work-items";

function prepared(kind:"asset"|"matrix"|"chart",id:string,version:number) {
  const example=centerTemplate(kind);
  assert.ok("kind" in example.body && example.body.kind===kind);
  const source={...example,id,version,body:{...example.body,id}};
  // Exercise the same ordinary importer used at the Work Center file input, not a private-work reader.
  return readPortable(JSON.stringify(source)) as Item;
}
test("ordinary create candidates preserve four template semantics; only the ranking allocates its own starter row",t=>{
  let n=0;t.mock.method(crypto,"randomUUID",()=>("aaaaaaaa-aaaa-4aaa-8aaa-"+String(++n).padStart(12,"0")) as ReturnType<Crypto["randomUUID"]>);
  const ranking=centerTemplate("ranking");assert.ok("dataset" in ranking.body);
  assert.deepEqual(ranking.body.dataset.models,[{rowId:"aaaaaaaa-aaaa-4aaa-8aaa-000000000002",name:"模型 1",provider:"自建",score:0,cost:null,publicApi:null}]);
  assert.equal(ranking.version,0);
  const all=[ranking,...(["matrix","chart","asset"] as const).map(kind=>centerTemplate(kind))];
  assert.equal(n,5);assert.equal(new Set(all.map(s=>s.id)).size,4);
  for(const a of all.slice(1)){assert.ok("kind" in a.body);assert.equal(a.body.id,a.id);assert.equal(a.version,0);}
});
test("chart imports pass the identical body and version; creating a titled template is detached and keeps its original bytes",()=>{
  const a=prepared("chart","chart-draft",7),original=JSON.stringify(a);
  const imported=centerChartInput(a);assert.equal(imported.body,a.body);assert.deepEqual([imported.action,imported.source,imported.version],["import",a.id,7]);
  const created=centerChartInput(a,"同名");assert.notEqual(created.body,a.body);assert.deepEqual([created.action,created.source,created.version,created.body.id],["create","",0,""]);
  const doc=JSON.parse(a.body.document);doc.title="同名";assert.equal(created.body.document,JSON.stringify(doc));
  assert.equal(JSON.stringify(a),original);
});
test("matrix copy changes only its title; asset alias copy is normalized and cannot relabel the original",()=>{
  const matrix=prepared("matrix","matrix-draft",9),mBefore=JSON.stringify(matrix);
  const m=centerMatrixInput("copy",matrix,"同名 副本");assert.deepEqual([m.source,m.version,m.body.id],[matrix.id,9,matrix.id]);
  const d=JSON.parse(matrix.body.document);d.spec.title="同名 副本";assert.equal(m.body.document,JSON.stringify(d));
  assert.deepEqual(d.spec.rows.map((r:{values:unknown[]})=>r.values),[[0,82,91.2],[80,null,50],[99,99,99]]);
  assert.equal(centerMatrixInput("create",matrix).body.id,"");assert.equal(JSON.stringify(matrix),mBefore);
  const asset=prepared("asset","asset-draft",4),aBefore=JSON.stringify(asset);
  const copied=centerAssetInput("copy",asset,"新别名");assert.deepEqual([copied.source,copied.version,copied.body.id],[asset.id,4,asset.id]);
  assert.equal(JSON.parse(copied.body.document).alias,"新别名");assert.equal(centerAssetInput("create",asset).source,"");assert.equal(JSON.stringify(asset),aBefore);
});
test("wrong kinds and mismatched identities keep the original conflict class and do not rewrite input",()=>{
  const ch=prepared("chart","chart-A",2),ma=prepared("matrix","matrix-A",2),as=prepared("asset","asset-A",2);
  for(const [fn,bad] of [[(e:CenterEntry)=>centerChartInput(e),[ma,{...ch,id:"other"}]],
    [(e:CenterEntry)=>centerMatrixInput("import",e),[ch,{...ma,id:"other"}]],[(e:CenterEntry)=>centerAssetInput("import",e),[ma,{...as,id:"other"}]]] as const){
    for(const e of bad){const initial=JSON.stringify(e);assert.throws(()=>fn(e),WorkConflict);assert.equal(JSON.stringify(e),initial);}
  }
});
