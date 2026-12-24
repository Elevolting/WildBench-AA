import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { createEditableCopy } from "../src/app/builder/chart-library/create-editable-copy";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { originalRelationshipRestoreNotice, projectMatrixToGallery, type MatrixChartRequest } from "../src/shared/charts/matrix-chart-projection";
import { planProtectedRelationshipDocument, serializeProtectedRelationshipDocument } from "../src/shared/charts/protected-relationship-document";
import { apiPrefix } from "../src/shared/import-api";
import { readMatrixFile } from "../src/shared/matrix-document";
import { itemsRoute, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

test("production still refuses the unpublished native relation envelope while original charts and zero-weight legacy copies are unchanged", async t => {
  const temp = mkdtempSync(join(tmpdir(), "m17-unpublished-clean-xy-"));
  const store = new WorkStore(temp);
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; bindLibrary(); store.close(); rmSync(temp, { recursive: true, force: true }); });
  const app = createApi({ buildId: "m17-existing-xy-boundary", version: "test" }, store);
  const library = libraryIdentity(store).id;
  bindLibrary(library);
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname = url.pathname.slice(apiPrefix.length);
    return app.request(url, init);
  };
  const id = "ordinary-native-xy";
  const native: Item = { id, version: 1, body: { id, kind: "chart", document: "\uFEFF" + JSON.stringify({
    kind: "frontier", title: "原生同名 XY", description: "作者说明", source: "合成数据", referenceUrl: "#",
    x: { label: "横轴", format: "number", unit: "ms", better: "lower", reversed: false, scale: "linear" },
    y: { label: "纵轴", format: "number", unit: "分", better: "higher", reversed: false, scale: "linear" },
    points: [{ name: "同名", provider: "合成", series: "甲", x: 0, y: 1 },
      { name: "同名", provider: "合成", series: "乙", x: 1, y: 0 }],
  }, null, 2) + "\n" } };
  store.save({ id, baseVersion: 0, operationId: "ordinary-xy-fixture", body: { ...native.body } });
  const copy = await createEditableCopy({ library, item: native }, () => true);
  const initial = store.get(copy.id)!;
  const plain = initial.body.document;
  assert.equal(typeof plain, "string");
  if (typeof plain !== "string") assert.fail("expected legacy matrix text");
  const matrix = readMatrixFile(plain), x = matrix.columnIds![0], y = matrix.columnIds![1], rows = matrix.rowIds!;
  assert.deepEqual(matrix.weights, [0, 0]);
  assert.deepEqual(store.workReceipt(copy.id, "chart-matrix-" + copy.id.slice(5), "matrix"), { version: 1, acceptedVersion: 1 });

  assert.match(originalRelationshipRestoreNotice, /没有可核验的原图来源/);
  assert.match(originalRelationshipRestoreNotice, /重新明确选择原始坐标/);
  for (const kind of ["scatter", "frontier"]) {
    const unchecked = { kind, columns: [x, y], rows } as MatrixChartRequest;
    assert.throws(() => projectMatrixToGallery(matrix, unchecked), { message: originalRelationshipRestoreNotice });
  }
  assert.deepEqual(projectMatrixToGallery(matrix, { kind: "column", columns: [x], rows }).spec.rows.map(row => row.values), [[0], [1]]);

  const proposed = planProtectedRelationshipDocument({
    gallery: { library, id, version: 1, raw: native.body.document },
    matrixV1: { library, id: copy.id, version: 1, raw: plain, operationId: "chart-matrix-" + copy.id.slice(5) },
    activeMatrix: { library, id: copy.id, version: 1, raw: plain, trashed: false },
    creationSelection: null,
  }, { x, y, rows }, bytes => createHash("sha256").update(bytes).digest("hex"));
  const destination = "synthetic-unpublished-xy-target";
  const body = { id: destination, kind: "chart", document: serializeProtectedRelationshipDocument(proposed) };
  assert.throws(() => readPortable(JSON.stringify({ id: destination, version: 1, body })), /kind/);
  const response = await app.request("http://localhost" + itemsRoute + "/" + destination, {
    method: "PUT", headers: { ...sampleHeaders, "X-WildBench-Library": library, "Content-Type": "application/json" },
    body: JSON.stringify({ baseVersion: 0, operationId: "unpublished-native-xy", body }),
  });
  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), { error: "INVALID" });
  assert.equal(store.get(destination), null);
  assert.deepEqual(store.history(copy.id), [initial]);
  assert.equal(store.get(id)?.body.document, native.body.document);
});
