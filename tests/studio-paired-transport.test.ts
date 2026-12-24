import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { prepareGalleryPairedCopy } from "../src/app/builder/chart-library/create-paired-editable-copy";
import { PairedSaveUnconfirmed, PairedWriteRefused,
  prepareStudioPairedSave, readStudioPairedItem } from "../src/app/builder/studio/_matrix/studio-paired-work";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { planPairedGalleryCreation } from "../src/shared/charts/paired-gallery-copy-proof";
import { readProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { pairedMatrixWorkMode } from "../src/shared/matrix-paired-work";
import { itemsRoute } from "../src/shared/work-items";

test("browser Web Crypto planning matches sync proof, and lost create/edit receipts never cause a second PUT", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-paired-browser-transport-"));
  const store = new WorkStore(join(dir, "work"));
  const priorFetch = globalThis.fetch;
  t.after(() => { bindLibrary(); globalThis.fetch = priorFetch; store.close(); rmSync(dir, { recursive: true, force: true }); });
  const library = libraryIdentity(store).id;
  const id = "chart-browser-synth";
  const native = {
    kind: "paired", title: "合成名称🌙", description: "作者原文", source: "演示", referenceUrl: "#",
    measures: ["旧端", "新端"].map(label => ({ label, unit: "ms", format: "number", better: "lower",
      reversed: true, scale: "linear", comparisonGroup: "同一实测口径" })),
    rows: [
      { name: "同名", provider: "合成", group: "甲组", values: [0, null] },
      { name: "同名", provider: "合成", group: "乙组", values: [8, 0] },
    ],
  };
  const item = { id, version: 1, body: { kind: "chart" as const, id, document: "\uFEFF" + JSON.stringify(native) + "\n" } };
  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const expected = planPairedGalleryCreation(library, { ...item, library, trashed: false }, { left: 0, right: 1 }, [0, 1], hash);
  store.save({ id, body: item.body, baseVersion: 0, operationId: "seed-gallery" });
  const app = createApi({ version: "test", buildId: "paired-transport-fixture" }, store);
  const requests: { path: string; method: string; private: boolean }[] = [];
  let lose = false;
  let holdReceipt = false;
  globalThis.fetch = async (input, init) => {
    const path = String(input).replace(apiPrefix, "");
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    requests.push({ path, method, private: headers.get(intervalMatrixWorkHeader) === pairedMatrixWorkMode });
    if (holdReceipt && path.endsWith("/receipt")) return Response.json({ error: "held-receipt" }, { status: 503 });
    const response = await app.request("http://localhost" + path, init);
    if (lose && method === "PUT") {
      lose = false;
      assert.equal(response.status, 200);
      throw new Error("simulated transport drop after store accepts body's only request");
    }
    return response;
  };
  const puts = () => requests.filter(request => request.method === "PUT");
  bindLibrary(library);
  const create = await prepareGalleryPairedCopy({ library, item, originalIndices: [1, 0] }, () => true);
  assert.equal(create.id, expected.write.id);
  assert.equal(create.operationId, expected.write.operationId);
  assert.equal(requests.length, 0);
  lose = true; holdReceipt = true;
  const first = create.commit(), simultaneous = create.commit();
  assert.equal(first, simultaneous);
  await assert.rejects(first, PairedSaveUnconfirmed);
  assert.equal(puts().length, 1);
  assert.equal(store.history(create.id).length, 1);
  assert.equal(store.get(create.id)?.body.document, expected.write.body.document);
  await assert.rejects(create.commit(), PairedSaveUnconfirmed);
  assert.equal(puts().length, 1);
  holdReceipt = false;
  assert.deepEqual(await create.verify(), { id: create.id, version: 1, headVersion: 1 });

  const studio = await readStudioPairedItem(library, create.id);
  const edited = readProtectedPairedMatrix(studio.body.document);
  edited.draft.spec.rows[0].values[1] = 0;
  edited.draft.spec.rows[1].values[0] = null;
  const update = serializeProtectedPairedMatrix(edited);
  const change = prepareStudioPairedSave(library, studio, update, "edit-browser-paired");
  lose = true; holdReceipt = true;
  await assert.rejects(change.commit(), PairedSaveUnconfirmed);
  assert.equal(puts().length, 2);
  holdReceipt = false;
  const after = await change.verify();
  assert.equal(after.version, 2);
  assert.deepEqual(readProtectedPairedMatrix(after.body.document).draft.spec.rows.map(row => row.values), [[0, 0], [null, 0]]);
  store.save({ id, body: { ...item.body, document: item.body.document.replace('"values":[8,0]', '"values":[9,0]') },
    baseVersion: 1, operationId: "source-genuinely-advanced" });
  assert.deepEqual(await create.verify(), { id: create.id, version: 1, headVersion: 2 });
  assert.equal(puts().length, 2);

  const undo = prepareStudioPairedSave(library, after, studio.body.document, "undo-browser-paired");
  const undid = await undo.commit();
  assert.equal(undid.version, 3);
  assert.equal(undid.body.document, studio.body.document);
  assert.ok(puts().every(request => request.private && request.path === itemsRoute + "/" + create.id));
  assert.equal(puts().length, 3);
  const stale = await prepareGalleryPairedCopy({ library, item, originalIndices: [0] }, () => true);
  await assert.rejects(stale.commit(), PairedWriteRefused);
  assert.equal(puts().length, 3);
  assert.equal(store.get(stale.id), null);
  bindLibrary("different-library");
  await assert.rejects(create.verify(), /原库|工作库/);
  assert.equal(puts().length, 3);
});
