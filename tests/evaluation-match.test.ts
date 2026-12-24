import { test } from "node:test";
import assert from "node:assert/strict";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { readEvaluationTarget } from "../src/app/builder/studio/evaluation-target";
import { matchEvaluationRows } from "../src/shared/evaluation-match";
import { prepareEvaluationImport, previewEvaluationImport } from "../src/shared/evaluation-import";
import type { RankedModel } from "../src/shared/ranking";
import type { WorkSummary } from "../src/shared/work-library";

function row(rowId: string, endpoint: string, reasoningEffort?: string): RankedModel {
  return { rowId, endpoint, serviceTier: "low", name: "同名", provider: "示例", score: 82, cost: null, publicApi: true,
    originalMeasurement: { score: 82, cost: null, source: "合成", sourceUrl: "#",
      evaluation: { dataset: "QA", datasetVersion: "1", task: "识别", date: "2026-12-12",
        sampleCount: 1, modelVersion: "v2", reasoningEffort } } };
}
const models = [row("three", "API B", "max"), row("one", "API A", "max"), row("two", "API A", "low")];
const fields = { modelId: "id", score: "score", latencyMs: "ms", endpoint: "api", effort: "effort", source: "origin" };
const a = { modelId: "one", endpoint: "API A", effort: "max" };

test("shuffled CSV and JSON bind by row ID, exact endpoint and original effort after target reorder", () => {
  const csv = "id,api,effort,score,ms,origin\ntwo,API A,low,0,120,X\nthree,API B,max,93,0,Y\none,API A,max,,100,Z";
  const json = JSON.stringify([
    { id: "one", api: "API A", effort: "max", score: null, ms: 100, origin: "Z" },
    { id: "two", api: "API A", effort: "low", score: 0, ms: 120, origin: "X" },
    { id: "three", api: "API B", effort: "max", score: 93, ms: 0, origin: "Y" },
  ]);
  for (const [format, text] of [["csv", csv], ["json", json]] as const) {
    const input = previewEvaluationImport(prepareEvaluationImport(format, text), fields);
    for (const target of [models, [...models].reverse()]) {
      const result = matchEvaluationRows(input, target);
      assert.deepEqual(result, input.map(item => ({ status: "matched", rowId: item.modelId })));
      assert.deepEqual(Object.fromEntries(result.map((item, i) => [item.rowId, input[i].score])), { one: null, two: 0, three: 93 });
    }
  }
});

test("unknown identity, endpoint or effort, stale provenance and ambiguity have no fallback ID", () => {
  const check = (record: Parameters<typeof matchEvaluationRows>[0][number], status: string, target = models) =>
    assert.deepEqual(matchEvaluationRows([record], target), [{ status }]);
  for (const modelId of ["同名", "v2", "1", "ONE"]) check({ ...a, modelId }, "unknown-model");
  check({ ...a, endpoint: "API B" }, "unknown-endpoint");
  check({ ...a, endpoint: null }, "missing-endpoint");
  check({ ...a, effort: null }, "missing-effort");
  check({ ...a, effort: "low" }, "missing-effort");
  check({ ...a, effort: "low" }, "missing-effort", [row("one", "API A")]);
  check(a, "stale-identity", [{ ...models[1], originalIdentity: { name: "先前", provider: "示例" } }]);
  check(a, "ambiguous", [...models, models[1]]);
  const duplicate = [82, 83].map(score => ({ ...a, score }));
  assert.deepEqual(matchEvaluationRows(duplicate, models), [{ status: "ambiguous-input" }, { status: "ambiguous-input" }]);
});

test("target GET rechecks active version; a late response after cancellation or switching library cannot bind", async () => {
  const item: WorkSummary = { id: "alpha", title: "同名", kind: "ranking", version: 3, count: 3,
    lastOpened: null, updatedAt: "2026-12-12T00:00:00Z", trashed: false };
  const body = { id: item.id, updatedAt: item.updatedAt, customColors: {},
    dataset: { title: item.title, metric: "分", source: "合成", sourceUrl: "#", models } };
  const path = "/api/v1/work-library";
  const previous = globalThis.fetch;
  try {
    for (const mode of ["ok", "trashed", "revised", "swapped", "cancel", "switch"]) {
      bindLibrary("test112");
      const controller = new AbortController();
      const calls: string[] = [];
      globalThis.fetch = async (url, init) => {
        assert.equal(init?.method ?? "GET", "GET");
        assert.equal(init?.body, undefined);
        assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), "test112");
        calls.push(String(url));
        if (url === path) return Response.json({ items: [{ ...item, trashed: mode === "trashed",
          version: mode === "revised" ? 4 : 3 }] });
        if (mode === "cancel") controller.abort();
        if (mode === "switch") bindLibrary("test113");
        const id = mode === "swapped" ? "beta" : item.id;
        return Response.json({ id, body: { ...body, id }, version: 3 });
      };
      const result = readEvaluationTarget("test112", item, controller.signal);
      if (mode === "ok") assert.equal((await result).id, "alpha");
      else await assert.rejects(result);
      assert.deepEqual(calls, mode === "switch" || mode === "cancel" ? [path + "/alpha"] : [path + "/alpha", path]);
    }
  } finally {
    globalThis.fetch = previous;
    bindLibrary();
  }
});
