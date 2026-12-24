import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { preparePairedPlan } from "../src/shared/charts/paired-plan";
import { pairedGallerySteps, planPairedGalleryCreation, readPairedGallerySource, verifyPairedGalleryCreation,
  verifyPairedGalleryInitialHistory } from "../src/shared/charts/paired-gallery-copy-proof";
import { readProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";
import { serializeMatrixFile } from "../src/shared/matrix-document";

const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const columns = { left: 0, right: 1 };
const library = "paired-source-private-lib";
const raw = {
  kind: "paired", title: "原配对🌙", description: "作者说明", source: "合成出处", referenceUrl: "#",
  measures: ["左原测", "右原测"].map(label => ({ label, format: "number", unit: "ms", scale: "linear",
    better: "lower", reversed: true, comparisonGroup: "同一标准同一测试范围" })),
  rows: [
    { name: "同名", provider: "同厂", group: "固定组", values: [0, null] },
    { name: "同名", provider: "同厂", group: "固定组", values: [1.123456789, 0] },
  ],
};
const source = {
  library, id: "raw-gallery-pair", version: 4, trashed: false,
  body: { id: "raw-gallery-pair", kind: "chart", document: "\uFEFF" + JSON.stringify(raw, null, 2) + "\n" },
};
const draft = (indices: number[]) => planPairedGalleryCreation(library, source, columns, indices, hash);

test("browser and transaction produce identical bound pair copies with one digest per input", async () => {
  const seen = new Set<string>();
  const planned = planPairedGalleryCreation(library, source, columns, [1, 0], bytes => {
    const value = hash(bytes);
    assert.ok(!seen.has(value));
    seen.add(value);
    return value;
  });
  assert.equal(seen.size, 3);
  const prepared = await preparePairedPlan(pairedGallerySteps(library, source, columns, [1, 0]), () => {});
  assert.deepEqual(prepared, planned);
  let current = true;
  const interrupted = preparePairedPlan(pairedGallerySteps(library, source, columns, [1, 0]), () => {
    if (!current) throw new Error("selection changed");
  });
  current = false;
  await assert.rejects(interrupted, /selection changed/);
});

test("initial paired selection binds exact UTF-8, original stable sides and indices; affirmative retries resolve identical IDs", () => {
  const { proof, write } = draft([1, 0]);
  assert.deepEqual(draft([0, 1]), { proof, write });
  assert.deepEqual(proof.indices, [0, 1]);
  assert.equal(proof.sourceSha256, hash(Buffer.from(source.body.document, "utf8")));
  assert.match(write.id, /^work-[0-9a-f]{64}$/);
  assert.match(write.operationId, /^gallery-paired-v1-[0-9a-f]{64}$/);
  assert.deepEqual(verifyPairedGalleryCreation(library, source, proof, write, hash), write);
  const inner = readProtectedPairedMatrix(write.body.document);
  assert.deepEqual(inner.draft.spec.rows.map(row => row.values), [[0, null], [1.123456789, 0]]);
  assert.deepEqual(inner.privateOrigin.rows.map(row => row.sourceIndex), [0, 1]);
  assert.deepEqual([inner.privateOrigin.sides.left.measure.label, inner.privateOrigin.sides.right.measure.label], ["左原测", "右原测"]);
  assert.notEqual(inner.privateOrigin.sides.left.columnId, inner.privateOrigin.sides.right.columnId);
  assert.notEqual(draft([0]).write.id, draft([1]).write.id);
  assert.notEqual(draft([0]).write.operationId, draft([1]).write.operationId);
  assert.notEqual(readProtectedPairedMatrix(draft([0]).write.body.document).draft.rowIds?.[0],
    readProtectedPairedMatrix(draft([1]).write.body.document).draft.rowIds?.[0]);
});

test("creation rejects semantic-equal changed bytes, advanced or inactive source and forged target/origins", () => {
  const { proof, write } = draft([1]);
  for (const invalidSource of [
    { ...source, body: { ...source.body, document: source.body.document.trim() } },
    { ...source, body: { ...source.body, document: source.body.document + " " } },
    { ...source, version: 5 },
    { ...source, trashed: true },
    { ...source, library: "other-library" },
  ]) assert.throws(() => verifyPairedGalleryCreation(library, invalidSource, proof, write, hash));
  assert.throws(() => draft([0, 0]), /不重复/);
  assert.throws(() => readPairedGallerySource({ ...proof, columns: { left: 1, right: 0 } }), /完整左右端/);
  assert.throws(() => readPairedGallerySource({ ...proof, columns: { left: 0 } }), /字段/);
  assert.throws(() => readPairedGallerySource({ ...proof, indices: [1, 0] }), /原图顺序/);
  assert.throws(() => readPairedGallerySource({ ...proof, indices: [-0] }), /不重复/);
  const otherWire = draft([0]).write.body.document;
  assert.throws(() => verifyPairedGalleryCreation(library, source, proof, {
    ...write, body: { ...write.body, document: otherWire },
  }, hash), /不完全一致/);
  for (const document of [source.body.document, serializeMatrixFile(readProtectedPairedMatrix(write.body.document).draft)]) {
    assert.throws(() => verifyPairedGalleryCreation(library, source, proof, { ...write, body: { ...write.body, document } }, hash), /不完全一致/);
  }
  const changed = readProtectedPairedMatrix(write.body.document);
  changed.privateOrigin.source.version++;
  assert.throws(() => verifyPairedGalleryCreation(library, source, proof, {
    ...write, body: { ...write.body, document: serializeProtectedPairedMatrix(changed) },
  }, hash), /不完全一致/);
  const swapped = readProtectedPairedMatrix(write.body.document);
  [swapped.privateOrigin.sides.left, swapped.privateOrigin.sides.right] = [swapped.privateOrigin.sides.right, swapped.privateOrigin.sides.left];
  assert.throws(() => verifyPairedGalleryCreation(library, source, proof, {
    ...write, body: { ...write.body, document: serializeProtectedPairedMatrix(swapped) },
  }, hash), /不完全一致/);
  const unknown = { ...raw, unrecognized: "不能擦除" };
  assert.throws(() => planPairedGalleryCreation(library, {
    ...source, body: { ...source.body, document: JSON.stringify(unknown) },
  }, columns, [0], hash), /未知字段/);
  assert.throws(() => planPairedGalleryCreation(library, {
    ...source, body: { ...source.body, document: source.body.document.replace("原配对🌙", "孤立字元\uD800") },
  }, columns, [0], hash), /UTF-8/);
});

test("historical v1 proof uses archived exact source v and rejects both newer heads and edited targets", () => {
  const { proof, write } = draft([0, 1]);
  const targetV1 = { id: write.id, operationId: write.operationId, version: 1 as const, body: write.body };
  const newer = { ...source, version: 5, body: {
    ...source.body, document: source.body.document.replace("1.123456789", "3.5"),
  } };
  assert.throws(() => verifyPairedGalleryCreation(library, newer, proof, write, hash), /版本.*正文/);
  assert.throws(() => verifyPairedGalleryInitialHistory(library, newer, proof, targetV1, hash), /版本.*正文/);
  assert.doesNotThrow(() => verifyPairedGalleryInitialHistory(library, source, proof, targetV1, hash));
  const changed = readProtectedPairedMatrix(write.body.document);
  changed.draft.spec.rows[0].values[0] = 9;
  assert.throws(() => verifyPairedGalleryInitialHistory(library, source, proof,
    { ...targetV1, body: { ...targetV1.body, document: serializeProtectedPairedMatrix(changed) } }, hash), /不完全一致/);
  const asyncHash = (async (bytes: Uint8Array) => hash(bytes)) as unknown as typeof hash;
  assert.throws(() => planPairedGalleryCreation(library, source, columns, [0], asyncHash), /同步/);
});
