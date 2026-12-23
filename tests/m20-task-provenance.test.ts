import assert from "node:assert/strict";
import {test} from "node:test";
import {currentExample,astraComparison,historicalExample} from "../src/app/builder/ranking-snapshot-data";
import {LEADERBOARD_PRESETS} from "../src/app/builder/leaderboard-presets";
import {taskReader,rankingFilter} from "../src/app/builder/_leaderboards/ranking-filters-data";
import {parseEditableRows,toEditableRows} from "../src/app/builder/_overview/editable-ranking-rows";
import {readDataset} from "../src/shared/ranking";

const cold=(d:typeof historicalExample)=>readDataset(JSON.stringify(d));
test("dated task observations and explicit missing never inherit a November row by alias",()=>{
  const d=cold(astraComparison), before=JSON.stringify(d);
  const max=d.models.find(r=>r.name==="GPT-6.2 Astra (max)")!,low=d.models.find(r=>r.name==="GPT-6.2 Astra (low)")!;
  assert.equal(max.taskMinutes,13.8);assert.equal(low.taskMinutes,1.8);
  const edits=toEditableRows(d.models,"m20");const m=edits.find(r=>r.rowId===max.rowId)!,l=edits.find(r=>r.rowId===low.rowId)!;
  m.taskMinutes=""; l.name=max.name;l.taskMinutes="";
  const changed=cold({...d,models:parseEditableRows(edits,d,d.costLabel)});
  const got=changed.models.find(r=>r.rowId===max.rowId)!, alias=changed.models.find(r=>r.rowId===low.rowId)!;
  for(const r of [got,alias]){assert.equal(r.taskMinutes,null);assert.equal(taskReader(changed)(r).minutes,null);assert.equal(rankingFilter(changed,new URLSearchParams({minutes:"17"}))(r),false);}
  assert.equal(alias.originalIdentity?.name,low.name);
  assert.equal(taskReader(changed)({...got,taskMinutes:0}).minutes,0);
  // An old wire without the field was not evidence of a new measurement either.
  const {taskMinutes:_,...omitted}=got;void _;
  assert.equal(taskReader({...changed,models:[omitted]})(omitted).minutes,null);
  assert.equal(JSON.stringify(d),before);
  assert.equal(currentExample.models.find(r=>r.name==="GPT-6.3 Astra (max)")?.score,64);
});
test("explicit legacy provenance retains the historic fallback, explicit clearing suppresses it and unrelated lookalikes do not inherit it",()=>{
  const old=cold(historicalExample), base=old.models.find(r=>r.name==="GPT-6.2 Astra (max)")!;
  assert.equal(taskReader(old)(base).minutes,16.4);
  assert.equal(taskReader({...old,source:"新来源"})(base).minutes,null);
  assert.equal(taskReader({...old,models:[{...base,rowId:"other"},base]})(base).minutes,null);
  const withIds={...old,models:old.models.map((r,i)=>({...r,rowId:"historic-"+i}))};
  const edit=toEditableRows(withIds.models,"legacy").map(r=>r.name===base.name?{...r,taskMinutes:""}:r);
  const clear=cold({...withIds,models:parseEditableRows(edit,withIds,withIds.costLabel)});
  const cleared=clear.models.find(r=>r.name===base.name)!;
  assert.equal(cleared.taskMinutes,null);assert.equal(taskReader(clear)(cleared).minutes,null);
  assert.equal(taskReader(clear)({...cleared,taskMinutes:0}).minutes,0);
  const time=LEADERBOARD_PRESETS.find(x=>x.id==="aa-time-per-task-202611")!.dataset;
  const beam=time.models.find(r=>r.name==="Beam 1.0")!;
  assert.equal(taskReader(time)(beam).costSource,"snapshot");
  assert.equal(taskReader({...time,source:"自定义"})(beam).cost,null);
  assert.equal(taskReader(time)({...beam,cost:0}).cost,0);
});
