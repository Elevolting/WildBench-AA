import assert from "node:assert/strict";
import { test } from "node:test";
import type { RankingDataset } from "../src/shared/ranking";
import { applyRankingRectangle, previewRankingFill, previewRankingRectangle, validateRankingRectangleCell } from "../src/app/builder/studio/_ranking/studio-ranking-rectangle";
const data: RankingDataset = { title: "合成", metric: "得分", source: "纯合成", sourceUrl: "https://example.invalid/",
  models: [
    { rowId: "a", name: "同名", provider: "甲", score: 75, cost: 0, publicApi: null },
    { rowId: "b", name: "同名", provider: "乙", score: 80, cost: 1, publicApi: null, hidden: true },
  ],
};

test("numeric rectangle isolates same-name rows and retains valid zero, explicit missing, and row visibility", () => {
  const origin = { rowId: "a", field: "score" as const };
  const raw = previewRankingRectangle(data, origin, "0\t\n错误\t0");
  assert.deepEqual(raw.cells.map(c => [c.rowId, c.hidden, c.field, c.value]), [
    ["a", false, "score", 0], ["a", false, "cost", null], ["b", true, "score", undefined], ["b", true, "cost", 0],
  ]);
  assert.throws(() => applyRankingRectangle(data, raw), /修正/);
  const fixed = { ...raw, cells: raw.cells.map(cell => cell.issue ? validateRankingRectangleCell(raw.context, cell, "98.125") : cell) };
  const rows = applyRankingRectangle(data, fixed);
  assert.deepEqual(rows.map(row => [row.rowId, row.score, row.cost, Boolean(row.hidden)]), [["a", 0, null, false], ["b", 98.125, 0, true]]);
  assert.deepEqual(data.models.map(row => [row.score, row.cost]), [[75, 0], [80, 1]]);
  assert.throws(() => applyRankingRectangle({ ...data, models: data.models.slice().reverse() }, fixed), /顺序/);
  assert.throws(() => applyRankingRectangle({ ...data, models: [{ ...data.models[0], cost: .5 }, data.models[1]] }, fixed), /目标数值/);
});
test("ragged and out-of-bounds rectangles cannot silently clear cells or append rows", () => {
  const origin = { rowId: "a", field: "score" as const };
  const ragged = previewRankingRectangle(data, origin, "1\t2\n3");
  assert.equal(ragged.shapeIssues.length, 1);
  assert.throws(() => applyRankingRectangle(data, ragged), /修正/);
  assert.throws(() => previewRankingRectangle(data, { ...origin, field: "cost" }, "1\t2"), /超出/);
  assert.throws(() => previewRankingRectangle(data, origin, "1\n2\n3"), /超出/);
});

test("single ranking decimal progression and cost null do not mutate adjacent metrics", () => {
  const copy: RankingDataset = { ...data, models: [
    {rowId:"seed-a",name:"合成甲",provider:"甲",score:0.1,cost:0,publicApi:null},
    {rowId:"seed-b",name:"合成乙",provider:"乙",score:0.2,cost:null,publicApi:null},
    {rowId:"target",name:"合成丙",provider:"丙",score:0,cost:5,publicApi:null},
    {rowId:"target-b",name:"合成丁",provider:"丁",score:8,cost:1,publicApi:null},
  ] };
  const numbers=previewRankingFill(copy,{rowId:"seed-b",field:"score"},"target-b","increment");
  assert.deepEqual(numbers.cells.map(c=>c.value),[.3,.4]);
  const scores=applyRankingRectangle(copy,numbers);
  assert.deepEqual(scores.map(r=>r.score),[.1,.2,.3,.4]);
  assert.deepEqual(scores.map(r=>r.cost),[0,null,5,1]);
  const costs=previewRankingFill(copy,{rowId:"seed-b",field:"cost"},"target-b","copy");
  assert.deepEqual(applyRankingRectangle(copy,costs).map(r=>r.cost),[0,null,null,null]);
  assert.throws(()=>previewRankingFill(copy,{rowId:"seed-b",field:"cost"},"target","increment"),/缺测/);
});
