import { test } from "node:test";
import assert from "node:assert/strict";
import { MODEL_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { participantSourceNotice, selectedParticipantMember } from "../src/app/builder/_catalog/participant-member";
import { splitModelLabel } from "../src/shared/catalog/model-label";
import { readBenchmarkParticipant, benchmarkParticipantKey } from "../src/shared/benchmark-participant";
import { appendRankingParticipant } from "../src/shared/participant-add";
import { readDataset } from "../src/shared/ranking";
import { projectCombinationRanking, combinationRankingBody } from "../src/shared/participant-ranking-publication";

const language=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
const card=(id:string)=>language.find(m=>m.id===id)!;
const variants=(id:string)=>{const p=card(id);return [...(p.family?.base?[p.family.base]:p.family?[]:[p]),...(p.family?.variants??[])];};

test("active author guidance keeps a routed Argon historically distinct and ordinary Wonder separate from Full",()=>{
  const pick=(c:typeof language[number])=>selectedParticipantMember(c,{category:"language",effort:splitModelLabel(c.name).effort||null});
  for(const c of variants("Google:gemini-4-argon")){
    const m=pick(c);assert.equal(m.endpoint,null);assert.equal(m.version,null);
    const old={...m,role:"生成",version:"OLD-PRIVATE-VERSION",endpoint:"gemini-4-argon",configuration:"OLD-PRIVATE-CFG"};
    const before=JSON.stringify(old),note=participantSourceNotice(old);
    assert.match(note,/12\/15.*既有项目路由到 Carbon.*新项目不可调用/);assert.match(note,/保留旧稿历史身份.*不会自动改为 Carbon/);
    assert.doesNotMatch(note,/OLD-PRIVATE/);assert.equal(JSON.stringify(old),before);
    assert.equal(participantSourceNotice({...old,catalogId:"custom:synthetic-argon"}),"");
    assert.equal(participantSourceNotice({...old,name:"另一个模型"}),"");
  }
  for(const c of variants("Google:gemini-4-carbon"))assert.equal(participantSourceNotice(pick(c)),"");
  for(const c of variants("api-model:meta/muse-wonder"))assert.match(participantSourceNotice(pick(c)),/muse-wonder-1\.0.*普通 max 不代表 Muse Wonder Full/);
  const full=pick(variants("effort-family:meta/muse wonder full")[0]);
  assert.equal(full.endpoint,null);assert.equal(full.version,null);assert.match(participantSourceNotice(full),/订阅渠道.*端点未核.*不能用普通/);
  assert.equal(participantSourceNotice({...full,provider:"独立作者"}),"");
  assert.equal(participantSourceNotice({...full,kind:"harness"}),"");

  // No source advisory or inferred current endpoint becomes part of a new persisted
  // author score, nor is it injected into existing historical public projection.
  const p=readBenchmarkParticipant({schema:1,id:"synthetic-new-entry",displayName:"同名",mode:"sequence",members:[
    {...pick(variants("Google:gemini-4-argon").at(-1)!),role:"生成",endpoint:"PRIVATE-AUTHORED-ENDPOINT"},
    {...full,role:"复核"}]});
  const before=benchmarkParticipantKey(p);
  p.members.forEach(m=>participantSourceNotice(m));
  assert.equal(benchmarkParticipantKey(p),before);
  const d=readDataset(JSON.stringify({title:"合成榜",metric:"合成分",source:"合成资料",sourceUrl:"#",models:[]}));
  const n=appendRankingParticipant(d,{rowId:"synthetic-row",participant:p,score:0,enrolled:[]});
  assert.deepEqual(n.models[0].participant,p);assert.equal(n.models[0].originalMeasurement?.sourceUrl,"#");
  assert.doesNotMatch(combinationRankingBody(projectCombinationRanking({dataset:JSON.parse(JSON.stringify(n))},true)),/PRIVATE-AUTHORED-ENDPOINT|来源提示|2026-12-23|既有项目路由/);
});
