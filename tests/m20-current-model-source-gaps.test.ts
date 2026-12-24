import {test} from "node:test";
import assert from "node:assert/strict";
import {MODEL_CATEGORIES,RECORD_CATEGORIES} from "../src/shared/catalog/model-preset-catalog";
import {selectedParticipantMember} from "../src/app/builder/_catalog/participant-member";
import {currentExample,historicalExample} from "../src/shared/catalog/ranking-snapshot-data";
import {benchmarksForModel} from "../src/shared/catalog/model-benchmark-library";
test("two original vendor model updates are distinct identities, with launch channel and no synthetic scores",()=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
  const helium=language.find(c=>c.id==="Google:Gemini Helium")!,kimi=language.find(c=>c.id==="Kimi:Kimi K3.2 Flash")!;
  const release=RECORD_CATEGORIES.find(c=>c.id==="release-history")!;
  for(const [card,date] of [[helium,"2026-12-18"],[kimi,"2026-12-21"]] as const){
    assert.ok(card);
    assert.equal(card.timelineDate?.value,date);
    assert.equal(card.details?.sourceKind,"first-party");
    assert.equal(card.references?.releases?.filter(r=>r.name===card.name).length,1);
    assert.equal(release.models.filter(r=>r.name===card.name).length,1);
    assert.equal(selectedParticipantMember(card,{category:"language",effort:null}).version,null);
    assert.equal(benchmarksForModel(card).length,0);
    assert.ok(![...currentExample.models,...historicalExample.models].some(r=>r.name===card.name));
  }
  assert.equal(helium.details?.facts?.find(f=>f.label==="官方 API 标识")?.value,"gemini-helium");
  assert.ok(language.some(c=>c.id==="historical-hf:kyutai/helium-1-preview-2b"));
  assert.ok(language.some(c=>c.id==="Kimi:Kimi K3.1 Pro"));
  assert.match(kimi.details?.facts?.find(f=>f.label==="通用 API 文档标识")?.value??"",/尚不可一般使用/);
});

test("the existing K3.1 Pro card keeps ID and history while official service selectors are distinct and not prefilled",()=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
  const found=language.filter(c=>c.id==="Kimi:Kimi K3.1 Pro");
  assert.equal(found.length,1);
  const card=found[0];
  assert.equal(card.details?.sourceKind,"first-party");assert.equal(card.timelineDate?.value,"2026-10-23");
  assert.match(card.details?.facts?.find(f=>f.label==="独立 Highspeed 服务标识")?.value??"",/kimi-k3\.1-pro-highspeed.*不等于 max/);
  const member=selectedParticipantMember(card,{category:"language",effort:null});
  assert.equal(member.version,null);assert.equal(member.effort,null);assert.equal(member.endpoint,null);
  assert.ok(benchmarksForModel(card).length>0);
});

test("same existing Qwen4 Max and Step 5 identities get actual release sources without merging preview or appending measurements",()=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
  for(const [id,date] of [["Alibaba:Qwen4 Max","2026-11-16"],["StepFun:Step 5","2026-12-01"]] as const){
    const found=language.filter(m=>m.id===id);assert.equal(found.length,1);
    const card=found[0];assert.equal(card.timelineDate?.value,date);assert.equal(card.details?.sourceKind,"first-party");
    assert.equal(card.references?.releases?.filter(r=>r.name===card.name).length,1);
    const member=selectedParticipantMember(card.family?.base??card,{category:"language",effort:null});
    assert.equal(member.catalogId,id);assert.equal(member.version,null);assert.equal(member.endpoint,null);assert.equal(member.effort,null);
    // New source metadata is not an evaluation result.
    assert.ok(benchmarksForModel(card).length>0);
  }
  const q=language.find(m=>m.id==="Alibaba:Qwen4 Max")!,step=language.find(m=>m.id==="StepFun:Step 5")!;
  assert.match(q.details?.facts?.find(f=>f.label==="厂商正式 API 标识")?.value??"",/preview.*历史独立/);
  assert.match(q.details?.facts?.find(f=>f.label==="厂商文档原生 effort")?.value??"",/low \/ high \/ xhigh/);
  assert.match(step.details?.facts?.find(f=>f.label==="正式 API 标识")?.value??"",/step-5-preview 是独立/);
});

test("Hydrogen retains existing API identity and xhigh child, DeepSeek 1214 is separate from 1017 and the rolling API alias",()=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
  const hydrogen=language.find(m=>m.id==="Google:gemini-4-hydrogen")!;
  assert.equal(hydrogen.timelineDate?.value,"2026-11-12");
  assert.equal(hydrogen.family?.base?.id,"Google:gemini-4-hydrogen");
  assert.deepEqual(hydrogen.family?.variants.map(v=>v.id),["Google:Gemini 4 Hydrogen (xhigh)"]);
  const helium=language.find(m=>m.id==="Google:Gemini Helium")!;
  assert.equal(helium.details?.facts?.find(f=>f.label==="官方 API 标识")?.value,"gemini-helium");
  const model=language.find(m=>m.id==="DeepSeek:DeepSeek V4.1 Flash 1214")!;
  assert.equal(model.timelineDate?.value,"2026-12-14");
  assert.equal(model.family?.base?.id,model.id);
  const max=model.family!.variants.find(v=>v.id==="DeepSeek:DeepSeek V4.1 Flash 1214 (max)")!;
  assert.ok(max);
  assert.equal(selectedParticipantMember(max,{category:"language",effort:"max"}).version,null);
  assert.equal(selectedParticipantMember(max,{category:"language",effort:"max"}).endpoint,null);
  assert.match(model.details?.facts?.find(f=>f.label==="当前 API 服务")?.value??"",/不是固定快照ID/);
  const old=language.find(m=>m.id==="DeepSeek:DeepSeek V4.1 Flash 1017")!;
  assert.equal(old.family?.variants.length,3);
  assert.ok(language.some(m=>m.id==="DeepSeek:DeepSeek V4.1 Flash"));
});

