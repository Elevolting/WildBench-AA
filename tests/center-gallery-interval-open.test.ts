import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { isCenterGalleryIntervalDenied, verifyCenterGalleryInterval } from "../src/app/builder/studio/center-gallery-interval-open";
import { workClient } from "../src/app/builder/studio/work-client";
import { intervalChartWorkHeader, intervalChartWorkMode } from "../src/shared/charts/chart-work-document";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { createProtectedIntervalDocument, serializeProtectedIntervalDocument } from "../src/shared/charts/protected-interval-document";
import { writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute } from "../src/shared/work-items";

test("ordinary protected refusal does not retry; explicit Work Center open proves a joined active native interval read-only", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-center-interval-open-"));
  const store = new WorkStore(dir);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const library = libraryIdentity(store).id;
  const sourceId = "private-interval-source";
  const chartId = "expected-native-interval";
  const legacyId = "ordinary-chart";
  const ordinary = JSON.stringify({ kind: "interval", title: "合成原位", description: "合成原文", source: "合成", referenceUrl: "#",
    measure: { label: "延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
    rows: [{ name: "同名", provider: "合成", low: -2, value: 0, high: 8, samples: 0, rankRange: "并列 2–4" }],
  });
  const spec = readChartSpec(ordinary);
  if (spec.kind !== "interval") throw new TypeError("fixture");
  const { payload } = planEditableIntervalMatrixCopy(spec, undefined, (kind, i) => kind + "-q-" + i);
  store.save({ id: sourceId, baseVersion: 0, operationId: "seed-matrix", body: { id: sourceId, kind: "matrix",
    document: writeIntervalMatrixWorkDocument(payload) } }, undefined, undefined, library);
  const envelope = createProtectedIntervalDocument({ ...payload.draft, intervalTransfer: payload.intervalTransfer },
    { library, id: sourceId, version: 1 }, payload.draft.rowIds!);
  const document = serializeProtectedIntervalDocument(envelope);
  store.save({ id: chartId, baseVersion: 0, operationId: "seed-plot",
    body: { id: chartId, kind: "chart", document } }, undefined, undefined, library);
  store.save({ id: legacyId, baseVersion: 0, operationId: "seed-ordinary", body: { id: legacyId, kind: "chart", document: ordinary } });
  const target = store.directory().find(item => item.id === chartId)!;
  const neighbor = store.directory().find(item => item.id === legacyId)!;

  const api = createApi({ version: "test", buildId: "m17-center-protected-open" }, store);
  const calls: { path: string; method: string; dedicated: string | null; status: number }[] = [];
  let advanceDuringRead = false;
  globalThis.fetch = async (input, init) => {
    const path = String(input).replace(new RegExp("^" + apiPrefix), "");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    const response = await api.request(path, init);
    const dedicated = headers.get(intervalChartWorkHeader);
    calls.push({ path, method: init?.method ?? "GET", dedicated, status: response.status });
    if (advanceDuringRead && dedicated && path === itemsRoute + "/" + chartId) {
      advanceDuringRead = false;
      const edited = structuredClone(envelope);
      edited.document.spec.title = "刚更新";
      store.save({ id: chartId, baseVersion: 1, operationId: "advance-for-race",
        body: { id: chartId, kind: "chart", document: serializeProtectedIntervalDocument(edited) } }, undefined, undefined, library);
    }
    return response;
  };
  bindLibrary("another-library");
  await assert.rejects(() => verifyCenterGalleryInterval(library, target, () => true), /已变化/);
  bindLibrary(library);
  await assert.rejects(() => verifyCenterGalleryInterval(library, target, () => false), /已变化/);
  assert.equal(calls.length, 0);
  await assert.rejects(() => workClient.recent(target), isCenterGalleryIntervalDenied);
  assert.deepEqual(calls.splice(0), [{ path: itemsRoute + "/" + chartId + "/recent", method: "POST", dedicated: null, status: 403 }]);
  assert.equal(store.directory().find(item => item.id === chartId)?.lastOpened, null);
  const verified = await verifyCenterGalleryInterval(library, target, () => true);
  assert.deepEqual(verified, { library, id: chartId, version: 1, href: "/builder/charts?open=" + chartId + "&protected=interval" });
  assert.deepEqual(calls.splice(0), [
    { path: itemsRoute, method: "GET", dedicated: null, status: 200 },
    { path: itemsRoute + "/" + chartId, method: "GET", dedicated: intervalChartWorkMode, status: 200 },
    { path: itemsRoute, method: "GET", dedicated: null, status: 200 },
  ]);
  const foreign = structuredClone(envelope);
  foreign.privateOrigin.source.library = "another-library";
  await assert.rejects(() => verifyCenterGalleryInterval(library, target, () => true, {
    library: () => library, list: async () => [target],
    read: async () => ({id: chartId, version: 1, body: {id: chartId, kind: "chart", document: serializeProtectedIntervalDocument(foreign)}}),
  }), /来源工作库不一致/);
  assert.equal(store.get(chartId)?.body.document, document);
  assert.deepEqual(store.history(chartId).map(r => r.version), [1]);
  await assert.rejects(() => verifyCenterGalleryInterval(library, neighbor, () => true), /不是受保护区间图/);
  assert.equal(calls.every(call => call.method === "GET"), true);
  calls.length = 0;
  advanceDuringRead = true;
  await assert.rejects(() => verifyCenterGalleryInterval(library, target, () => true), /已变化/);
  assert.equal(calls.every(call => call.method === "GET"), true);
  assert.deepEqual(store.history(chartId).map(r => r.version), [2, 1]);
});
