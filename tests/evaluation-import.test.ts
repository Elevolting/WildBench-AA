import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareEvaluationImport, previewEvaluationImport } from "../src/shared/evaluation-import";

const mapping = { modelId: "id", score: "score", latencyMs: "ms", source: "origin" };
function preview(format: "csv" | "json", text: string) {
  return previewEvaluationImport(prepareEvaluationImport(format, text), mapping);
}

test("explicit mapping gives the same zero and missing cells without inferring row identity or order", () => {
  const csv = '\uFEFFid,score,ms,origin\r\nA,0,120,"one, a"\r\nB,82.75,0,two\r\nC,,250,three';
  const json = JSON.stringify([{ score: 0, origin: "one, a", id: "A", ms: 120 },
    { id: "B", score: 82.75, origin: "two", ms: 0 }, { origin: "three", ms: 250, score: null, id: "C" }]);
  const rows = preview("csv", csv);
  assert.deepEqual(rows, preview("json", json));
  assert.deepEqual(rows.map(r => [r.modelId, r.score, r.latencyMs]), [["A", 0, 120], ["B", 82.75, 0], ["C", null, 250]]);
});

test("absent bindings, absent cells and duplicate assignments identify the source row and column", () => {
  assert.throws(() => preview("csv", "id,score,ms\nA,1,2"), /第 1 行.*origin.*列/);
  assert.throws(() => preview("csv", "id,score,ms,origin\nA,1,2"), /第 2 行第 4 列.*缺列/);
  assert.throws(() => preview("json", '[{"id":"A","origin":"x","ms":1,"score":0},{"id":"B","origin":"x","ms":2}]'),
    /第 2 行第 4 列.*score.*缺列/);
  const table = prepareEvaluationImport("csv", "id,score,ms,origin\nA,1,2,x");
  assert.throws(() => previewEvaluationImport(table, { ...mapping, latencyMs: "score" }), /第 1 行第 2 列.*重复映射/);
});

test("conflicting headers and invalid or partial numbers never degrade to a missing score", () => {
  assert.throws(() => preview("csv", "id,score,score,origin\nA,1,2,x"), /第 1 行第 3 列.*重名/);
  assert.throws(() => preview("json", '[{"id":"A","score":2,"sco\\u0072e":1,"ms":3,"origin":"x"}]'), /第 1 行.*score.*重复/);
  for (const score of ["-", "82e", "1e-999", "1e309", "42%"]) {
    assert.throws(() => preview("csv", "id,score,ms,origin\nA," + score + ",2,x"), /第 2 行第 2 列.*无效/);
  }
});

test("nested earlier keys cannot disappear behind later JSON values", () => {
  assert.throws(() => preview("json", '[{"id":{"id":"A"},"id":"B","score":0,"ms":3,"origin":"x"}]'), /嵌套对象/);
  assert.throws(() => preview("json", '[{"id":"B","score":0,"ms":3,"origin":["x"]}]'), /嵌套数组/);
});

test("an explicit CSV cannot silently switch to a Markdown table or skip empty records", () => {
  const start = "id,score,ms,origin\nA,72,155,one\n";
  const mixed = "|id|score|ms|origin|\n|---|---|---|---|\n|B|100|100|two|";
  assert.throws(() => preview("csv", start + mixed + "\nC,0,92,last"), /第 3 行第 2 列.*缺列/);
  for (const row of [",,,", '"","","",""', '""']) {
    assert.throws(() => preview("csv", start + row + "\nC,0,92,last"), /第 3 行第 [12] 列/);
  }
  assert.equal(preview("csv", start + "\nC,0,92,last").length, 2);
  assert.throws(() => preview("csv", "id\tscore\tms\torigin\nA\t72\t155\tone"), /列/);
});

test("CSV quotes preserve embedded commas, CRLF and escaped quotes with physical row diagnostics", () => {
  const start = '\uFEFF"id",score,ms,origin\r\nA,0,155,"one,\r\n""two""\r\n三"\r\n';
  const table = prepareEvaluationImport("csv", start + 'B,,0,"|---|---|"\r\n');
  assert.deepEqual(table.rows.map(row => row.line), [2, 5]);
  const rows = previewEvaluationImport(table, mapping);
  assert.equal(rows[0].source, 'one,\r\n"two"\r\n三');
  assert.deepEqual([rows[1].score, rows[1].latencyMs, rows[1].source], [null, 0, "|---|---|"]);
  assert.throws(() => preview("csv", start + "B,1e,0,last"), /第 5 行第 2 列.*无效/);
  for (const cell of ['"unfinished', 'un"quoted', '"closed"junk']) {
    assert.throws(() => preview("csv", start + "B,0,5," + cell), /第 5 行第 4 列.*引号/);
  }
});

test("CSV rejects oversize fields by count without accepting a partial result", () => {
  const start = "id,score,ms,origin\r";
  assert.equal(preview("csv", start + "A,0,0,x\r".repeat(2000)).length, 2000);
  assert.throws(() => preview("csv", start + "A,0,0,x\r".repeat(2001)), /第 2002 行.*2000/);
  assert.throws(() => preview("csv", start + ",".repeat(1000)), /第 2 行第 65 列.*64/);
});
