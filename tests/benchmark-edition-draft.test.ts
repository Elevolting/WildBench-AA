import assert from "node:assert/strict";
import { test } from "node:test";
import { newBenchmarkEditionDraft, addBenchmarkEditionPair } from "../src/shared/charts/benchmark-edition-draft";
import { readChartSpec } from "../src/shared/charts/chart-spec";

test("empty benchmark edition does not invent definitions or measurements",()=>{
  const p=newBenchmarkEditionDraft();
  assert.equal(p.rows.length,0);
  assert.deepEqual(p.editions.map(e=>e.referenceUrl),["",""]);
  assert.throws(()=>readChartSpec(JSON.stringify(p)));
  const row={name:"纯合成项",provider:"自建",group:"作者",values:[0,null]};
  const expanded=addBenchmarkEditionPair({...p,rows:[row]});
  assert.deepEqual(expanded.rows[0].values,[0,null,null,null]);
  assert.deepEqual(row.values,[0,null]);
  assert.equal(expanded.measures.length,4);
});
