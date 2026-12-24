import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../src/backend/api";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { defaultMatrixAppearance, serializeMatrixDraft } from "../src/shared/matrix-document";
import type { WorkComparison } from "../src/shared/work-comparison";
import { sampleHeaders, workRoute } from "../src/shared/work-library";
import { itemsRoute } from "../src/shared/work-items";

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "wb-history-"));
  const store = new WorkStore(dir);
  const library = libraryIdentity(store).id;
  const app = createApi({ version: "test", buildId: "compare" }, store);
  const headers = (head: number) => ({ ...sampleHeaders, "X-WildBench-Library": library,
    "X-WildBench-Head-Version": String(head) });
  const bytes = () => readFileSync(join(dir, "workspace.sqlite"));
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { store, library, app, headers, bytes };
}

const id = "paired";
const oldDate = "2018-03-17T01:02:03.000Z";
function body(next: boolean) {
  const quality = { label: "质量", format: "number", unit: "points", better: "higher", scale: "linear", reversed: false } as const;
  const time = { ...quality, label: "耗时", unit: "ms", better: "lower" } as const;
  const row = (name: string, values: (number | null)[], hidden = false) => ({ name, provider: "Lab", group: "QA", hidden, values });
  return { id, kind: "matrix", updatedAt: next ? "2018-03-18T01:02:03.000Z" : oldDate,
    document: serializeMatrixDraft({
      presetId: "custom-saved", sortByWeighted: false, completeOnly: next,
      appearance: { ...defaultMatrixAppearance, participation: next ? { 1: [0, 1] } : { 0: [0, 1] } },
      weights: next ? [20, 50] : [50, 50], columnIds: next ? ["t", "q"] : ["q", "t"],
      rowIds: next ? ["max", "new", "low", "status"] : ["low", "max", "old", "status"],
      spec: { kind: "matrix", title: "同名", description: "private-notes", source: "private-source", referenceUrl: "#",
        measures: next ? [time, quality] : [quality, time],
        rows: next ? [row("同档 (max)", [120, 89]), row("替换", [4, 5]), row("同档 (low)", [0, null]), row("状态", [100, 77], true)] :
          [row("同档 (low)", [0, null]), row("同档 (max)", [81, 120]), row("替换", [4, 5]), row("状态", [77, 100])] },
    }) };
}

