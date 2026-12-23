import assert from "node:assert/strict";
import { test } from "node:test";
import { type RankedModel, type RankingDataset, readDataset } from "../src/shared/ranking";
import { readBenchmarkParticipant } from "../src/shared/benchmark-participant";
import { taskReader, rankingFilter } from "../src/app/builder/_leaderboards/ranking-filters-data";
import { aaTaskSnapshot } from "../src/app/builder/aa-task-snapshot";
import { builtinSnapshot, rankingPresets, snapshotId, rankingShareLink } from "../src/app/builder/_leaderboards/ranking-snapshot";
import type { RankingPair } from "../src/app/builder/_leaderboards/ranking-pair";
// This fixture is never a claim about a catalog run or measured score: only an in-memory alias collision.
const member={kind:"model",catalogId:"fixture:private-A",name:"合成成员A",provider:"合成",role:"执行",version:"fixture-v1",endpoint:null,effort:null,serviceTier:null,configuration:null};
const p=readBenchmarkParticipant({schema:1,id:"fixture-entrant",displayName:"合成别名",mode:"solo",members:[member]});
const r:RankedModel={rowId:"fixture-only",name:"Beam 1.0",provider:"Reflection",score:0,cost:null,publicApi:null};
const one:RankingDataset={title:"合成回归，不是测试结果",source:"合成源",sourceUrl:"https://artificialanalysis.ai/leaderboards/models",metric:"分",models:[r]};
const bindings=[
  {participant:p},
  {originalIdentity:{name:r.name,provider:r.provider,participant:p},originalMeasurement:{score:0,cost:null,source:"原合成记录",sourceUrl:"#"}},
  {originalMeasurement:{score:0,cost:null,source:"原合成记录",sourceUrl:"#",participant:p}},
];
test("a participant or its unresolved origin cannot inherit a similarly named single object's task measurements; explicit zero is retained",()=>{
  const query=new URLSearchParams({minutes:"2"});
  // M20: a caller-supplied URL and alias are no longer sufficient historical provenance.
  assert.equal(taskReader(one)(r).minutes,null);assert.equal(rankingFilter(one,query)(r),false);
  for(const binding of bindings){
    const typed={...r,...binding}, d=readDataset(JSON.stringify({...one,models:[typed]}));
    const row=d.models[0];assert.equal(taskReader(d)(row).minutes,null);assert.equal(rankingFilter(d,query)(row),false);
    assert.equal(taskReader(d)({...row,taskMinutes:0}).minutes,0);assert.equal(rankingFilter(d,new URLSearchParams({minutes:"0"}))({...row,taskMinutes:0}),true);
  }
  const timed={...one,metric:"每任务耗时（分钟）",costLabel:"USD/task"};
  assert.deepEqual(taskReader(timed)({...r,participant:p,cost:0}),{cost:0,costSource:"row",minutes:0});
  const released=aaTaskSnapshot[0],alias={...r,name:released.name,provider:released.provider};
  assert.equal(taskReader(timed)(alias).cost,null);
  assert.deepEqual(taskReader(timed)({...alias,participant:p}),{cost:null,costSource:null,minutes:0});
});
test("built-in URLs never substitute a single object for a participant or include member settings; old clean preset is unchanged",()=>{
  const original=rankingPresets[0],envelope=JSON.stringify(original),none={left:"",right:""} as RankingPair;
  assert.equal(snapshotId(original),"default");assert.equal(builtinSnapshot("default"),original);
  for(const binding of bindings){
    const cloned=structuredClone(original);Object.assign(cloned.models[0],binding);
    assert.equal(snapshotId(readDataset(JSON.stringify(cloned))),undefined);
    assert.throws(()=>rankingShareLink("https://example.invalid/ranking","default",none,[],cloned.models),/完整可编辑 JSON/);
    const portable=readDataset(JSON.stringify(cloned));assert.deepEqual(portable.models[0].participant,cloned.models[0].participant);
  }
  assert.equal(JSON.stringify(original),envelope);
  const url=rankingShareLink("https://example.invalid/ranking?q=ordinary","default",none,[],original.models);
  assert.equal(new URL(url).searchParams.get("snapshot"),"default");assert.ok(!url.includes("fixture"));
});
