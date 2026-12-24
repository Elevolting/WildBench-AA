import { test } from "node:test";
import assert from "node:assert/strict";
import example from "../src/shared/catalog/example.json";
import { createServerApp } from "../src/backend/server";
import { readRankingImportResult, type RankingImportRequest } from "../src/shared/ranking-import";

const app = createServerApp({ version: "test", buildId: "api" }, null);
const path = "/api/v1/rankings/import";
const input: RankingImportRequest = {
  rawText: "成本\t模型\t分数\t厂商\n0\tA\t+2,25\tAlpha\n1,25\tB\t0\tBeta",
  format: "decimal-comma", mode: "replace", dataset: { ...example, models: [] },
  draftCount: 0, selectedScore: null, direction: null,
};

function submit(body: string) {
  return app.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body });
}

async function importTable(request: RankingImportRequest) {
  const response = await submit(JSON.stringify(request));
  assert.equal(response.status, 200);
  return readRankingImportResult(await response.json());
}

test("the standalone API accepts reordered decimal-comma columns and preserves zeroes", async () => {
  assert.equal((await app.request("/builder")).status, 404);
  const result = await importTable(input);
  assert.equal(result.kind, "ready");
  assert.deepEqual(result.dataset.models.map(({ name, score, cost }) => [name, score, cost]), [
    ["A", 2.25, 0], ["B", 0, 1.25],
  ]);
});

test("the client supplies its mapping and direction with each independent request", async () => {
  const request = { ...input, rawText: "模型\t时间(ms)\t正确率(%)\t厂商\nA\t99\t85\tAlpha" };
  const first = await importTable(request);
  assert.equal(first.kind, "choose-column");
  assert.deepEqual(first.columns.map(column => column.index), [1, 2]);
  const selected = { ...request, selectedScore: 1 };
  assert.equal((await importTable(selected)).kind, "choose-direction");
  const result = await importTable({ ...selected, direction: "asc" });
  assert.equal(result.kind, "ready");
  assert.equal(result.dataset.sortDirection, "asc");
  assert.equal(result.dataset.models[0].score, 99);
  assert.deepEqual(await importTable(request), first);
});

test("the import API distinguishes malformed requests from invalid table data", async () => {
  assert.equal((await app.request(path, { method: "POST", body: "{}" })).status, 415);
  assert.equal((await submit("{")).status, 400);
  for (const body of [{}, { ...input, dataset: null }, { ...input, direction: "down" }, { ...input, draftCount: -1 }]) {
    assert.equal((await submit(JSON.stringify(body))).status, 422);
  }
  const response = await submit(JSON.stringify({ ...input, rawText: "模型\t分数\t厂商\nA\tbad\tAlpha" }));
  assert.equal(response.status, 422);
  assert.match(await response.text(), /第 2 行第 2 列/);
});
