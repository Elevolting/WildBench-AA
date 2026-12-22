import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { planProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";
import { readProtectedPairedDocument, serializeProtectedPairedDocument, verifyNewProtectedPairedChartSync }
  from "../src/shared/charts/protected-paired-document";
import type { Item } from "../src/shared/work-items";
import { NativePairedRefused, NativePairedUnconfirmed, prepareNativePairedCopy, prepareNativePairedEdit, type NativePairedPorts }
  from "../src/app/builder/studio/_matrix/studio-paired-native-actions";

const library = "synth-original-library";
const original = { library, id: "native-original-gallery", version: 4 };
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const selection = { left: "column-0", right: "column-1", rows: ["row-1", "row-0"] };
function fixture() {
  const doc = planProtectedPairedMatrix(JSON.stringify({
    kind: "paired", title: "同名配对", description: "作者说明", source: "公开出处", referenceUrl: "#",
    measures: ["前", "后"].map(label => ({
      label, unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true, comparisonGroup: "同一实测口径",
    })),
    rows: [
      { name: "同名", provider: "合成", group: "甲", values: [0, null] },
      { name: "同名", provider: "合成", group: "乙", values: [2, 0] },
    ],
  }), original, [0, 1], (kind, index) => kind + "-" + index);
  const id = "private-source-matrix";
  return { id, version: 4, body: { id, kind: "matrix", document: serializeProtectedPairedMatrix(doc) } } as const;
}

function ports() {
  let lib: string | null = library, visible = true, lostAck = true;
  let source: Item = fixture();
  let target: Item | undefined;
  const receipts = new Map<string, number>();
  const hits = { get: 0, receipt: 0, put: 0, directory: 0 };
  const io: NativePairedPorts = {
    currentLibrary: () => lib,
    directory: async () => {
      hits.directory++;
      return [{ id: source.id, version: source.version, kind: "matrix", trashed: false },
        ...(target ? [{ id: target.id, version: target.version, kind: "chart", trashed: false }] : [])];
    },
    readMatrix: async () => { hits.get++; return structuredClone(source); },
    readChart: async () => { hits.get++; assert.ok(target); return structuredClone(target); },
    receipt: async (_, id, op) => {
      hits.receipt++;
      return visible && receipts.has(op) && id === target?.id ? { acceptedVersion: receipts.get(op)!, version: target.version } : null;
    },
    submit: async (_, write) => {
      hits.put++;
      if (write.baseVersion === 0) {
        verifyNewProtectedPairedChartSync(library, { ...source, library, trashed: false }, write, sha);
        assert.equal(target, undefined); // stub injects the real pure transaction proof, not actual SQLite
      } else assert.equal(write.baseVersion, target?.version);
      target = { ...write, version: write.baseVersion + 1 };
      receipts.set(write.operationId, target.version);
      if (lostAck) throw new Error("synthetic lost acknowledgement after the write");
    },
    digestExactText: async text => sha(new TextEncoder().encode(text)),
  };
  return { io, hits, matrix: () => source, chart: () => target!, show: (show: boolean) => { visible = show; },
    setLibrary: (next: string | null) => { lib = next; }, setSource: (next: Item) => { source = next; },
    setAcknowledgement: (healthy: boolean) => { lostAck = !healthy; } };
}

test("native copy has no prepare write, commits once, and only reads to prove a lost receipt even after the original advances", async () => {
  const f = ports();
  const attempt = await prepareNativePairedCopy({ library, item: f.matrix(), ...selection }, f.io, () => true);
  assert.equal(f.hits.put, 0);
  f.show(false);
  const once = attempt.commit(), again = attempt.commit();
  assert.equal(again, once);
  await assert.rejects(once, NativePairedUnconfirmed);
  assert.equal(f.hits.put, 1);
  assert.equal(f.chart().version, 1);
  const cold = readProtectedPairedDocument(f.chart().body.document);
  assert.deepEqual(cold.document.spec.rows.map(({ value }) => [value.group, value.values]), [["甲", [0, null]], ["乙", [2, 0]]]);
  f.setSource({ ...f.matrix(), version: 5 });
  f.show(true);
  assert.deepEqual(await attempt.verify(), { id: attempt.id, version: 1, headVersion: 1 });
  assert.equal(f.hits.put, 1);
  const repeated = await prepareNativePairedCopy({ library, item: fixture(), ...selection }, f.io, () => true);
  assert.deepEqual(await repeated.commit(), { id: attempt.id, version: 1, headVersion: 1 });
  assert.equal(f.hits.put, 1);
});

test("native copy rejects swapped sides, empty selection, stale exact bytes, and a switch to a different library", async () => {
  const f = ports();
  await assert.rejects(prepareNativePairedCopy({ library, item: f.matrix(), ...selection,
    left: selection.right, right: selection.left }, f.io, () => true), /原左右端/);
  await assert.rejects(prepareNativePairedCopy({ library, item: f.matrix(), ...selection, rows: [] }, f.io, () => true), /稳定配对来源行/);
  const attempt = await prepareNativePairedCopy({ library, item: f.matrix(), ...selection }, f.io, () => true);
  f.setSource({ ...f.matrix(), body: { ...f.matrix().body, document: " " + f.matrix().body.document } });
  await assert.rejects(attempt.commit(), NativePairedRefused);
  assert.equal(f.hits.put, 0);
  f.setLibrary("other-library");
  await assert.rejects(prepareNativePairedCopy({ library, item: fixture(), ...selection }, f.io, () => true), NativePairedRefused);
  assert.equal(f.hits.put, 0);
});

test("native edit and undo preserve the first same-name row and exact origin; no-op and unknown receipt never send extra writes", async () => {
  const f = ports();
  const paired = await prepareNativePairedCopy({ library, item: f.matrix(), ...selection }, f.io, () => true);
  await paired.commit();
  const first = f.chart();
  const noop = prepareNativePairedEdit(library, first, first.body.document, "synthetic-noop", f.io, () => true);
  assert.equal((await noop.commit()).version, 1);
  assert.equal(f.hits.put, 1);
  const changed = readProtectedPairedDocument(first.body.document);
  changed.document.spec.rows[1].value.values[1] = null;
  const next = serializeProtectedPairedDocument(changed);
  f.show(false);
  const edit = prepareNativePairedEdit(library, first, next, "synthetic-edit", f.io, () => true);
  assert.equal(edit.commit(), edit.commit());
  await assert.rejects(edit.commit(), NativePairedUnconfirmed);
  assert.equal(f.hits.put, 2);
  f.show(true);
  const second = await edit.verify();
  assert.equal(second.version, 2);
  assert.equal(second.body.document, next);
  const established = readProtectedPairedDocument(second.body.document);
  assert.deepEqual(established.document.spec.rows.map(row => row.value.values), [[0, null], [2, null]]);
  f.setAcknowledgement(true);
  const undo = prepareNativePairedEdit(library, second, first.body.document, "synthetic-undo", f.io, () => true);
  const third = await undo.commit();
  assert.equal(third.version, 3);
  assert.equal(third.body.document, first.body.document);
  assert.equal(f.hits.put, 3);
});
