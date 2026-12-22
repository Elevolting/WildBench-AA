import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { restore, WorkStore } from "../src/backend/work-library/store";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode } from "../src/shared/matrix-interval-work";
import { serializeMatrixFile } from "../src/shared/matrix-document";
import { linkedGalleryTargetInput, linkedGalleryTokens, linkedMatrixWorkMode, makeLinkedMatrixWorkDocument,
  projectPublicLinkedMatrixWork, readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument,
  type LinkedMatrixWorkDocument } from "../src/shared/matrix-linked-work";
import { itemsRoute, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const build = { version: "test", buildId: "m17-linked-private-sqlite" };
const idOfOrigin = "private-linked-origin";
const row = { name: "同名", provider: "同厂" };
const origin = {
  kind: "linked", title: "档位原稿", description: "保留作者原话", source: "合成来源", referenceUrl: "#",
  x: { label: "时延", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
  y: { label: "得分", unit: "分", format: "number", scale: "linear", better: "higher", reversed: false },
  points: [
    { ...row, series: "明示顺序", x: 3, y: 0, samples: 0, order: 0 },
    { ...row, series: "保留原序", x: 3, y: 0 },
    { ...row, series: "明示顺序", x: 3, y: 0, order: -2 },
    { ...row, series: "保留原序", x: 1, y: 0, samples: 0 },
  ],
};
const bytes = "\uFEFF" + JSON.stringify(origin, null, 2) + "\n";
function tokens(document: LinkedMatrixWorkDocument) {
  return linkedGalleryTokens(createHash("sha256").update(linkedGalleryTargetInput(document)).digest("hex"));
}
function api(store: WorkStore) {
  const app = createApi(build, store);
  const library = libraryIdentity(store).id;
  const joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const mode = { ...joined, [intervalMatrixWorkHeader]: linkedMatrixWorkMode };
  function read(id: string, suffix = "", headers: Record<string, string> = mode) {
    return app.request("http://localhost" + itemsRoute + (id ? "/" + id : "") + suffix, { headers });
  }
  function write(id: string, suffix: string, body: unknown, headers: Record<string, string> = mode, method = "POST") {
    return app.request("http://localhost" + itemsRoute + "/" + id + suffix, { method,
      headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }
  function put(id: string, operationId: string, baseVersion: number, document: string,
    headers: Record<string, string> = mode, kind: "chart" | "matrix" = "matrix") {
    return write(id, "", { operationId, baseVersion, body: { id, kind, document } }, headers, "PUT");
  }
  return { library, joined, mode, read, write, put };
}
async function status(response: Response, expected: number, error?: string) {
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body).slice(0, 240));
  if (error) assert.equal(body.error, error);
  return body;
}

test("private linked real WorkStore authenticates active raw whole series, freezes bound rows and restores cold with no public disclosure", async t => {
  const parent = mkdtempSync(join(tmpdir(), "m17-private-linked-sqlite-"));
  const dir = join(parent, "original");
  let store = new WorkStore(dir);
  t.after(() => { store.close(); rmSync(parent, { recursive: true, force: true }); });
  let client = api(store);
  const lib = client.library;
  await status(await client.put(idOfOrigin, "linked-seed", 0, bytes, client.joined, "chart"), 200);
  assert.equal(store.get(idOfOrigin)?.body.document, bytes);
  const plan = await makeLinkedMatrixWorkDocument({ library: lib, id: idOfOrigin, version: 1, raw: bytes }, [3, 1, 2, 0]);
  const initial = writeLinkedMatrixWorkDocument(plan);
  const { id, operationId } = tokens(plan);
  const markers = [idOfOrigin, lib, plan.source.rawSha256, ...plan.draft.rowIds!, ...plan.draft.columnIds!, "originalIndices", "linkage", "sourceObservation"];
  function privateFree(v: unknown) { for (const marker of markers) assert.ok(!JSON.stringify(v).includes(marker), marker); }

  await status(await client.put(id, operationId, 0, initial, client.joined), 403, "PRIVATE_LINKED_WORK_REQUIRED");
  await status(await client.put(id, operationId, 0, initial, { ...sampleHeaders, [intervalMatrixWorkHeader]: linkedMatrixWorkMode }),
    403, "LIBRARY_REQUIRED");
  await status(await client.put(id, operationId, 0, initial, { ...client.joined, [intervalMatrixWorkHeader]: intervalMatrixWorkMode }),
    403, "PRIVATE_LINKED_WORK_REQUIRED");
  assert.equal(store.get(id), null);

  // A well-formed but fabricated subset would change a real line.
  const partial = structuredClone(plan);
  partial.source.originalIndices.splice(2, 1);
  partial.linkage.rows.splice(2, 1);
  partial.draft.rowIds!.splice(2, 1);
  partial.draft.spec.rows.splice(2, 1);
  const partialToken = tokens(partial);
  privateFree(await status(await client.put(partialToken.id, partialToken.operationId, 0, writeLinkedMatrixWorkDocument(partial)),
    409, "LINKED_MATRIX_SOURCE_CONFLICT"));
  assert.equal(store.get(partialToken.id), null);

  const altered = structuredClone(plan);
  altered.draft.spec.rows[0].values[0] = 99; // Legal later, never as initial proof.
  privateFree(await status(await client.put(id, operationId, 0, writeLinkedMatrixWorkDocument(altered)),
    409, "LINKED_MATRIX_SOURCE_CONFLICT"));
  const wrongDigest = structuredClone(plan);
  wrongDigest.source.rawSha256 = "0".repeat(64);
  const wrongToken = tokens(wrongDigest);
  privateFree(await status(await client.put(wrongToken.id, wrongToken.operationId, 0, writeLinkedMatrixWorkDocument(wrongDigest)),
    409, "LINKED_MATRIX_SOURCE_CONFLICT"));
  await status(await client.put(id + "-fake", operationId, 0, initial), 409, "LINKED_MATRIX_SOURCE_CONFLICT");
  const absent = structuredClone(plan);
  absent.source.id += "-absent";
  const absentToken = tokens(absent);
  await status(await client.put(absentToken.id, absentToken.operationId, 0, writeLinkedMatrixWorkDocument(absent)),
    409, "LINKED_MATRIX_SOURCE_CONFLICT");
  assert.equal(store.get(id), null);

  const created = await status(await client.put(id, operationId, 0, initial), 200);
  assert.equal(created.snapshot.body.document, initial);
  assert.equal(created.replayed, false);
  const summary = (await status(await client.read("", "", sampleHeaders), 200)).items.find((x: { id: string }) => x.id === id);
  assert.deepEqual([summary.title, summary.count, summary.version, summary.kind], [origin.title, 4, 1, "matrix"]);
  privateFree(summary);
  assert.throws(() => readPortable(JSON.stringify(created.snapshot)), /不是 WildBench 矩阵作品/);
  privateFree(await status(await client.read(id, "/publications", client.joined), 404));
  privateFree(await status(await client.read(id, "/publications/1", client.joined), 404));
  privateFree(await status(await client.read(id, "/publications/1/reviews", client.joined), 404));
  privateFree(await status(await client.write(id, "/publications", { baseVersion: 1 }), 409, "PRIVATE_LINKED_PUBLICATION_UNSUPPORTED"));

  for (const suffix of ["", "/history", "/history/1/compare/1", "/receipt"]) {
    const headers = { ...client.joined, "X-WildBench-Head-Version": "1", "X-WildBench-Operation": operationId };
    privateFree(await status(await client.read(id, suffix, headers), 403, "PRIVATE_LINKED_WORK_REQUIRED"));
  }
  privateFree(await status(await client.read(id, "/history/1/compare/1", { ...client.mode, "X-WildBench-Head-Version": "1" }),
    409, "PRIVATE_LINKED_COMPARISON_UNSUPPORTED"));
  const receiptHeaders = { ...client.mode, "X-WildBench-Operation": operationId };
  assert.deepEqual(await status(await client.read(id, "/receipt", receiptHeaders), 200), { version: 1, acceptedVersion: 1 });

  // An old ordinary work cannot implicitly become protected.
  const flat = serializeMatrixFile(plan.draft);
  const ordinaryId = "ordinary-matrix-never-upgrade";
  await status(await client.put(ordinaryId, "ordinary-seed", 0, flat, client.joined), 200);
  privateFree(await status(await client.put(ordinaryId, "ordinary-upgrade", 1, initial), 409, "LINKED_MATRIX_SOURCE_CONFLICT"));
  assert.equal(store.get(ordinaryId)?.version, 1);
  privateFree(await status(await client.put(id, "linked-downgrade", 1, flat), 409, "LINKED_MATRIX_SOURCE_CONFLICT"));

  for (const [slot, changed] of [[2, null], [3, 2]] as const) {
    const fix = structuredClone(plan);
    fix.draft.spec.rows[0].values[slot] = changed;
    privateFree(await status(await client.put(id, "not-linked-edit-" + slot, 1, writeLinkedMatrixWorkDocument(fix)),
      409, "LINKED_MATRIX_SOURCE_CONFLICT"));
  }
  const newAxis = structuredClone(plan);
  newAxis.linkage.x = { ...newAxis.linkage.x, unit: "s" };
  newAxis.draft.spec.measures[0] = { ...newAxis.draft.spec.measures[0], unit: "s" };
  await status(await client.put(id, "wrong-linked-unit", 1, writeLinkedMatrixWorkDocument(newAxis)), 409, "LINKED_MATRIX_SOURCE_CONFLICT");
  assert.equal(store.get(id)?.version, 1);

  const edited = structuredClone(plan);
  edited.draft.spec.rows[2].values[0] = 4; // Same name and initially same X/Y as row 1: stable row alone decides.
  const slots = [3, 2, 1, 0];
  edited.draft.rowIds!.reverse();
  edited.draft.spec.rows.reverse();
  edited.draft.columnIds = slots.map(i => edited.draft.columnIds![i]);
  edited.draft.spec.measures = slots.map(i => edited.draft.spec.measures[i]);
  edited.draft.spec.rows = edited.draft.spec.rows.map(r => ({ ...r, values: slots.map(i => r.values[i]) }));
  const updated = writeLinkedMatrixWorkDocument(edited);
  assert.equal((await status(await client.put(id, "linked-edit", 1, updated), 200)).snapshot.version, 2);
  assert.deepEqual(projectPublicLinkedMatrixWork(readLinkedMatrixWorkDocument(updated)).points.map(p => [p.x, p.y, p.samples, p.order]),
    [[3, 0, 0, 0], [3, 0, undefined, undefined], [4, 0, undefined, -2], [1, 0, 0, undefined]]);
  assert.deepEqual(await status(await client.put(id, "linked-conflict", 1, updated), 409), { error: "VERSION_CONFLICT" });
  assert.deepEqual(await status(await client.put(id, "linked-edit", 1, initial), 409), { error: "OPERATION_CONFLICT" });

  // Change the active source after the copy. A claimed fresh selection pinned
  // to the previous head must fail, but exact read-only replay must still work.
  await status(await client.put(idOfOrigin, "linked-source-changed", 1, bytes + " ", client.joined, "chart"), 200);
  const stale = await makeLinkedMatrixWorkDocument({ library: lib, id: idOfOrigin, version: 1, raw: bytes }, [1, 3]);
  const staleToken = tokens(stale);
  await status(await client.put(staleToken.id, staleToken.operationId, 0, writeLinkedMatrixWorkDocument(stale)),
    409, "LINKED_MATRIX_SOURCE_CONFLICT");
  assert.equal(store.get(staleToken.id), null);
  const exact = await status(await client.put(id, operationId, 0, initial), 200);
  assert.equal(exact.replayed, true);
  assert.equal(exact.snapshot.version, 1);
  assert.deepEqual(await status(await client.read(id, "/receipt", receiptHeaders), 200), { version: 2, acceptedVersion: 1 });

  await status(await client.write(id, "/recover", { baseVersion: 2, targetVersion: 1, operationId: "linked-undo" }, client.joined),
    403, "PRIVATE_LINKED_WORK_REQUIRED");
  const undone = await status(await client.write(id, "/recover", { baseVersion: 2, targetVersion: 1, operationId: "linked-undo" }), 200);
  assert.equal(undone.snapshot.version, 3);
  assert.equal(undone.snapshot.body.document, initial);
  store.close();
  store = new WorkStore(dir, { create: false });
  client = api(store);
  assert.equal(client.library, lib);
  assert.equal((await status(await client.read(id), 200) as Item).body.document, initial);
  assert.deepEqual((await status(await client.read(id, "/history"), 200)).versions.map((v: { version: number }) => v.version), [3, 2, 1]);
  assert.equal(store.get(idOfOrigin)?.body.document, bytes + " ");

  // The real backup carries bytes, not membership or a new lineage grant.
  const backup = store.backup();
  const copy = join(parent, "not-the-original-library");
  restore(backup, copy);
  const other = new WorkStore(copy, { create: false });
  try {
    const cross = api(other);
    assert.notEqual(cross.library, lib);
    assert.equal(other.get(id)?.body.document, initial);
    for (const suffix of ["", "/history", "/receipt"]) {
      const res = await cross.read(id, suffix, { ...cross.mode, "X-WildBench-Operation": operationId });
      const body = await status(res, 403, "PRIVATE_LINKED_RESTORE_REQUIRED");
      privateFree(body);
    }
    await status(await cross.read(id, "", client.mode), 409, "LIBRARY_CHANGED");
    await status(await cross.put(id, operationId, 0, initial), 403, "PRIVATE_LINKED_RESTORE_REQUIRED");
    await status(await cross.write(id, "/trash", { baseVersion: 3, trashed: true }), 403, "PRIVATE_LINKED_RESTORE_REQUIRED");
    assert.equal(other.get(id)?.version, 3);
  } finally { other.close(); }
});
