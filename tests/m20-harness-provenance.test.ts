import assert from "node:assert/strict";
import { test } from "node:test";
import { MODEL_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { selectedParticipantMember } from "../src/app/builder/_catalog/participant-member";
import { catalogSearchIndex, searchCatalog } from "../src/shared/catalog/model-library-filter";
import { readBenchmarkParticipant } from "../src/shared/benchmark-participant";
import { LEADERBOARD_PRESETS } from "../src/shared/catalog/leaderboard-presets";

test("Devin Fusion keeps its original harness ID and public evidence does not fill a run", () => {
  const harness = MODEL_CATEGORIES.find(s => s.id === "harness")!;
  const id = "Cognition:Devin Fusion CLI";
  const card = harness.models.find(m => m.id === id)!;
  assert.equal(card.details?.sourceKind, "first-party");
  assert.equal(card.timelineDate?.value, "2026-09-11");
  for (const terms of [["devin","fusion"],["fusion","in","devin","cli"]]) {
    const sections = [harness];
    const index = catalogSearchIndex(sections, {}, {});
    const hits = searchCatalog(sections, "first-party", index, terms).flatMap(s=>s.models);
    assert.equal(hits.filter(m=>m.id===id).length,1);
  }
  const member=selectedParticipantMember(card,{category:"harness",effort:null});
  assert.deepEqual(member,{kind:"harness",catalogId:id,name:card.name,provider:"Cognition",role:"",version:null,endpoint:null,effort:null,serviceTier:null,configuration:null});
  assert.ok(card.details?.relatedSources?.some(s=>s.url==="https://artificialanalysis.ai/agents/coding-agents/devin-fusion-cli"));
  assert.match(card.details?.facts?.find(f=>f.label.includes("聚合参考"))?.value??"",/v2\.1.*8\.75.*54\.9/);
  const old = LEADERBOARD_PRESETS.flatMap(p=>p.dataset.models).find(r=>r.name==="Devin Fusion CLI - Claude Opus 5.5 Max + GPT-6 Luna High")!;
  assert.equal(old.score,58.4);assert.equal(old.cost,8.75);
});

test("every existing Harness card keeps product type separate from unknown executable version; old authored fields stay frozen",()=>{
  const harness=MODEL_CATEGORIES.find(s=>s.id==="harness")!;
  assert.equal(harness.models.length,50);
  for(const card of harness.models){
    assert.equal(card.details?.version,undefined,card.id);
    assert.equal(selectedParticipantMember(card,{category:"harness",effort:null}).version,null,card.id);
  }
  const card=harness.models.find(m=>m.id==="Gemini CLI:Gemini CLI")!;
  assert.equal(card.details?.facts?.find(f=>f.label==="工具类型／项目说明")?.value,"编程代理 · CLI");
  const selected=selectedParticipantMember(card,{category:"harness",effort:null});
  const authored={...selected,version:"编程代理 · CLI",role:"执行"};
  const participant=readBenchmarkParticipant({schema:1,id:"old-harness",displayName:"旧作",mode:"solo",members:[authored]});
  const frozen=readBenchmarkParticipant(JSON.parse(JSON.stringify(participant)));
  assert.deepEqual(frozen.members[0],authored);
  assert.equal(authored.catalogId,selected.catalogId);
  assert.equal(authored.version,"编程代理 · CLI");
});
