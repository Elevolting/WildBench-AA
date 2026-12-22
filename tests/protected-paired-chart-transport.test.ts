import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { intervalChartWorkHeader, pairedNativeChartWorkMode } from "../src/shared/charts/chart-work-document";
import { planPairedGalleryCreation } from "../src/shared/charts/paired-gallery-copy-proof";
import { readProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";
import { readProtectedPairedDocument, serializeProtectedPairedDocument } from "../src/shared/charts/protected-paired-document";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { pairedMatrixWorkMode } from "../src/shared/matrix-paired-work";
import { itemsRoute } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";
import { createNativePairedChartTransport, nativePairedGalleryHref } from "../src/app/builder/chart-library/protected-paired-chart-work";
import { NativePairedRefused, NativePairedUnconfirmed } from "../src/app/builder/studio/_matrix/studio-paired-native-actions";

test("real native paired adapter uses dedicated receipts and authentic multi-undo history without reissuing uncertain mutations", async t => {
  const temp = mkdtempSync(join(tmpdir(), "m17-native-paired-browser-transport-"));
  const folder = join(temp, "only-synthetic");
  let store: WorkStore | undefined;
  t.after(() => { store?.close(); rmSync(temp, { recursive: true, force: true }); });
  store = new WorkStore(folder);
  const build = { version: "test", buildId: "m17-native-paired-browser-transport" };
  const library = libraryIdentity(store).id;
  let app = createApi(build, store);
  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const originalId = "paired-adapter-original";
  const original = { id: originalId, kind: "chart" as const, document: JSON.stringify({
    kind: "paired", title: "同名配对", description: "作者说明", source: "公开示例", referenceUrl: "#",
    measures: ["左指标", "右指标"].map(label => ({
      label, format: "number", scale: "linear", better: "lower", reversed: true, unit: "ms", comparisonGroup: "同一实测口径",
    })),
    rows: [
      { name: "同名", provider: "合成", group: "组甲", values: [0, null] },
      { name: "同名", provider: "合成", group: "组乙", values: [2, 0] },
    ],
  }) };
  const seeded = store.save({ id: originalId, operationId: "original-fixture-1", baseVersion: 0, body: original });
  const matrix = planPairedGalleryCreation(library, { library, id: originalId, version: seeded.snapshot.version, body: original, trashed: false },
    { left: 0, right: 1 }, [0, 1], hash);
  const source = store.save(matrix.write, undefined, undefined, library, undefined, undefined, matrix.proof).snapshot;
  const matrixItem = { id: source.id, version: source.version, body: matrix.write.body };
  const p = readProtectedPairedMatrix(matrixItem.body.document);
  let joined = library, holdReceipt = true;
  const dropWriteReply=true;
  const calls: { method: string; path: string; headers: Headers; body: unknown }[] = [];
  const adapter = createNativePairedChartTransport({
    sessionHeaders: () => ({ ...sampleHeaders, "X-WildBench-Library": joined }),
    fetcher: async (path, init) => {
      const tail = path.slice(apiPrefix.length), method = init.method ?? "GET", headers = new Headers(init.headers);
      const body = typeof init.body === "string" ? JSON.parse(init.body) : null;
      calls.push({ method, path: tail, headers, body });
      if (tail.endsWith("/receipt") && holdReceipt) return Response.json({ error: "synthetic not yet observed" }, { status: 503 });
      const response = await app.request("http://localhost" + tail, init);
      if (dropWriteReply && (method === "PUT" || method === "POST") && response.ok) throw new Error("synthetic lost success reply");
      return response;
    },
  });
  const plan = await adapter.prepareCopy({ library, item: matrixItem, left: p.privateOrigin.sides.left.columnId,
    right: p.privateOrigin.sides.right.columnId, rows: [...p.privateOrigin.rows].reverse().map(row => row.rowId) });
  assert.equal(calls.length, 0);
  assert.match(nativePairedGalleryHref(plan.id), /^\/builder\/charts\?open=paired-chart-[a-f0-9]{64}&protected=paired$/);
  assert.throws(() => nativePairedGalleryHref(originalId), NativePairedRefused);
  const commit = plan.commit();
  assert.equal(commit, plan.commit());
  await assert.rejects(commit, NativePairedUnconfirmed);
  assert.equal(calls.filter(call => call.method === "PUT").length, 1);
  assert.equal(calls.find(call => call.path === itemsRoute + "/" + matrixItem.id)?.headers.get(intervalMatrixWorkHeader), pairedMatrixWorkMode);
  assert.deepEqual(Object.keys(calls.find(call => call.method === "PUT")!.body as object).sort(), ["baseVersion", "body", "operationId"]);
  holdReceipt = false;
  assert.deepEqual(await plan.verify(), { id: plan.id, version: 1, headVersion: 1 });
  const v1 = await adapter.read(library, plan.id);
  assert.equal(v1.version, 1);
  const a = readProtectedPairedDocument(v1.body.document);
  assert.deepEqual(a.document.spec.rows.map(({ value }) => [value.group, value.values]), [["组甲", [0, null]], ["组乙", [2, 0]]]);

  a.document.spec.rows[1].value.values[0] = 3.125;
  let next = serializeProtectedPairedDocument(a);
  const v2 = await adapter.prepare(library, v1, next, "adapter-edit-v2").commit();
  assert.equal(v2.version, 2);
  a.document.spec.rows[1].value.values[1] = null;
  next = serializeProtectedPairedDocument(a);
  const v3 = await adapter.prepare(library, v2, next, "adapter-edit-v3").commit();
  assert.equal(v3.version, 3);
  assert.throws(() => adapter.prepareUndo(library, v3, structuredClone(v2), "unwitnessed-undo"), /真实历史/);
  holdReceipt = true;
  const undo = adapter.prepareUndo(library, v3, v2, "adapter-undo-v4");
  const one = undo.commit();
  assert.equal(one, undo.commit());
  await assert.rejects(one);
  assert.equal(store.get(plan.id)?.version, 4);
  assert.equal(calls.filter(call => call.method === "POST").length, 1);
  assert.ok(calls.some(call => call.path.endsWith("/history") && call.headers.get(intervalChartWorkHeader) === pairedNativeChartWorkMode));
  holdReceipt = false;
  const v4 = await undo.verify();
  assert.equal(v4.body.document, v2.body.document);
  const v5 = await adapter.prepareUndo(library, v4, v1, "adapter-undo-v5").commit();
  assert.equal(v5.version, 5);
  assert.equal(v5.body.document, v1.body.document);
  assert.deepEqual(calls.filter(call => call.method === "POST").map(call => call.body), [
    { baseVersion: 3, targetVersion: 2, operationId: "adapter-undo-v4" },
    { baseVersion: 4, targetVersion: 1, operationId: "adapter-undo-v5" },
  ]);
  assert.equal(calls.filter(call => call.method === "PUT").length, 3);
  for (const call of calls.filter(call => call.path.endsWith("/receipt"))) {
    assert.equal(call.headers.get(intervalChartWorkHeader), pairedNativeChartWorkMode);
    assert.equal(call.headers.get("X-WildBench-Receipt-Kind"), "chart");
    assert.ok(call.headers.get("X-WildBench-Operation"));
  }
  assert.equal(store.get(matrixItem.id)?.version, 1);
  assert.equal(store.get(originalId)?.body.document, original.document);
  store.close();
  store = new WorkStore(folder, { create: false });
  app = createApi(build, store);
  assert.deepEqual(await adapter.read(library, plan.id), v5);
  joined = "unrelated-library";
  await assert.rejects(adapter.read(library, plan.id), NativePairedRefused);
});
