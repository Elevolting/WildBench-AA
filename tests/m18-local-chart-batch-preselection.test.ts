import assert from "node:assert/strict";
import {test} from "node:test";
import type {WorkSummary} from "../src/shared/work-library";
import {enqueueLocalCharts,localChartBatchChoices} from "../src/shared/local-chart-batch";

const chart=(id:string):WorkSummary=>({id,kind:"chart",title:"同名",version:2,trashed:false,count:1,updatedAt:"2026-01-01T00:00:00Z",lastOpened:null});
test("before freeze an absent, recycled or otherwise ineligible pick stays identifiable; remaining picks never retarget by title",()=>{
  const a=chart("synthetic-A"),b=chart("synthetic-B"),c=chart("synthetic-C"),picked=[a,b],before=JSON.stringify(picked);
  for(const directory of [[b,c],[{...a,trashed:true},b,c],[{...a,kind:"ranking" as const},b,c]]){
    const {eligible,unlisted}=localChartBatchChoices(directory,picked);
    assert.deepEqual(eligible.map(w=>w.id),[b.id,c.id]);assert.deepEqual(unlisted,[a]);assert.equal(unlisted[0],a);
    const remaining=picked.filter(w=>w.id!==unlisted[0].id);
    assert.deepEqual(enqueueLocalCharts(remaining).map(j=>[j.ordinal,j.work.id,j.work.version]),[[1,b.id,2]]);
  }
  assert.equal(JSON.stringify(picked),before);
});
test("an incomplete refresh cannot discard checked versions; reappearing IDs are not stale-authority replacements",()=>{
  const a=chart("synthetic-A"),b=chart("synthetic-B"),picked=[b,a],before=JSON.stringify(picked);
  assert.deepEqual(localChartBatchChoices([],picked).unlisted,[b,a]);
  assert.deepEqual(localChartBatchChoices([a,b],picked).unlisted,[]);
  const renamed={...a,title:"新名",version:3};
  assert.deepEqual(localChartBatchChoices([renamed,b],picked).unlisted,[]); // The existing freeze guard must still require fresh confirmation.
  assert.equal(JSON.stringify(picked),before);assert.deepEqual(picked.map(w=>[w.id,w.version]),[[b.id,2],[a.id,2]]);
});
