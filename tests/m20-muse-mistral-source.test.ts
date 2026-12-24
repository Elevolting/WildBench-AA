import {test} from "node:test";
import assert from "node:assert/strict";
import {MODEL_CATEGORIES,RECORD_CATEGORIES} from "../src/shared/catalog/model-preset-catalog";
import {PUBLIC_COMBINATION_CARDS,combinationObservationsForCard} from "../src/shared/catalog/public-combination-observations";
import {selectedParticipantMember} from "../src/app/builder/_catalog/participant-member";
import {benchmarksForModel} from "../src/shared/catalog/model-benchmark-library";
import {LEADERBOARD_PRESETS} from "../src/shared/catalog/leaderboard-presets";
test("Muse Full keeps subscription-only observed configuration and missing cost, Vibe/Flash use separate source scope",()=>{
  const language=MODEL_CATEGORIES.find(s=>s.id==="language")!;
  const tools=MODEL_CATEGORIES.find(s=>s.id==="harness")!;
  const muse=tools.models.find(m=>m.id==="Meta:Muse Code")!;
  const vibe=tools.models.find(m=>m.id==="Mistral Vibe:Mistral Vibe")!;
  for(const [card,date] of [[muse,"2026-08-05"],[vibe,"2025-12-09"]] as const){
    assert.ok(card);assert.equal(card.timelineDate?.value,date);assert.equal(selectedParticipantMember(card,{category:"harness",effort:null}).version,null);
  }
  const full=language.models.find(m=>m.id==="effort-family:meta/muse wonder full")!;
  assert.equal(full.family?.base,undefined);
  assert.equal(full.family?.variants.length,1);
  assert.equal(full.timelineDate?.value,"2026-10-12");
  const max=full.family!.variants[0];
  assert.equal(max.id,"Meta:Muse Wonder Full (max)");
  assert.equal(selectedParticipantMember(max,{category:"language",effort:"max"}).endpoint,null);
  const related=combinationObservationsForCard(max);
  assert.equal(related.length,1);assert.match(related[0].cost,/未列/);
  const old=LEADERBOARD_PRESETS.find(p=>p.id==="aa-coding-agents")!.dataset.models;
  const historical=old.find(r=>r.name==="Muse Code - Muse Wonder Full (Max)")!;
  assert.deepEqual([historical.score,historical.cost],[54.5,null]);
  const flash=language.models.find(m=>m.id==="Mistral:Mistral 5 Flash")!;
  assert.equal(flash.timelineDate?.value,"2026-12-17");
  assert.equal(selectedParticipantMember(flash,{category:"language",effort:null}).endpoint,null);
  assert.equal(combinationObservationsForCard(flash).length,0);
  assert.equal(benchmarksForModel(flash).length,0);
  assert.ok(PUBLIC_COMBINATION_CARDS.find(c=>c.id.endsWith("mistral-vibe-flash-max"))?.details?.facts?.some(f=>f.value==="0.67 USD/任务"));
  assert.equal(RECORD_CATEGORIES.find(s=>s.id==="release-history")!.models.filter(m=>m.name==="Muse Wonder Full").length,1);
});

test("Mistral 5 Nano and Flash keep vendor API labels distinct from scoped self-host examples",()=>{
  const language=MODEL_CATEGORIES.find(s=>s.id==="language")!;
  for(const variant of ["Nano","Flash"]){
    const model=language.models.find(m=>m.id==="Mistral:Mistral 5 "+variant)!;
    assert.ok(model);
    assert.equal(model.family,undefined);
    assert.match(model.details?.facts?.find(f=>f.label==="厂商模型 ID")?.value??"",new RegExp("mistral-5-"+variant.toLowerCase()+".*mistral-5-0-"+variant.toLowerCase()));
    assert.match(model.details?.facts?.find(f=>f.label.includes("vLLM"))?.value??"",/low \/ high \/ max.*(托管|Mistral-hosted)/);
    const selected=selectedParticipantMember(model,{category:"language",effort:null});
    assert.equal(selected.endpoint,null);assert.equal(selected.effort,null);assert.equal(selected.version,null);
    assert.equal(benchmarksForModel(model).length,0);
  }
});
