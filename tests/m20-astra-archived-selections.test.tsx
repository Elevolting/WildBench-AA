import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { MODEL_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { astraReferenceForCard } from "../src/shared/catalog/astra-standard-observations";
import { archivedAstraSelections } from "../src/shared/catalog/astra-archived-selections";
import { AstraArchivedPanel } from "../src/app/builder/_catalog/astra-archived-panel";
import { astraComparison, historicalExample, currentExample, ASTRA_COMPARISON_SNAPSHOT } from "../src/shared/catalog/ranking-snapshot-data";
import { builtinSnapshot } from "../src/app/builder/_leaderboards/ranking-snapshot";

const lang=MODEL_CATEGORIES.find(s=>s.id==="language")!;
const cards=[lang.models.find(m=>m.id==="OpenAI:gpt-6.2-astra")!,lang.models.find(m=>m.id==="effort-family:openai/gpt 6.3 astra")!];
test("eleven dated comparison rows retain their actual row IDs; legacy references never gain synthetic row IDs or task times",()=>{
  const before=[astraComparison,historicalExample,currentExample].map(d=>JSON.stringify(d));
  const keys=new Set<string>(),resolved=new Set<string>();
  for(const card of cards)for(const v of card.family!.variants){
    const ref=astraReferenceForCard("language",card,v.id)!, [recent,old]=archivedAstraSelections(ref);
    assert.equal(recent.snapshot,ASTRA_COMPARISON_SNAPSHOT);assert.equal(old.snapshot,"default");
    assert.equal(recent.metricVersion,null);assert.equal(old.metricVersion,null);assert.equal(recent.observations.length,1);
    const item=recent.observations[0],src=astraComparison.models.find(r=>r.rowId===item.sourceRowId)!;
    assert.equal(src.name,v.name);assert.equal(item.cardId,v.id);
    assert.deepEqual([item.index,item.usdPerTask,item.minutesPerTask,item.source,item.sourceUrl],
      [src.score,src.cost,src.taskMinutes,src.originalMeasurement!.source,src.originalMeasurement!.sourceUrl]);
    assert.notEqual(item.referenceKey,ref.observations[0].referenceKey);
    keys.add(item.referenceKey);resolved.add(item.sourceRowId!);
    if(ref.generation==="6.3"){assert.deepEqual(old.observations,[]);continue;}
    const oldRow=historicalExample.models.find(r=>r.name===v.name && r.provider==="OpenAI")!;
    assert.equal(old.observations.length,1);const original=old.observations[0];
    assert.deepEqual([original.cardId,original.sourceRowId,original.index,original.usdPerTask,original.minutesPerTask,original.sourceUrl],
      [v.id,null,oldRow.score,oldRow.cost,null,historicalExample.sourceUrl]); keys.add(original.referenceKey);
  }
  assert.equal(keys.size,16);assert.equal(resolved.size,11);
  assert.strictEqual(builtinSnapshot("default"),historicalExample);assert.strictEqual(builtinSnapshot(ASTRA_COMPARISON_SNAPSHOT),astraComparison);
  assert.deepEqual([astraComparison,historicalExample,currentExample].map(d=>JSON.stringify(d)),before);
});
test("card history displays two source scopes; aggregate current omissions stay separate from original measurements",()=>{
  const persistent=astraReferenceForCard("language",cards[1],"aa-20261216-gpt-6-3-astra-persistent")!;
  const currentValue=persistent.observations[0];assert.deepEqual([currentValue.index,currentValue.usdPerTask,currentValue.minutesPerTask],[null,null,null]);
  const history=renderToStaticMarkup(<AstraArchivedPanel source={persistent}/>);
  assert.ok(history.includes("2026-12-16") && history.includes("63 分") && history.includes("18.53 美元/任务") && history.includes("23.3 分钟/任务"));
  assert.ok(history.includes("2026-11-29") && history.includes("这份历史精选没有对应的配置行"));assert.doesNotMatch(history,/v5\.1|2026-12-23/);
  const previous=astraReferenceForCard("language",cards[0],"OpenAI:GPT-6.2 Astra (max)")!;
  const h=renderToStaticMarkup(<AstraArchivedPanel source={previous}/>);
  assert.ok(h.includes("13.8 分钟/任务") && h.includes("每任务耗时：原榜行未登记"));assert.doesNotMatch(h,/16\.4 分钟|17 分钟/);
});
