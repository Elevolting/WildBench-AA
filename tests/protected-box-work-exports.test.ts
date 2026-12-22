import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { directory, indexSnapshot, catalogSchema } from "../src/backend/work-library/catalog";
import { restore, WorkStore, type DatabaseSync } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { projectWorkPortableEntry } from "../src/app/builder/studio/work-portable-export";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { readChartWorkDocument } from "../src/shared/charts/chart-work-document";
import { createProtectedBoxDocument, readProtectedBoxDocument, serializeProtectedBoxDocument } from "../src/shared/charts/protected-box-document";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { serializeMatrixFile } from "../src/shared/matrix-document";
import type { BoxChartSpec } from "../src/shared/charts/chart-spec";
import { readPortable, type Item } from "../src/shared/work-items";

const spec: BoxChartSpec = {
  kind: "box", title: "双同名箱线", description: "作者说明原文", source: "作者公开出处", referenceUrl: "#",
  measure: { label: "延迟", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false },
  whiskerPercentiles: [12.5, 85.125],
  rows: [
    { name: "同名", provider: "合成厂", low: -2, q1: -1, median: 0, q3: 3, high: 5 },
    { name: "同名", provider: "合成厂", low: 1, q1: 2, median: 4, q3: 7, high: 9 },
  ],
};
const appearance = { theme: "dark", paletteMode: "provider", labelPosition: "auto", showRegisteredAxisUnits: true } as const;
const tags = ["target-row-first", "target-row-second"];
const source = { library: "private-library-sentinel", id: "private-work-sentinel", version: 7 };
const privateOrigin = {
  source,
  sourceColumns: { low: "private-low", q1: "private-q1", median: "private-median", q3: "private-q3", high: "private-high" },
  rows: [
    { targetRowId: tags[0], sourceRowId: "private-row-a", sourceObservation: 2, group: "合成隐私组甲", publicApi: null },
    { targetRowId: tags[1], sourceRowId: "private-row-b", sourceObservation: 4, group: "合成隐私组乙", publicApi: false },
  ],
};
const wire = { type: "wildbench-protected-box", version: 1, document: {
  spec: { ...spec, rows: spec.rows.map((value, i) => ({ targetRowId: tags[i], value })) }, appearance,
}, privateOrigin };
const id = "chart-target";
const item = (document: string, version = 1) => ({ id, version, body: { id, kind: "chart" as const, document } });
const ordinary = " " + JSON.stringify({ ...spec, libraryAppearance: appearance, existingLegacyExtra: "保留旧便携字节" }) + "\n";
const privateMarkers = [
  "privateOrigin", "sourceColumns", "targetRowId", "sourceRowId", "sourceObservation", "publicApi",
  "wildbench-protected-box", ...tags, source.library, source.id, ...Object.values(privateOrigin.sourceColumns),
  ...privateOrigin.rows.flatMap(row => [row.sourceRowId, row.group]), "outer-private-sentinel",
];
function assertPublic(text: string) {
  for (const marker of privateMarkers) assert.equal(text.includes(marker), false, marker);
}

test("work directory indexes only validated protected visual titles and row counts on real in-memory SQLite", () => {
  const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new(path: string) => DatabaseSync };
  const db = new sqlite.DatabaseSync(":memory:");
  const now = "2026-12-22T00:00:00.000Z";
  try {
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE revisions(id TEXT, version INTEGER, PRIMARY KEY(id,version)); " + catalogSchema);
    const insert = db.prepare("INSERT INTO revisions VALUES (?,?)");
    const valid = serializeProtectedBoxDocument(readProtectedBoxDocument(JSON.stringify(wire)));
    const changed = serializeProtectedBoxDocument(readProtectedBoxDocument(JSON.stringify({
      ...wire, document: { ...wire.document, spec: { ...wire.document.spec, title: "修订后的作者标题",
        rows: [wire.document.spec.rows[1]] } }, privateOrigin: { ...privateOrigin, rows: [privateOrigin.rows[1]] },
    })));
    const invalid = JSON.stringify({ ...wire, title: "outer-private-sentinel", rows: [1, 2, 3],
      privateOrigin: { ...privateOrigin, rows: [] } });
    for (const [id, version, body] of [
      ["protected", 1, { kind: "chart", title: "outer-private-sentinel", document: "\uFEFF" + valid }],
      ["broken", 1, { kind: "chart", title: "outer-private-sentinel", document: invalid }],
      ["legacy", 1, { kind: "chart", title: "旧外层标题", document: ordinary }],
      ["matrix", 1, { kind: "matrix", document: JSON.stringify({ spec: { title: "旧矩阵", rows: [{}] } }) }],
    ] as const) {
      insert.run(id, version);
      indexSnapshot(db, { id, version, body }, now);
    }
    assert.deepEqual(directory(db).map(x => [x.id, x.kind, x.title, x.version, x.count]), [
      ["broken", "chart", "broken", 1, 0], ["legacy", "chart", "旧外层标题", 1, 2],
      ["matrix", "matrix", "旧矩阵", 1, 1], ["protected", "chart", spec.title, 1, 2],
    ]);
    insert.run("protected", 2);
    indexSnapshot(db, { id: "protected", version: 2, body: { kind: "chart", document: changed } }, now);
    assert.deepEqual(directory(db).find(x => x.id === "protected"), {
      id: "protected", title: "修订后的作者标题", kind: "chart", version: 2, updatedAt: now, count: 1, trashed: false, lastOpened: null,
    });
    assertPublic(JSON.stringify(directory(db)));
  } finally { db.close(); }
});

