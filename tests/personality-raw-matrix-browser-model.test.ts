import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyPersonalitySelection, inspectPersonalityCopy, preparePersonalityCopyConfirmation, preparePersonalityEditorInputs,
  readPersonalityRawEditorModel, samePersonalitySource } from "../src/app/builder/personality-raw-matrix-browser-model";
import { projectPublicPersonalityRawSpec, readPersonalityRawMatrixWork } from "../src/shared/charts/personality-raw-matrix-work";
import type { Item } from "../src/shared/work-items";

const library = "joined-personality-browser";
function item(kind: "fingerprint" | "trait-elo" | "personality-ranking" | "personality-tree", hidden = false): Item {
  const measures = Array.from({ length: kind === "personality-tree" ? 30 : 4 }, (_, i) => ({
    label: "原特质 " + i, scale: "linear", reversed: false, better: "higher", format: "number",
    ...(kind === "trait-elo" ? { unit: "Elo" } : {}), ...(i === 0 ? { role: "score" } : {}) }));
  const rows = [0, 1, 2].map(i => ({ name: "同名", provider: "合成", group: "完整样本", values: measures.map((_, j) => j === 1 ? null : i === 1 ? j : i),
    ...(hidden && i === 2 ? { hidden: true } : {}) }));
  const id = "personality-synthetic-item";
  return { id, version: 4, body: { id, kind: "chart", document: JSON.stringify({
    kind, title: "原题", description: "原作者正文\n第二行", source: "原来源", referenceUrl: "#", rows, measures,
    ...(kind === "personality-ranking" ? { weights: [0,-2,1,2] } : {}),
  }) } };
}

test("browser rosters require full pool and explicit positional roles; compare exact marker, not object reference", async () => {
  const source = item("trait-elo"), roster = inspectPersonalityCopy(library, source);
  assert.deepEqual(roster.pool.map(row => [row.name, row.sourceOrdinal]), [["同名",1],["同名",2],["同名",3]]);
  assert.equal(samePersonalitySource(roster.original, library, structuredClone(source)), true);
  assert.equal(samePersonalitySource(roster.original, library, { ...source, version: 5 }), false);
  assert.equal(samePersonalitySource(roster.original, library, { ...source, body: {...source.body, document: source.body.document + " "} }), false);
  await assert.rejects(preparePersonalityCopyConfirmation(roster, emptyPersonalitySelection), /完整原输入池/);
  await assert.rejects(preparePersonalityCopyConfirmation(roster, { includeFullPool: true, first: 1, second: 1 }), /不同/);
  assert.throws(() => inspectPersonalityCopy(library,item("fingerprint",true)), /隐藏/);
  const confirmed = await preparePersonalityCopyConfirmation(roster, { includeFullPool: true, first: 1, second: 0 });
  assert.deepEqual(readPersonalityRawEditorModel(confirmed.privateWire).pool.map(row => row.viewRole), ["second","first",null]);
  const finger = inspectPersonalityCopy(library,item("fingerprint"));
  await assert.rejects(preparePersonalityCopyConfirmation(finger, { includeFullPool: true, first: null, second: null }), /一个/);
  await assert.rejects(preparePersonalityCopyConfirmation(finger, { includeFullPool: true, first: -0, second: null }), /一个/);
  const fc = await preparePersonalityCopyConfirmation(finger, { includeFullPool: true, first: 2, second: null });
  assert.deepEqual(readPersonalityRawEditorModel(fc.privateWire).pool.map(row => row.viewRole), [null,null,"fingerprint"]);
  const tree = await preparePersonalityCopyConfirmation(inspectPersonalityCopy(library,item("personality-tree")),
    { ...emptyPersonalitySelection, includeFullPool: true });
  assert.equal(readPersonalityRawEditorModel(tree.privateWire).traits.length,30);
});

test("atomic stable-ID raw edits distinguish no-op, invalid and 0/null; preserve ranking weights and original author/text", async () => {
  const roster = inspectPersonalityCopy(library,item("personality-ranking"));
  roster.rawRankingWeights![1] = 1; // mutable preview is never authority
  const confirmed = await preparePersonalityCopyConfirmation(roster,{...emptyPersonalitySelection,includeFullPool:true});
  const wire = confirmed.privateWire, model = readPersonalityRawEditorModel(wire);
  assert.deepEqual(model.rawRankingWeights,[0,-2,1,2]);
  const rowId = model.pool[1].id, columnId = model.traits[0].id;
  const zero = { rowId, columnId, input: { kind: "number" as const, text: "0" } };
  assert.deepEqual(preparePersonalityEditorInputs(wire,[]),{kind:"unchanged"});
  assert.deepEqual(preparePersonalityEditorInputs(wire,[zero]),{kind:"unchanged"});
  assert.equal(preparePersonalityEditorInputs(wire,[zero,zero]).kind,"invalid");
  for(const text of ["", "90%", "-0", "Infinity", "2 Elo", "1e16"]) {
    assert.equal(preparePersonalityEditorInputs(wire,[{...zero,input:{kind:"number",text}}]).kind,"invalid",text);
  }
  const edit = preparePersonalityEditorInputs(wire,[{...zero,input:{kind:"missing"}},
    { ...zero,columnId:model.traits[1].id }]);
  assert.equal(edit.kind,"ready");
  if (edit.kind !== "ready") throw new Error("未生成完整编辑");
  const cold = readPersonalityRawEditorModel(edit.wire);
  assert.deepEqual(cold.pool.map(row=>row.raw.slice(0,2)),[[0,null],[null,0],[2,null]]);
  assert.deepEqual(cold.pool.map(row=>row.id),model.pool.map(row=>row.id));
  assert.deepEqual(cold.rawRankingWeights,[0,-2,1,2]);
  assert.equal(cold.description,"原作者正文\n第二行");
  assert.equal(cold.locallyEdited,true);
  const plain = JSON.stringify(projectPublicPersonalityRawSpec(readPersonalityRawMatrixWork(edit.wire)));
  assert.ok(!plain.includes(rowId) && !plain.includes(library) && !plain.includes("locallyEdited"));
});
