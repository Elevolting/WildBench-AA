import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { MODEL_CATEGORIES, RECORD_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { AA_ASTRA_OBSERVATION, astraReferenceForCard } from "../src/shared/catalog/astra-standard-observations";
import { AstraObservationPanel } from "../src/app/builder/_catalog/astra-observation-panel";
import { astraComparison, historicalExample, currentExample } from "../src/shared/catalog/ranking-snapshot-data";

const language = MODEL_CATEGORIES.find(s => s.id === "language")!;
const previous = language.models.find(m => m.id === "OpenAI:gpt-6.2-astra")!;
const current = language.models.find(m => m.id === "effort-family:openai/gpt 6.3 astra")!;
test("one dated standard-service provider table, not eleven new runs or a replacement leaderboard", () => {
  const a=astraReferenceForCard("language",current,"")!, b=astraReferenceForCard("language",previous,"")!;
  assert.deepEqual([AA_ASTRA_OBSERVATION.checkedOn,AA_ASTRA_OBSERVATION.version,a.modelId,b.modelId],
    ["2026-12-23","v5.1","gpt-6.3-astra","gpt-6.2-astra"]);
  assert.deepEqual(AA_ASTRA_OBSERVATION.measures.map(m => [m.key,m.unit,m.better]),
    [["index","分","higher"],["usdPerTask","美元/任务","lower"],["minutesPerTask","分钟/任务","lower"]]);
  assert.deepEqual(a.observations.map(r=>[r.configuration,r.index,r.usdPerTask,r.minutesPerTask]), [
    ["max",61,8.06,16.6],["xhigh",59,3.37,7.7],["high",58,2.39,5.2],["medium",54,1.20,3.0],["low",39,.41,1.2],["persistent",null,null,null]]);
  assert.deepEqual(b.observations.map(r=>r.configuration),["max","xhigh","high","medium","low"]);
  assert.ok(b.observations.every(r=>r.index===null && r.usdPerTask===null && r.minutesPerTask===null));
  assert.deepEqual([a.apiReleasedOn,b.apiReleasedOn],["2026-12-11","2026-11-17"]);
  const entries=[...a.observations,...b.observations];
  assert.equal(new Set(entries.map(r=>r.referenceKey)).size,11);
  assert.ok(entries.every(r=>r.referenceKey!==r.cardId && r.referenceKey.includes("v5.1:2026-12-23:")));
  assert.equal(a.observations.filter(r=>r.kind==="run-mode").length,1);
  assert.equal(b.observations.filter(r=>r.kind==="run-mode").length,0);
  assert.deepEqual([historicalExample.models.length,currentExample.models.length,astraComparison.models.length],[31,31,11]);
  const old=astraComparison.models.find(m=>m.name==="GPT-6.3 Astra (max)")!;
  assert.deepEqual([old.score,old.cost,old.taskMinutes],[64,6.13,12.2]);
});
test("a concrete card selects one published configuration; unknown/custom/nonstandard IDs cannot borrow it", ()=>{
  for(const family of [previous,current])for(const v of family.family!.variants){
    const selected=astraReferenceForCard("language",family,v.id)!;
    assert.deepEqual(selected.observations.map(r=>r.cardId),[v.id]);
    assert.equal(astraReferenceForCard("custom",family,v.id),undefined);
    assert.equal(astraReferenceForCard("language",{...family,id:"custom:synthetic"},v.id),undefined);
    assert.equal(astraReferenceForCard("language",{...family,provider:"other"},v.id),undefined);
  }
  assert.equal(astraReferenceForCard("language",previous,current.family!.variants[0].id),undefined);
  assert.equal(astraReferenceForCard("language",{...current,name:"GPT-6.3 Astra Fast"},""),undefined);
  const v=current.family!.variants[0], changed={...current,family:{...current.family!,variants:[{...v,name:"GPT-6.3 Astra (max)"}]}};
  assert.equal(astraReferenceForCard("language",changed,v.id),undefined);
});
test("card presents source/version/units/dates, no inherited historical score, latency or zero for an unreported entry",()=>{
  const render=(tier:string)=>renderToStaticMarkup(<AstraObservationPanel source={astraReferenceForCard("language",current,"aa-20261216-gpt-6-3-astra-"+tier)!}/>);
  const max=render("max"), persistent=render("persistent");
  for(const label of ["v5.1","2026-12-23 UTC","61 分","8.06 美元/任务","16.6 分钟/任务","API 发布于 2026-12-11","gpt-6.3-astra"])assert.ok(max.includes(label),label);
  assert.ok(max.includes('href="https://artificialanalysis.ai/providers/openai"') && max.includes("intelligence-index-v5-1"));
  assert.ok(max.includes('href="/builder/charts#release-astra-standard-editions-20261223"'));
  assert.ok(max.includes('target="_blank"'));
  assert.ok(persistent.includes("persistent · 运行模式"));assert.equal((persistent.match(/本次未列/g)||[]).length,3);
  assert.doesNotMatch(persistent,/195\.22|63 分|0\.00 美元|0\.0 分钟/);
});

test("official Astra 6.3 release evidence dates the existing nonselectable family without adding a seventh service",()=>{
  assert.equal(current.id,"effort-family:openai/gpt 6.3 astra");
  assert.equal(current.family?.base,undefined);
  assert.equal(current.timelineDate?.value,"2026-12-11");
  assert.equal(current.details?.sourceKind,"first-party");
  assert.equal(current.details?.version,undefined);
  const event=RECORD_CATEGORIES.find(s=>s.id==="release-history")!.models.find(m=>m.id==="release:OpenAI:GPT-6.3 Astra")!;
  assert.equal(event.timelineDate?.value,"2026-12-11");
  assert.equal(event.details?.version,"gpt-6.3-astra");
  assert.deepEqual(current.references?.releases?.map(r=>r.id),[event.id]);
  assert.equal(current.family?.variants.length,6);
  assert.equal(current.family?.variants.filter(v=>v.id.startsWith("aa-20261216-gpt-6-3-astra-")).length,6);
  assert.equal(previous.id,"OpenAI:gpt-6.2-astra");
  assert.equal(previous.family?.variants.length,5);
});