test("ordinary portable and Gallery visual export exclude private identities; old portable bytes stay intact", () => {
  const old = item(ordinary);
  assert.deepEqual(projectWorkPortableEntry(old), { entry: old, visualOnly: false });
  assert.equal(JSON.stringify(projectWorkPortableEntry(old).entry), JSON.stringify(old));
  const protectedBytes = serializeProtectedBoxDocument(readProtectedBoxDocument(JSON.stringify({
    ...wire, document: { ...wire.document, spec: { ...wire.document.spec, rows: [...wire.document.spec.rows].reverse() } },
  })));
  const saved = { ...item(protectedBytes, 3), extra: "outer-private-sentinel",
    body: { ...item(protectedBytes, 3).body, extra: "outer-private-sentinel" } };
  const original = JSON.stringify(saved);
  const result = projectWorkPortableEntry(saved);
  assert.equal(result.visualOnly, true);
  assert.equal(JSON.stringify(saved), original);
  const portable = JSON.stringify(result.entry);
  assertPublic(portable);
  const reopened = readPortable(portable) as Item;
  assert.deepEqual([reopened.id, reopened.version, reopened.body.id, reopened.body.kind], [id, 3, id, "chart"]);
  const gallery = serializeChartDocument(readChartWorkDocument(protectedBytes).visual);
  assertPublic(gallery);
  assert.equal(reopened.body.document, gallery);
  assert.deepEqual(readChartDocument(reopened.body.document), { spec: { ...spec, rows: [...spec.rows].reverse() }, appearance });
  const privateReopened = readProtectedBoxDocument(protectedBytes);
  assert.deepEqual(privateReopened.privateOrigin, privateOrigin);
  assert.deepEqual(privateReopened.document.spec.rows.map(row => row.targetRowId), [...tags].reverse());
  assert.throws(() => projectWorkPortableEntry({ ...item(protectedBytes), id: "different-target" }), /标识/);
  assert.throws(() => projectWorkPortableEntry(item(protectedBytes, 0)), /版本/);
  assert.throws(() => projectWorkPortableEntry(item(JSON.stringify({ ...wire, version: 2 }))));
  assert.throws(() => projectWorkPortableEntry(item(JSON.stringify({ ...spec, privateOrigin }))));
});

test("explicit full library backup restores the exact private chart bytes, history and index into an empty directory", t => {
  const base = mkdtempSync(join(tmpdir(), "m17-private-chart-backup-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const store = new WorkStore(join(base, "live"));
  let backup: string;
  let bytes1: string;
  let bytes2: string;
  let frozenOrigin: ReturnType<typeof readProtectedBoxDocument>["privateOrigin"];
  let originalLibrary: string;
  try {
    originalLibrary = libraryIdentity(store).id;
    const sourceId = "backup-source-matrix";
    const protectedSource = { ...spec, measure: { ...spec.measure, label: "甲".repeat(50) } };
    const draft = editableChartCopy(protectedSource, undefined, (kind, i) => kind + "-backup-" + i).draft;
    assert.ok(draft.rowIds && draft.boxTransfer);
    assert.deepEqual(draft.boxTransfer.sourceMeasure, protectedSource.measure);
    store.save({ id: sourceId, baseVersion: 0, operationId: "synthetic-source-1",
      body: { id: sourceId, kind: "matrix", document: serializeMatrixFile(draft) } });
    const initial = createProtectedBoxDocument(draft, { library: originalLibrary, id: sourceId, version: 1 }, draft.rowIds, appearance);
    frozenOrigin = initial.privateOrigin;
    bytes1 = serializeProtectedBoxDocument(initial);
    const changed = structuredClone(initial);
    changed.document.spec.rows.reverse();
    changed.document.spec.rows[0].value.median = 5;
    bytes2 = serializeProtectedBoxDocument(changed);
    store.save({ id, baseVersion: 0, operationId: "synthetic-private-1", body: item(bytes1).body }, undefined, undefined, originalLibrary);
    store.save({ id, baseVersion: 1, operationId: "synthetic-private-2", body: item(bytes2).body }, undefined, undefined, originalLibrary);
    backup = store.backup(join(base, "backup"));
  } finally { store.close(); }
  const restorePath = join(base, "restored");
  restore(backup, restorePath);
  const reopened = new WorkStore(restorePath, { create: false });
  try {
    assert.notEqual(libraryIdentity(reopened).id, originalLibrary);
    assert.deepEqual(reopened.history(id).map(row => row.version), [2, 1]);
    assert.equal(reopened.get(id)?.body.document, bytes2);
    assert.equal(reopened.history(id).find(row => row.version === 1)?.body.document, bytes1);
    assert.deepEqual(readProtectedBoxDocument(reopened.get(id)!.body.document as string).privateOrigin, frozenOrigin);
    const entry = reopened.directory().find(row => row.id === id);
    assert.deepEqual(entry && [entry.id, entry.title, entry.count, entry.version], [id, spec.title, 2, 2]);
    assertPublic(JSON.stringify(entry));
    assert.equal(JSON.stringify(entry).includes(originalLibrary), false);
  } finally { reopened.close(); }
});