test("MiniMax M4 and GLM 5.4 map exact historical identities without adopting old model or inventing a run",()=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
  for(const [id,date] of [["MiniMax:MiniMax-M4","2026-12-03"],["Z AI:GLM-5.4","2026-11-23"]] as const) {
    const card=language.find(m=>m.id===id)!;
    assert.equal(card.timelineDate?.value,date);
    assert.equal(card.details?.sourceKind,"first-party");
    assert.equal(card.family?.base?.id,id);
    const max=card.family!.variants.find(v=>v.id===id+" (max)")!;
    assert.ok(max);
    const member=selectedParticipantMember(max,{category:"language",effort:"max"});
    assert.equal(member.catalogId,max.id);
    assert.equal(member.version,null);assert.equal(member.endpoint,null);
    assert.ok(currentExample.models.some(r=>r.name===max.name));
  }
  const m=language.find(m=>m.id==="MiniMax:MiniMax-M4")!;
  assert.match(m.details?.facts?.find(f=>f.label==="厂商 API 服务标识")?.value??"",/Highspeed 为独立服务/);
  const g=language.find(m=>m.id==="Z AI:GLM-5.4")!;
  assert.match(g.details?.facts?.find(f=>f.label==="标准 API 标识")?.value??"",/2026-12-02/);
  assert.ok(language.some(m=>m.id==="MiniMax:MiniMax M3.1 Flash"));
  assert.ok(language.some(m=>m.id==="Z AI:GLM 5.3"));
});

test("Muse Ember 1.1 and Amazon Ergo identity preserve older records and do not invent measurements or adjustable Ergo effort",()=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
  const muse=language.find(m=>m.id==="Meta:Muse Ember 1.1")!,ergo=language.find(m=>m.id==="Amazon:Amazon Ergo")!;
  assert.equal(muse.timelineDate?.value,"2026-12-07");
  assert.equal(muse.family?.base?.id,muse.id);
  const max=muse.family!.variants.find(v=>v.id==="Meta:Muse Ember 1.1 (max)")!;
  assert.ok(currentExample.models.some(r=>r.name===max.name));
  assert.equal(selectedParticipantMember(max,{category:"language",effort:"max"}).version,null);
  assert.equal(ergo.timelineDate?.value,"2026-12-01");
  assert.equal(ergo.family,undefined);
  assert.match(ergo.details?.facts?.find(f=>f.label==="推理强度")?.value??"",/不改变实际思考/);
  assert.equal(selectedParticipantMember(ergo,{category:"language",effort:null}).endpoint,null);
  assert.ok(currentExample.models.some(r=>r.name===ergo.name));
  assert.ok(language.some(m=>m.id==="api-model:meta/muse-ember"));
});

test("ordinary Muse Wonder and archived Argon retain exact entity and endpoint references, not Full or Carbon",()=>{
  const language=MODEL_CATEGORIES.find(c=>c.id==="language")!.models;
  const wonder=language.find(m=>m.id==="api-model:meta/muse-wonder")!;
  assert.equal(wonder.timelineDate?.value,"2026-10-12");
  assert.equal(wonder.details?.sourceKind,"first-party");
  assert.deepEqual(wonder.family?.variants.map(m=>m.id),["Meta:Muse Wonder (high)","Meta:Muse Wonder (max)"]);
  assert.ok(wonder.references?.endpoints?.some(m=>m.id==="openrouter:meta/muse-wonder"));
  const full=language.find(m=>m.id==="effort-family:meta/muse wonder full")!;
  assert.notEqual(full.id,wonder.id);assert.equal(full.family?.variants.length,1);
  const argon=language.find(m=>m.id==="Google:gemini-4-argon")!;
  assert.equal(argon.timelineDate?.value,"2026-09-30");
  assert.match(argon.details?.facts?.find(f=>f.label==="原厂 API 停用与路由")?.value??"",/2026-12-15.*Carbon.*非历史运行身份/);
  assert.ok(argon.family?.variants.some(m=>m.id==="Google:Gemini 4 Argon (High)"));
  assert.ok(argon.references?.endpoints?.some(m=>m.id==="openrouter:google/gemini-4-argon"));
  assert.equal(selectedParticipantMember(argon.family!.base!,{category:"language",effort:null}).version,null);
  assert.ok(language.some(m=>m.id==="Google:gemini-4-carbon"));
});
