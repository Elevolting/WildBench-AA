import {test} from "node:test";
import assert from "node:assert/strict";
import {MODEL_CATEGORIES, RECORD_CATEGORIES} from "../src/shared/catalog/model-preset-catalog";
import {canRank, participantCatalogKind, catalogSearchIndex, searchCatalog} from "../src/shared/catalog/model-library-filter";
import {selectedParticipantMember} from "../src/app/builder/_catalog/participant-member";
import {combinationObservationsForCard, PUBLIC_COMBINATION_CARDS} from "../src/shared/catalog/public-combination-observations";
import {benchmarksForModel} from "../src/shared/catalog/model-benchmark-library";
import {LEADERBOARD_PRESETS} from "../src/shared/catalog/leaderboard-presets";

test("dated public combinations are searchable read-only records, not new runs or participant options",()=>{
  const records=RECORD_CATEGORIES.find(s=>s.id==="public-combination")!;
  assert.deepEqual(records.models,PUBLIC_COMBINATION_CARDS);
  assert.equal(records.models.length,8);
  assert.equal(canRank(records.id),false);assert.equal(participantCatalogKind(records.id),undefined);
  const ix=catalogSearchIndex([records],{},{});
  for(const card of records.models){
    assert.throws(()=>selectedParticipantMember(card,{category:records.id,effort:null}));
    assert.equal(card.details?.version,undefined);
    assert.match(card.details?.facts?.find(f=>f.label==="评测版本")?.value??"",/v2\.1/);
    assert.equal(benchmarksForModel(card).length,0);
  }
  assert.deepEqual(searchCatalog([records],"all",ix,["codex","gpt-6.3"]).flatMap(s=>s.models.map(m=>m.id)),[records.models[0].id]);
  assert.match(records.models[1].details?.facts?.find(f=>f.label==="平均耗时（越低越好）")?.value??"",/1\.1 小时.*舍入/);
  const old=LEADERBOARD_PRESETS.find(p=>p.id==="aa-coding-agents")!.dataset.models;
  assert.equal(old.find(r=>r.name.includes("Devin Fusion CLI"))?.score,58.4);
});
test("reverse evidence maps to exact component IDs only; project/member defaults do not fabricate versions",()=>{
  const cards=MODEL_CATEGORIES.flatMap(s=>s.models.flatMap(m=>[m,...m.family?.variants??[]]));
  const get=(id:string)=>cards.find(m=>m.id===id)!;
  for(const id of ["OpenAI:Codex","Anthropic:Claude Code","Cognition:Devin Fusion CLI"]){
    const card=get(id);assert.ok(card);
    const refs=combinationObservationsForCard(card);assert.equal(refs.length,id==="Anthropic:Claude Code"?2:1);
    assert.equal(selectedParticipantMember(card,{category:"harness",effort:null}).version,null);
  }
  const max=get("aa-20261216-gpt-6-3-astra-max"), low=get("aa-20261216-gpt-6-3-astra-low");
  assert.equal(combinationObservationsForCard(max).length,1);
  assert.equal(combinationObservationsForCard(low).length,0);
  assert.equal(combinationObservationsForCard(get("Anthropic:Claude Opus 5.5 (max)")).length,1);
  assert.equal(combinationObservationsForCard(get("OpenAI:GPT-6 Luna (max)")).length,0);
  assert.equal(combinationObservationsForCard(get("Anthropic:Claude Opus 5.6")).length,0);
  assert.equal(combinationObservationsForCard({id:"custom:lookalike"}).length,0);
  assert.equal(benchmarksForModel(max).some(r=>r.title.includes("Codex + GPT-6.3")),false);
});


test("new vendor release facts and dynamic routing retain distinct exact links",()=>{
  const cards=MODEL_CATEGORIES.flatMap(s=>s.models.flatMap(m=>[m,...m.family?.variants??[]]));
  const get=(id:string)=>cards.find(m=>m.id===id)!;
  for(const name of ["Claude Opus 5.6","Claude Sonnet 5.6"]){
    const card=get("Anthropic:"+name);
    assert.ok(card);
    assert.equal(card.timelineDate?.value,"2026-12-21");
    assert.equal(card.references?.releases?.filter(r=>r.name===name).length,1);
    assert.equal(combinationObservationsForCard(card).length,0);
  }
  for(const id of ["Google:Antigravity CLI","GitHub Copilot CLI:GitHub Copilot CLI"]){
    assert.equal(selectedParticipantMember(get(id),{category:"harness",effort:null}).version,null);
    assert.equal(combinationObservationsForCard(get(id)).length,1);
  }
  assert.equal(combinationObservationsForCard(get("Google:Gemini 4 Neon (xhigh)")).length,1);
  assert.equal(combinationObservationsForCard(get("Google:Gemini 4 Neon (high)")).length,0);
  const routing=PUBLIC_COMBINATION_CARDS.find(c=>c.id.startsWith("aa-public-routing:"))!;
  assert.match(routing.details?.facts?.find(f=>f.label==="适用范围")?.value??"",/不是固定两模型组合/);
  assert.match(routing.details?.facts?.find(f=>f.label==="成员标签（按原评测）")?.value??"",/固定成员未核实/);
  const old=LEADERBOARD_PRESETS.find(p=>p.id==="aa-coding-agents")!.dataset.models;
  assert.equal(old.find(r=>r.name==="Antigravity CLI - Gemini 4 Neon (Xhigh)")?.score,58.6);
});
