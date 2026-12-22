import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { PairedMatrixPublicationUnsupported, PairedMatrixRestoreRequired,
  restore, WorkStore } from "../src/backend/work-library/store";
import { planPairedGalleryCreation, verifyPairedGalleryInitialHistory } from "../src/shared/charts/paired-gallery-copy-proof";
import { readProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { pairedMatrixWorkMode } from "../src/shared/matrix-paired-work";
import { itemsRoute, normalizeDocument, readPortable } from "../src/shared/work-items";
import { sampleHeaders, type WorkSummary } from "../src/shared/work-library";

test("paired v1 dedicated SQLite lane anchors initial to live raw Gallery bytes, only edits values, and never discloses a restored foreign scope", async t => {
  const root = mkdtempSync(join(tmpdir(), "m17-paired-work-route-"));
  let original: WorkStore | undefined = new WorkStore(join(root, "original"));
  let restored: WorkStore | undefined = undefined;
  t.after(() => { restored?.close(); original?.close(); rmSync(root, { recursive: true, force: true }); });
  const library = libraryIdentity(original).id, sourceId = "paired-route-source", legacyId = "existing-paired-matrix";
  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const build = { version: "test", buildId: "m17-paired-dedicated-production-core" };
  let app = createApi(build, original);
  const oldChart = {
    kind: "paired", title: "合成配对", description: "作者说明", source: "合成提供方", referenceUrl: "#",
    measures: ["左端点", "右端点"].map(label => ({ label, unit: "ms", format: "number", scale: "linear",
      better: "lower", reversed: true, comparisonGroup: "同一实测口径" })),
    rows: [
      { name: "同名", provider: "合成", group: "甲组", sourceObservation: 12, values: [0, null] },
      { name: "同名", provider: "合成", group: "乙组", sourceObservation: 21, values: [1.23456789, 0] },
    ],
  };
  const document = "\uFEFF" + JSON.stringify(oldChart, null, 2) + "\n";
  const sourceBody = { id: sourceId, kind: "chart" as const, document };
  const source = { library, id: sourceId, version: 1, body: sourceBody, trashed: false };
  const plan = planPairedGalleryCreation(library, source, { left: 0, right: 1 }, [1, 0], hash);
  const stalePlan = planPairedGalleryCreation(library, source, { left: 0, right: 1 }, [0], hash);
  const lookalike = planPairedGalleryCreation(library, { ...source, body: { ...sourceBody, document: document.trim() } },
    { left: 0, right: 1 }, [1], hash);
  const id = plan.write.id, initial = plan.write.body.document;
  const originalPair = readProtectedPairedMatrix(initial);
  type Mode = "ordinary" | "paired";
  function request(api: typeof app, joined: string | undefined, path = "", method = "GET", body?: unknown, mode: Mode = "paired",
    extra: Record<string, string> = {}) {
    return api.request("http://localhost" + itemsRoute + path, { method, headers: {
      ...sampleHeaders, ...(joined ? { "X-WildBench-Library": joined } : {}), "Content-Type": "application/json",
      ...(mode === "paired" ? { [intervalMatrixWorkHeader]: pairedMatrixWorkMode } : {}), ...extra,
    }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }
  const put = (target: string, body: unknown, mode: Mode = "paired") => request(app, library, "/" + target, "PUT", body, mode);
  const create = (value: typeof plan) => ({ baseVersion: 0, operationId: value.write.operationId,
    body: value.write.body, pairedSource: value.proof });
  const save = (wire: string, baseVersion: number, operationId: string) => ({ body: { id, kind: "matrix", document: wire }, baseVersion, operationId });
  const receipt = (operationId: string) => ({ "X-WildBench-Operation": operationId });
  const expect = async (response: Response, status: number, error?: string) => {
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    if (error) {
      assert.equal(data.error, error);
      assert.equal(data.current, undefined);
      assert.equal(data.snapshot, undefined);
    }
    return data;
  };

  await expect(await put(sourceId, { body: sourceBody, baseVersion: 0, operationId: "native-source-v1" }, "ordinary"), 200);
  assert.equal(original.get(sourceId)?.body.document, document);
  const legacy = serializeMatrixFile(originalPair.draft);
  await expect(await put(legacyId, { body: { id: legacyId, kind: "matrix", document: legacy }, baseVersion: 0, operationId: "old-v1" }, "ordinary"), 200);
  assert.equal(readMatrixFile(legacy).spec.kind, "paired");
  assert.throws(() => normalizeDocument("matrix", initial), /不是 WildBench 矩阵/);
  assert.throws(() => readPortable(JSON.stringify({ id, version: 1, body: plan.write.body })), /不是 WildBench 矩阵/);
  await expect(await put(lookalike.write.id, create(lookalike)), 409, "PAIRED_MATRIX_SOURCE_CONFLICT");
  assert.equal(original.get(lookalike.write.id), null);
  await expect(await put(id, save(initial, 0, plan.write.operationId)), 409, "PAIRED_MATRIX_SOURCE_CONFLICT");
  await expect(await put(id, create(plan), "ordinary"), 403, "PRIVATE_PAIRED_WORK_REQUIRED");
  await expect(await put(id, { ...create(plan), body: { ...plan.write.body, document: legacy } }), 422, "INVALID");
  const created = await expect(await put(id, create(plan)), 200);
  assert.equal(created.snapshot.body.document, initial);
  assert.deepEqual(original.history(id).map(row => row.version), [1]);
  await expect(await request(app, library, "/" + id, "GET", undefined, "ordinary"), 403, "PRIVATE_PAIRED_WORK_REQUIRED");
  const joinedCatalog = await expect(await request(app, library, "", "GET", undefined, "ordinary"), 200);
  const listed = (joinedCatalog.items as WorkSummary[]).find(row => row.id === id)!;
  assert.deepEqual([listed.title, listed.count, listed.version], ["合成配对", 2, 1]);
  assert.equal(JSON.stringify(listed).includes("privateOrigin"), false);
  const unjoined = await expect(await request(app, undefined, "", "GET", undefined, "ordinary"), 200);
  assert.ok(!(unjoined.items as WorkSummary[]).some(row => row.id === id));

  const laterSource = { ...sourceBody, document: document.replace("1.23456789", "9.876") };
  await expect(await put(sourceId, { body: laterSource, baseVersion: 1, operationId: "native-source-v2" }, "ordinary"), 200);
  await expect(await put(stalePlan.write.id, create(stalePlan)), 409, "PAIRED_MATRIX_SOURCE_CONFLICT");
  await expect(await put(id, create(plan)), 409, "PAIRED_MATRIX_SOURCE_CONFLICT");
  assert.equal(original.get(stalePlan.write.id), null);
  verifyPairedGalleryInitialHistory(library, source, plan.proof, {
    id, version: 1, operationId: plan.write.operationId, body: plan.write.body,
  }, hash);
  const oldReceipt = await expect(await request(app, library, "/" + id + "/receipt", "GET", undefined, "paired",
    receipt(plan.write.operationId)), 200);
  assert.deepEqual(oldReceipt, { version: 1, acceptedVersion: 1 });

  const edit = structuredClone(originalPair);
  edit.draft.spec.rows[0].values[1] = 0;
  edit.draft.spec.rows[1].values[0] = null;
  const update = serializeProtectedPairedMatrix(edit);
  const swapped = structuredClone(originalPair);
  [swapped.privateOrigin.sides.left, swapped.privateOrigin.sides.right] = [swapped.privateOrigin.sides.right, swapped.privateOrigin.sides.left];
  await expect(await put(id, save(serializeProtectedPairedMatrix(swapped), 1, "swap-not-allowed")), 409, "PAIRED_MATRIX_SOURCE_CONFLICT");
  const restyled = structuredClone(originalPair);
  restyled.draft.presentation!.theme = "dark";
  await expect(await put(id, save(serializeProtectedPairedMatrix(restyled), 1, "styles-not-allowed")), 409, "PAIRED_MATRIX_SOURCE_CONFLICT");
  await expect(await put(id, save(update, 1, "edit-paired")), 200);
  assert.deepEqual(readProtectedPairedMatrix(String(original.get(id)?.body.document)).draft.spec.rows.map(row => row.values), [[0, 0], [null, 0]]);
  await expect(await put(id, save(update, 1, "edit-paired")), 409, "PAIRED_MATRIX_SOURCE_CONFLICT");
  assert.deepEqual(await expect(await request(app, library, "/" + id + "/receipt", "GET", undefined, "paired",
    receipt("edit-paired")), 200), { version: 2, acceptedVersion: 2 });
  assert.deepEqual(await expect(await request(app, library, "/" + id + "/receipt", "GET", undefined, "paired",
    receipt(plan.write.operationId)), 200), { version: 2, acceptedVersion: 1 });
  await expect(await request(app, library, "/" + id + "/receipt", "GET", undefined, "ordinary", receipt("edit-paired")), 403,
    "PRIVATE_PAIRED_WORK_REQUIRED");
  await expect(await request(app, library, "/" + id + "/history", "GET", undefined, "ordinary"), 403, "PRIVATE_PAIRED_WORK_REQUIRED");
  const history = await expect(await request(app, library, "/" + id + "/history"), 200);
  assert.deepEqual(history.versions.map((row: { version: number }) => row.version), [2, 1]);
  await expect(await request(app, library, "/" + id + "/publications", "POST", { baseVersion: 2 }), 409, "PRIVATE_PAIRED_PUBLICATION_UNSUPPORTED");
  await expect(await request(app, library, "/" + id + "/publications"), 404, "NOT_FOUND");
  assert.throws(() => original!.publishMatrix(id, 2), PairedMatrixPublicationUnsupported);
  const recovered = await expect(await request(app, library, "/" + id + "/recover", "POST",
    { baseVersion: 2, targetVersion: 1, operationId: "undo-paired" }), 200);
  assert.equal(recovered.snapshot.body.document, initial);

  const backup = original.backup(join(root, "backups")), frozenBackup = readFileSync(backup);
  const target = join(root, "restored");
  restore(backup, target);
  restored = new WorkStore(target, { create: false });
  const restoredLib = libraryIdentity(restored).id;
  assert.notEqual(restoredLib, library);
  const newApp = createApi(build, restored);
  const same = original.history(id);
  assert.deepEqual(restored.history(id), same);
  assert.deepEqual(readFileSync(backup), frozenBackup);
  const foreignCatalog = await expect(await request(newApp, restoredLib, "", "GET", undefined, "ordinary"), 200);
  assert.ok(!(foreignCatalog.items as WorkSummary[]).some(row => row.id === id));
  assert.ok((foreignCatalog.items as WorkSummary[]).some(row => row.id === legacyId));
  await expect(await request(newApp, restoredLib, "/" + id), 403, "PRIVATE_PAIRED_RESTORE_REQUIRED");
  await expect(await request(newApp, restoredLib, "/" + id + "/receipt", "GET", undefined, "paired",
    receipt("edit-paired")), 403, "PRIVATE_PAIRED_RESTORE_REQUIRED");
  await expect(await request(newApp, restoredLib, "/" + id + "/history"), 403, "PRIVATE_PAIRED_RESTORE_REQUIRED");
  await expect(await request(newApp, restoredLib, "/" + id, "PUT", save(update, 3, "foreign-edit")), 403, "PRIVATE_PAIRED_RESTORE_REQUIRED");
  assert.throws(() => restored!.save({ id, ...save(update, 3, "direct-foreign-edit") }, undefined, undefined, restoredLib), PairedMatrixRestoreRequired);
  assert.deepEqual(restored.history(id), same);

  original.close();
  original = new WorkStore(join(root, "original"), { create: false });
  app = createApi(build, original);
  const cold = await expect(await request(app, library, "/" + id), 200);
  assert.deepEqual(cold, same[0]);
  await expect(await request(app, library, "/" + legacyId, "GET", undefined, "ordinary"), 200);
});