const path = itemsRoute + "/" + id + "/history/17/compare/18";
test("history: exact ID pairs survive reordered rows/columns, restore makes v19 and never relabels the body date", async t => {
  const { store, app, library, headers, bytes } = fixture(t);
  for (let n = 0; n < 18; n++) store.save({ id, baseVersion: n, operationId: "secret-" + n, body: body(n === 17) });
  store.save({ id: "twin", baseVersion: 0, operationId: "sibling", body: { ...body(true), id: "twin" } });
  const original = bytes();
  const never = t.mock.method(store, "history", () => { throw new Error("Full history must not be hydrated"); });
  const response = await app.request(path, { headers: headers(18) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const comparison = await response.json() as WorkComparison;
  assert.deepEqual([comparison.library, comparison.id, comparison.kind, comparison.head], [library, id, "matrix", 18]);
  assert.deepEqual([comparison.from.completeOnly, comparison.to.completeOnly], [false, true]);
  assert.deepEqual([comparison.from.eventAt, comparison.to.eventAt], [null, store.workMetadata(id, true)?.lastEditedAt]);
  assert.doesNotMatch(JSON.stringify(comparison), /private|secret-|artwork|operation|document|referenceUrl|sibling/);
  assert.deepEqual(comparison.columns.map(c => [c.id, c.from?.weight, c.to?.weight, c.changes]),
    [["q", 50, 50, ["顺序"]], ["t", 50, 20, ["顺序", "权重"]]]);
  const row = (key: string) => comparison.rows.find(r => r.id === key)!;
  assert.deepEqual(row("max").changes, ["顺序", "原值"]);
  assert.deepEqual(row("low").changes, ["顺序", "原值", "图示参评"]);
  assert.deepEqual(row("status").changes, ["隐藏"]);
  assert.deepEqual(row("new").changes, ["新增"]);
  assert.deepEqual(row("old").changes, ["移除"]);
  assert.deepEqual(comparison.columns.map(c => [row("low").from!.values[c.from!.position - 1],
    row("low").to!.values[c.to!.position - 1]]), [[0, null], [null, 0]]);
  assert.deepEqual([row("low").from?.measured, row("low").to?.measured, row("low").to?.possible], [1, 1, 2]);
  assert.equal(never.mock.callCount(), 0);
  assert.deepEqual(bytes(), original);

  const restore = () => app.request(itemsRoute + "/" + id + "/recover", { method: "POST",
    headers: { ...headers(18), "Content-Type": "application/json" },
    body: JSON.stringify({ baseVersion: 18, targetVersion: 17, operationId: "restore-once" }) });
  assert.equal((await restore()).status, 200);
  assert.equal((await restore()).status, 200);
  assert.deepEqual(store.get(id), { id, version: 19, body: body(false) });
  assert.equal(store.get("twin")?.version, 1);
  const current = bytes();
  assert.equal((await app.request(path, { headers: headers(18) })).status, 409);
  const latest = await app.request(path.replace("/18", "/19"), { headers: headers(19) });
  const equal = await latest.json() as WorkComparison;
  assert.ok(equal.rows.every(row => !row.changes.length) && equal.columns.every(c => !c.changes.length));
  assert.deepEqual([equal.from.bodyUpdatedAt, equal.to.bodyUpdatedAt, equal.from.eventAt], [oldDate, oldDate, null]);
  assert.ok(equal.to.eventAt && equal.to.eventAt !== oldDate && equal.to.eventAt === store.workMetadata(id, true)?.lastEditedAt);
  const earlier = await (await app.request(path, { headers: headers(19) })).json() as WorkComparison;
  assert.deepEqual(earlier.rows, comparison.rows);
  assert.equal(earlier.to.eventAt, null);
  assert.deepEqual(bytes(), current);
});

test("history: reject wrong library, route, stale or invalid head, missing IDs and inactive work; no event for trash toggles", async t => {
  const { store, app, headers, bytes } = fixture(t);
  const raw = body(false);
  const unstamped = JSON.parse(raw.document);
  delete unstamped.rowIds;
  store.save({ id, baseVersion: 0, operationId: "legacy", body: { ...raw, document: JSON.stringify(unstamped) } });
  for (const v of [1, 2]) store.save({ id, baseVersion: v, operationId: "new-" + v, body: body(true) });
  const get = (suffix: string, args: Record<string, string> = headers(3), route = itemsRoute) =>
    app.request(route + "/" + id + "/history/" + suffix, { headers: args });
  const original = bytes();
  assert.equal((await get("2/compare/3", sampleHeaders)).status, 403);
  assert.equal((await get("2/compare/3", { ...headers(3), "X-WildBench-Library": "other" })).status, 409);
  assert.equal((await get("2/compare/3", headers(3), workRoute)).status, 404);
  assert.equal((await get("2/compare/3", { ...headers(3), "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await get("2/compare/3", headers(4))).status, 409);
  for (const bad of ["0", "02", "2.0", "-2", "4", "9007199254740992"]) {
    assert.equal((await get(bad + "/compare/3")).status, 400);
  }
  assert.equal((await get("1/compare/3")).status, 422);
  assert.equal((await get("3/compare/3")).status, 200);
  assert.equal((await get("2/compare/3?extra=value")).status, 400);
  assert.equal((await get("3/compare/2")).status, 200);
  assert.deepEqual(bytes(), original);
  store.trash(id, 3, true);
  assert.equal((await get("2/compare/3", headers(4))).status, 404);
  store.trash(id, 4, false);
  const restored = await (await get("3/compare/5", headers(5))).json() as WorkComparison;
  assert.equal(restored.to.eventAt, null);
});

test("history: same-name single ranking rows keep IDs, original tier and endpoints without conflating service tiers", async t => {
  const { store, app, headers } = fixture(t);
  const row = (tier: string, score: number) => ({ rowId: tier, name: "Echo", provider: "Lab",
    endpoint: "api-" + tier, serviceTier: "standard", score, cost: 0, publicApi: null,
    originalMeasurement: { score, cost: 0, source: "private-provenance", sourceUrl: "#",
      evaluation: { dataset: "OCR", datasetVersion: "A", task: "识别", date: "2026-05-01",
        sampleCount: 4, modelVersion: "v2.1", reasoningEffort: tier } } });
  for (const n of [0, 1]) {
    store.save({ id, baseVersion: n, operationId: "ranking-" + n,
      body: { id, updatedAt: oldDate, customColors: {}, dataset: { title: "测试", metric: "分",
        source: "private-title", sourceUrl: "#", models: n ? [row("max", 90), row("low", 0)] : [row("low", 0), row("max", 88)] } } });
  }
  const response = await app.request(workRoute + "/" + id + "/history/1/compare/2", { headers: headers(2) });
  assert.equal(response.status, 200);
  const result = await response.json() as WorkComparison;
  assert.deepEqual(result.rows.map(r => [r.id, r.to?.reasoningEffort, r.to?.serviceTier, r.to?.endpoint, r.to?.values]),
    [["low", "low", "standard", "api-low", [0, 0]], ["max", "max", "standard", "api-max", [90, 0]]]);
  assert.deepEqual(result.rows[0].changes, ["顺序"]);
  assert.deepEqual(result.rows[1].changes, ["顺序", "原值"]);
  assert.doesNotMatch(JSON.stringify(result), /private-|sourceUrl|originalMeasurement/);
});
