import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { ProtectedPairedChartPublicationUnsupported, ProtectedPairedChartRestoreRequired, restore, WorkStore } from "../src/backend/work-library/store";
import { intervalChartWorkHeader, pairedNativeChartWorkMode, readChartWorkDocument } from "../src/shared/charts/chart-work-document";
import { serializeChartDocument } from "../src/shared/charts/chart-document";
import { planPairedGalleryCreation } from "../src/shared/charts/paired-gallery-copy-proof";
import { readProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";
import { planProtectedPairedChartCreation, readProtectedPairedDocument, serializeProtectedPairedDocument } from "../src/shared/charts/protected-paired-document";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { pairedMatrixWorkMode } from "../src/shared/matrix-paired-work";
import { itemsRoute, readPortable } from "../src/shared/work-items";
import { sampleHeaders, type WorkSummary } from "../src/shared/work-library";

test("production native paired reverse checks the actual active matrix before first write and never leaks a foreign chart or retries through PUT", async t => {
  const root = mkdtempSync(join(tmpdir(), "m17-native-paired-reverse-"));
  const base = join(root, "original");
  let store: WorkStore | undefined;
  t.after(() => { store?.close(); rmSync(root, { recursive: true, force: true }); });
  store = new WorkStore(base);
  const library = libraryIdentity(store).id, build = { version: "test", buildId: "m17-native-paired-reverse-disk" };
  let app = createApi(build, store);
  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const sourceId = "synth-native-original-chart";
  const sourceBody = { id: sourceId, kind: "chart" as const, document: JSON.stringify({
    kind: "paired", title: "合成同名配对", description: "原作者说明", source: "合成出处", referenceUrl: "#",
    measures: ["前版", "后版"].map(label => ({
      label, unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true, comparisonGroup: "同一原口径",
    })),
    rows: [
      { name: "同名", provider: "合成", group: "甲", sourceObservation: 1, values: [0, null] },
      { name: "同名", provider: "合成", group: "乙", sourceObservation: 5, values: [0.125, 0] },
    ],
  }) };
  type Mode = "public" | "matrix" | "native";
  function request(path: string, method = "GET", payload?: unknown, mode: Mode = "native",
    joined: string | undefined = library, server = app, extra: Record<string, string> = {}) {
    return server.request("http://localhost" + itemsRoute + path, { method, headers: {
      ...sampleHeaders, ...(joined === "" ? {} : { "X-WildBench-Library": joined || library }), "Content-Type": "application/json",
      ...(mode === "native" ? { [intervalChartWorkHeader]: pairedNativeChartWorkMode } :
        mode === "matrix" ? { [intervalMatrixWorkHeader]: pairedMatrixWorkMode } : {}), ...extra,
    }, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) });
  }
  async function expect(response: Response, status: number, code?: string) {
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    if (code) {
      assert.equal(data.error, code);
      assert.equal(data.current, undefined);
      assert.equal(data.snapshot, undefined);
    }
    return data;
  }
  const wire = ({baseVersion,operationId,body}: { id: string; baseVersion: number; operationId: string; body: unknown }) => ({baseVersion,operationId,body});
  await expect(await request("/" + sourceId, "PUT", { body: sourceBody, baseVersion: 0, operationId: "paired-original-v1" }, "public"), 200);
  const seed = planPairedGalleryCreation(library, { library, id: sourceId, version: 1, body: sourceBody, trashed: false },
    { left: 0, right: 1 }, [0, 1], hash);
  await expect(await request("/" + seed.write.id, "PUT", { ...wire(seed.write), pairedSource: seed.proof }, "matrix"), 200);
  const sourceMatrix = { library, id: seed.write.id, version: 1, trashed: false, body: seed.write.body };
  const sidecar = readProtectedPairedMatrix(seed.write.body.document).privateOrigin;
  const selected = { left: sidecar.sides.left.columnId, right: sidecar.sides.right.columnId, rows: sidecar.rows.map(row => row.rowId) };
  const initial = planProtectedPairedChartCreation(library, sourceMatrix, selected, hash);
  const stale = planProtectedPairedChartCreation(library, sourceMatrix, { ...selected, rows: [selected.rows[0]] }, hash);
  const mismatchedBytes = planProtectedPairedChartCreation(library, {
    ...sourceMatrix, body: { ...sourceMatrix.body, document: " " + sourceMatrix.body.document },
  }, selected, hash);
  const pathname = "/" + initial.id;
  const receipt = (operation: string) => ({ "X-WildBench-Receipt-Kind": "chart", "X-WildBench-Operation": operation });
  assert.throws(() => readPortable(JSON.stringify({ id: initial.id, version: 1, body: initial.body })), /kind/);
  const publicBody = serializeChartDocument(readChartWorkDocument(initial.body.document).visual);
  for (const marker of [sourceId, sourceMatrix.id, selected.left, selected.rows[0], "privateOrigin", "targetRowId"]) {
    assert.equal(publicBody.includes(marker), false, marker);
  }
  await expect(await request(pathname, "PUT", wire(initial), "public"), 403, "PRIVATE_PAIRED_CHART_REQUIRED");
  await expect(await request(pathname, "PUT", { id: initial.id, baseVersion: 0, operationId: "ordinary-id-collision",
    body: { ...sourceBody, id: initial.id } }, "public"), 409, "PAIRED_CHART_SOURCE_CONFLICT");
  await expect(await request("/" + mismatchedBytes.id, "PUT", wire(mismatchedBytes)), 409, "PAIRED_CHART_SOURCE_CONFLICT");
  const switched = readProtectedPairedDocument(initial.body.document);
  [switched.privateOrigin.sourceColumns.left, switched.privateOrigin.sourceColumns.right] =
    [switched.privateOrigin.sourceColumns.right, switched.privateOrigin.sourceColumns.left];
  await expect(await request(pathname, "PUT", { ...wire(initial),
    body: { ...initial.body, document: serializeProtectedPairedDocument(switched) } }), 409, "PAIRED_CHART_SOURCE_CONFLICT");
  assert.equal(store.get(initial.id), null);
  const created = await expect(await request(pathname, "PUT", wire(initial)), 200);
  assert.equal(created.snapshot.body.document, initial.body.document);
  const publicHead = await expect(await request(pathname, "GET", undefined, "public"), 403, "PRIVATE_PAIRED_CHART_REQUIRED");
  assert.equal(publicHead.body, undefined);
  const list = await expect(await request("", "GET", undefined, "public"), 200);
  const summary = (list.items as WorkSummary[]).find(row => row.id === initial.id)!;
  assert.deepEqual([summary.title, summary.count, summary.kind], ["合成同名配对", 2, "chart"]);
  assert.equal(JSON.stringify(summary).includes("privateOrigin"), false);
  const unjoined = await expect(await request("", "GET", undefined, "public", ""), 200);
  assert.ok(!(unjoined.items as WorkSummary[]).some(row => row.id === initial.id));

  const laterMatrix = readProtectedPairedMatrix(seed.write.body.document);
  laterMatrix.draft.spec.rows[1].values[0] = 0.25;
  await expect(await request("/" + seed.write.id, "PUT", { body: { ...seed.write.body, document: serializeProtectedPairedMatrix(laterMatrix) },
    baseVersion: 1, operationId: "change-original-matrix" }, "matrix"), 200);
  await expect(await request("/" + stale.id, "PUT", wire(stale)), 409, "PAIRED_CHART_SOURCE_CONFLICT");
  await expect(await request(pathname, "PUT", wire(initial)), 409, "PAIRED_CHART_SOURCE_CONFLICT");
  assert.equal(store.get(stale.id), null);
  assert.deepEqual(await expect(await request(pathname + "/receipt", "GET", undefined, "native", library, app, receipt(initial.operationId)), 200),
    { version: 1, acceptedVersion: 1 });
  await expect(await request(pathname + "/receipt", "GET", undefined, "public", library, app, receipt(initial.operationId)), 403,
    "PRIVATE_PAIRED_CHART_REQUIRED");
  await expect(await request(pathname + "/history", "GET", undefined, "public"), 403, "PRIVATE_PAIRED_CHART_REQUIRED");
  await expect(await request(pathname + "/publications", "GET"), 404, "NOT_FOUND");
  await expect(await request(pathname + "/publications", "POST", { baseVersion: 1 }), 409, "PRIVATE_PAIRED_CHART_PUBLICATION_UNSUPPORTED");
  assert.throws(() => store!.publishMatrix(initial.id, 1), ProtectedPairedChartPublicationUnsupported);

  const edited = readProtectedPairedDocument(initial.body.document);
  edited.document.spec.rows[1].value.values[1] = null;
  const update = { baseVersion: 1, operationId: "native-paired-edit", body: { ...initial.body, document: serializeProtectedPairedDocument(edited) } };
  const spoof = structuredClone(edited);
  spoof.document.spec.description = "意外改写的作者说明";
  await expect(await request(pathname, "PUT", { ...update, body: { ...update.body, document: serializeProtectedPairedDocument(spoof) } }),
    409, "PAIRED_CHART_SOURCE_CONFLICT");
  await expect(await request(pathname, "PUT", update), 200);
  await expect(await request(pathname, "PUT", update), 409, "PAIRED_CHART_SOURCE_CONFLICT");
  assert.deepEqual(readProtectedPairedDocument(String(store.get(initial.id)?.body.document)).document.spec.rows.map(row => row.value.values),
    [[0, null], [0.125, null]]);
  assert.deepEqual(await expect(await request(pathname + "/receipt", "GET", undefined, "native", library, app, receipt(update.operationId)), 200),
    { version: 2, acceptedVersion: 2 });
  const restored = await expect(await request(pathname + "/recover", "POST", { baseVersion: 2, targetVersion: 1, operationId: "native-paired-undo" }), 200);
  assert.equal(restored.snapshot.body.document, initial.body.document);
  assert.deepEqual(store.history(initial.id).map(item => item.version), [3, 2, 1]);
  assert.equal(store.get(sourceId)?.body.document, sourceBody.document);
  assert.equal(store.get(seed.write.id)?.version, 2);

  const backup = store.backup(join(root, "backup")), backupBefore = readFileSync(backup);
  const foreignPath = join(root, "foreign");
  restore(backup, foreignPath);
  const foreign = new WorkStore(foreignPath, { create: false });
  try {
    const newScope = libraryIdentity(foreign).id, foreignApp = createApi(build, foreign);
    assert.notEqual(newScope, library);
    assert.deepEqual(foreign.history(initial.id), store.history(initial.id));
    assert.deepEqual(readFileSync(backup), backupBefore);
    const foreignList = await expect(await request("", "GET", undefined, "public", newScope, foreignApp), 200);
    assert.ok(!(foreignList.items as WorkSummary[]).some(row => row.id === initial.id));
    assert.ok((foreignList.items as WorkSummary[]).some(row => row.id === sourceId));
    await expect(await request(pathname, "GET", undefined, "native", newScope, foreignApp), 403, "PRIVATE_PAIRED_CHART_RESTORE_REQUIRED");
    await expect(await request(pathname + "/history", "GET", undefined, "native", newScope, foreignApp), 403, "PRIVATE_PAIRED_CHART_RESTORE_REQUIRED");
    await expect(await request(pathname + "/receipt", "GET", undefined, "native", newScope, foreignApp, receipt(update.operationId)),
      403, "PRIVATE_PAIRED_CHART_RESTORE_REQUIRED");
    await expect(await request(pathname, "PUT", { ...update, baseVersion: 3 }, "native", newScope, foreignApp),
      403, "PRIVATE_PAIRED_CHART_RESTORE_REQUIRED");
    assert.throws(() => foreign.save({ id: initial.id, ...update, baseVersion: 3 }, undefined, undefined, newScope), ProtectedPairedChartRestoreRequired);
  } finally { foreign.close(); }

  store.close();
  store = new WorkStore(base, { create: false });
  app = createApi(build, store);
  const cold = await expect(await request(pathname), 200);
  assert.deepEqual(cold, store.history(initial.id)[0]);
  await expect(await request("/" + sourceId, "GET", undefined, "public"), 200);
});
