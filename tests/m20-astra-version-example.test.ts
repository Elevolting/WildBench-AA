import {test} from "node:test";
import assert from "node:assert/strict";
import {chartExamples} from "../src/app/builder/chart-library/examples";
import {releasePresets} from "../src/app/builder/chart-library/release-presets";
import {astraVersionExample} from "../src/app/builder/chart-library/astra-version-example";
import {readChartSpec} from "../src/shared/charts/chart-spec";
import {astraComparison} from "../src/app/builder/ranking-snapshot-data";

test("new gallery reference is independent by scope, preserves every actual old value and all six current omissions",()=>{
  const old=JSON.stringify(astraComparison);
  const found=releasePresets.filter(x=>x.id===astraVersionExample.id);
  assert.equal(found.length,1);
  const spec=readChartSpec(JSON.stringify(found[0].spec));
  assert.equal(spec.kind,"benchmark-editions");
  if(spec.kind!=="benchmark-editions")throw new Error("expected edition chart");
  assert.equal(spec.rows.length,11);assert.equal(spec.measures.length,6);
  assert.ok(spec.editionMetrics.every(m=>m.definitions[0]!==m.definitions[1]));
  for(let i=0;i<6;i+=2)assert.notEqual(spec.measures[i].comparisonGroup,spec.measures[i+1].comparisonGroup);
  for(const row of spec.rows){
    const historical=astraComparison.models.find(m=>m.name===row.name)!;
    assert.deepEqual([row.values[0],row.values[2],row.values[4]],[historical.score,historical.cost,historical.taskMinutes]);
  }
  assert.equal(spec.rows.filter(r=>[r.values[1],r.values[3],r.values[5]].every(x=>x===null)).length,6);
  assert.deepEqual(spec.rows.find(r=>r.name==="GPT-6.3 Astra (max)")?.values,[64,61,6.13,8.06,12.2,16.6]);
  assert.deepEqual(spec.rows.find(r=>r.name==="GPT-6.3 Astra (persistent)")?.values,[63,null,18.53,null,23.3,null]);
  assert.equal(JSON.stringify(astraComparison),old);
});

test("new dated figure keeps an exact distinct navigation hash and menu label without breaking the legacy kind hash",()=>{
  assert.equal(astraVersionExample.id,"release-astra-standard-editions-20261223");
  const original=chartExamples.filter(x=>x.spec.kind==="benchmark-editions");
  assert.deepEqual(original.map(x=>x.id),["omnidocbench-editions"]);
  assert.equal(releasePresets.find(x=>x.id===astraVersionExample.id)?.shortLabel,"Astra 日期资料对照");
  assert.equal([...chartExamples,...releasePresets].filter(x=>x.id===astraVersionExample.id).length,1);
  assert.ok(!chartExamples.some(x=>x.id===astraVersionExample.id));
});
