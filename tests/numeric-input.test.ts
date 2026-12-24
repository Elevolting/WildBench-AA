import assert from "node:assert/strict";
import { test } from "node:test";
import example from "../src/shared/catalog/example.json";
import { parseRankingInput } from "../src/app/builder/_leaderboards/ranking-input";
import { importMatrix } from "../src/backend/matrix-import";
import { createServerApp } from "../src/backend/server";
import { parseMatrixCellEdit } from "../src/shared/matrix-import";
import { readRankingImportResult, type RankingImportRequest } from "../src/shared/ranking-import";
import { parseNumeric } from "../src/shared/ranking-number";

const app = createServerApp({ version: "test", buildId: "api" }, null);
const ranking: RankingImportRequest = {
  dataset: { ...example, models: [] }, mode: "replace", format: "decimal-point", rawText: "",
  draftCount: 0, selectedScore: null, direction: null,
};

function submit(path: "rankings" | "matrices", body: string) {
  return app.request("/api/v1/" + path + "/import", {
    method: "POST", headers: { "Content-Type": "application/json" }, body,
  });
}

test("spreadsheet decimals distinguish genuine zero and tiny representable values from underflow", () => {
  for (const raw of ["1e-999", "-1e-999", "1e999", "0x10", "0b11", "1%2", "1²", "1,5"]) {
    assert.equal(parseNumeric(raw, "decimal-point"), null, raw);
    assert.ok("error" in parseRankingInput("score", raw, undefined), raw);
    assert.throws(() => parseMatrixCellEdit(raw, "number"), raw);
  }
  for (const raw of ["0e-999", "-0.00E+999", "０．０"]) {
    assert.deepEqual(parseRankingInput("score", raw, undefined), { value: 0 });
    assert.equal(parseMatrixCellEdit(raw, "percent"), 0);
  }
  assert.equal(parseNumeric("5e-324", "decimal-point"), Number.MIN_VALUE);
  assert.equal(parseNumeric("−１．２３４，５", "decimal-comma"), -1234.5);
  assert.equal(parseMatrixCellEdit("＋７４．３７５％", "percent"), 74.375);
  assert.equal(parseMatrixCellEdit("＄１，２３０．５０", "usd"), 1230.5);
  assert.deepEqual(parseRankingInput("cost", "US＄１．２５", undefined), { value: 1.25 });
  assert.equal(parseMatrixCellEdit("1E15", "number"), 1e15);
  assert.throws(() => parseMatrixCellEdit("1.1E15", "number"), RangeError);
});

test("ranking API locates range errors in the original text and preserves the native column direction", async () => {
  const header = "模型\t厂商\t分数\t成本（EUR）\t每任务耗时（分钟）\n\n";
  for (const [row, position] of [
    ["A\tLab\t1e-999\t0\t0", /第 3 行第 3 列.*1e-999/],
    ["A\tLab\t-1e10\t0\t0", /第 3 行第 3 列.*-1e10/],
    ["A\tLab\t0\t€1e-7\t0", /第 3 行第 4 列.*1e-7/],
    ["A\tLab\t0\t$1.50\t0", /第 3 行第 4 列.*USD.*EUR/],
    ["A\tLab\t0\t0\t1e-999", /第 3 行第 5 列.*1e-999/],
    ["A\tLab\t0\t0\t1e10", /第 3 行第 5 列.*1e10/],
  ] as const) {
    const response = await submit("rankings", JSON.stringify({ ...ranking, rawText: header + row }));
    assert.equal(response.status, 422, row);
    assert.match(await response.text(), position);
  }
  const native = "模型\t厂商\t分数（数值越低越好）：用时 (s)\t成本（EUR）\t公开API\n";
  const invalid = await submit("rankings", JSON.stringify({ ...ranking, rawText: native + "A\tLab\t1e-999\t0\t是" }));
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /第 2 行第 3 列.*1e-999/);
  const rawText = native + "A\tLab\t0e-999\t€1e-6\t是\nB\tLab\t1e-7\t—\t否";
  const response = await submit("rankings", JSON.stringify({ ...ranking, format: "decimal-comma", rawText }));
  assert.equal(response.status, 200);
  const result = readRankingImportResult(await response.json());
  assert.equal(result.kind, "ready");
  assert.equal(result.dataset.sortDirection, "asc");
  assert.equal(result.dataset.metric, "用时 (s)");
  assert.equal(result.dataset.costLabel, "成本（EUR）");
  assert.deepEqual(result.dataset.models.map(({ score, cost }) => [score, cost]), [[0, 1e-6], [1e-7, null]]);
});

test("matrix imports keep scientific weights, missing cells, symbols and actual file lines distinct", async () => {
  const table = "模型\t质量〔百分比·越低越好·计分·权重 1e-7〕\t成本 (EUR)\n\n";
  const parsed = importMatrix({ rawText: table + "A\t７４．３７５％\t€1.25\nB\t0e-999\tNA\nC\t—\t0" });
  assert.equal(parsed.measures[0].better, "lower");
  assert.deepEqual(parsed.weights, [1e-7, 50]);
  assert.deepEqual(parsed.rows.map(row => row.values), [[74.375, 1.25], [0, null], [null, 0]]);
  assert.deepEqual(parsed.warnings, []);
  const malformed = importMatrix({ rawText: table + '"A\nB"\t0x10\t1,5\nC\t1%2\t—' });
  assert.deepEqual(malformed.rows.map(row => row.values), [[null, null], [null, null]]);
  assert.match(malformed.warnings[0], /第 3–4 行第 2 列.*0x10/);
  assert.match(malformed.warnings[1], /第 3–4 行第 3 列.*1,5/);
  assert.match(malformed.warnings[2], /第 5 行第 2 列.*1%2/);
  for (const [rawText, reason] of [
    [table + "A\t1e-999\t0", /第 3 行第 2 列.*1e-999/],
    [table + "A\t1e16\t0", /第 3 行第 2 列.*1e16/],
    [table + "A\t0\t$1.50", /第 3 行第 3 列.*USD.*EUR/],
    [table + "A\t0\t€1.50％", /第 3 行第 3 列.*EUR.*百分号/],
    [table.replace("1e-7", "1e-999") + "A\t0\t0", /第 1 行第 2 列.*权重.*1e-999/],
    ["模型,质量\nA,1,5", /第 2 行第 3 列/],
  ] as const) {
    const response = await submit("matrices", JSON.stringify({ rawText }));
    assert.equal(response.status, 422, rawText);
    assert.match(await response.text(), reason);
  }
});

test("API rejects unrepresentable JSON numbers before existing measurements or weights become zero", async () => {
  const dataset = { ...example, models: example.models.slice(0, 1) };
  const request = { ...ranking, dataset, mode: "append", draftCount: 1, rawText: "模型\t厂商\t分数\nA\tLab\t84" };
  const body = JSON.stringify(request).replace(/"score":[\d.]+/, '"score":1e-999');
  const response = await submit("rankings", body);
  assert.equal(response.status, 422);
  assert.match(await response.text(), /score.*1e-999/);
  const rawText = "模型\t质量\nA\t74.375";
  const { measures } = importMatrix({ rawText });
  const matrix = JSON.stringify({ rawText, measures, weights: [50] }).replace("[50]", "[1e-999]");
  const rejected = await submit("matrices", matrix);
  assert.equal(rejected.status, 422);
  assert.match(await rejected.text(), /1e-999/);
  assert.equal((await submit("matrices", matrix.replace("1e-999", "0e-999"))).status, 200);
});
