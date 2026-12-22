import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { exportMatrixCsv } from "../src/app/builder/matrix-store";
import { publishedMatrixMarkdown } from "../src/app/builder/studio/_matrix/matrix-publication";
import { importMatrix } from "../src/backend/matrix-import";
import * as catalog from "../src/backend/work-library/catalog";
import * as publication from "../src/backend/work-library/publications";
import type { DatabaseSync, Snapshot } from "../src/backend/work-library/store";
import { defaultMatrixAppearance, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { matrixPublication } from "../src/shared/matrix-scoring";
import { publishMatrixDocument } from "../src/shared/matrix-publication-snapshot";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const presentation = defaultMatrixPresentation("weighted-bar");
function draft(kind: "matrix" | "baseline" | "cumulative", cited = false): MatrixDraft {
  return {
    presetId: "synthetic", rowIds: ["row-a", "row-b"], columnIds: ["col-a"], weights: [50], sortByWeighted: false,
    completeOnly: false, appearance: defaultMatrixAppearance, presentation, artwork: { logos: [], entries: [] },
    spec: {
      kind, title: "真实原值", description: "作者说明保持", source: "合成出处", referenceUrl: "#",
      measures: [{ label: "用时", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: false }],
      rows: [
        { name: "同名", provider: "同厂", group: "组", values: [0] },
        { name: "同名", provider: "同厂", group: "组", values: [null] },
      ],
      ...(kind === "baseline" ? { reference: { label: "零参考线", value: 0 } } : {}),
    },
    ...(cited ? { publicMeasurements: [{ rowId: "row-a", columnId: "col-a", dataset: "公开合成", datasetVersion: "1",
      sourceUrl: "https://example.org/source", handEdited: false }] } : {}),
  };
}

test("native CSV excludes invented summaries, retains reimport weight zero, and Markdown names their source semantics", () => {
  for (const kind of ["baseline", "cumulative"] as const) {
    const data = draft(kind);
    const result = matrixPublication(data, presentation);
    assert.deepEqual(result.effectiveWeights, [0]);
    const csv = exportMatrixCsv(result.previewSpec, data.weights, result.publishedRows);
    assert.doesNotMatch(csv, /加权综合分〔计算结果〕|已测\/计分〔覆盖数〕|0\/0/);
    assert.match(csv, /原值；不含.*或综合分/);
    assert.deepEqual(importMatrix({ rawText: csv }).rows.map(row => row.values[0]), [0, null]);
    assert.deepEqual(importMatrix({ rawText: csv }).weights, [0]);
    const md = publishedMatrixMarkdown(data, presentation);
    assert.doesNotMatch(md, /加权综合分〔计算结果〕/);
    assert.match(md, kind === "baseline" ? /原参考线：零参考线 · 0 · ms/ : /有效观测 1\/2.*小于或等于阈值/);
    assert.match(md, /作者说明保持/);
  }
  const old = draft("matrix");
  const result = matrixPublication(old, defaultMatrixPresentation("table"));
  assert.equal(exportMatrixCsv(result.previewSpec, old.weights, result.publishedRows),
    "\uFEFF模型,厂商,用时〔数值·越低越好·计分·权重 50〕,加权综合分〔计算结果〕,已测/计分〔覆盖数〕\r\n同名,同厂,0,100,1/1\r\n同名,同厂,,,0/1");
});

test("ordinary v1/v2 freeze persists; native new freeze is refused; historical native frozen bytes still verify", () => {
  const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new(path: string) => DatabaseSync };
  const db = new sqlite.DatabaseSync(":memory:");
  try {
    db.exec(`PRAGMA foreign_keys=ON; PRAGMA user_version=5;
      CREATE TABLE revisions(id TEXT, version INTEGER, body TEXT, PRIMARY KEY(id,version)); `+catalog.catalogSchema);
    const insert = db.prepare("INSERT INTO revisions VALUES (?,?,?)");
    function seed(id: string, version: number, data: MatrixDraft): Snapshot {
      const body = { id, kind: "matrix", document: serializeMatrixFile(data) };
      insert.run(id, version, JSON.stringify(body));
      const row = { id, version, body };
      catalog.indexSnapshot(db, row, "2026-12-22T00:00:00.000Z");
      return row;
    }
    const old1 = seed("legacy-v1", 1, draft("matrix"));
    const old2 = seed("legacy-v2", 1, draft("matrix", true));
    const oldNative = seed("native-baseline", 1, draft("baseline"));
    const nativeNow = seed("native-baseline", 2, draft("baseline"));
    const cumulative = seed("native-cumulative", 1, draft("cumulative"));
    const plainOne = publication.save(db, old1.id, 1, () => old1)!;
    const plainTwo = publication.save(db, old2.id, 1, () => old2)!;
    assert.equal(plainOne.snapshot.schema, 1);
    assert.equal(plainTwo.snapshot.schema, 2);
    const read = (row: Record<string, unknown>) => ({ id: String(row.id), version: Number(row.version), body: JSON.parse(String(row.body)) });
    const revisionsBefore = db.prepare("SELECT * FROM revisions ORDER BY id,version").all();
    const catalogBefore = catalog.directory(db);
    const frozenBefore = db.prepare("SELECT * FROM work_publications ORDER BY id,version").all();
    for (const selected of [nativeNow, cumulative]) {
      assert.throws(() => publication.save(db, selected.id, selected.version, () => selected), /不保留原参考线或累计分布口径/);
    }
    assert.deepEqual(db.prepare("SELECT * FROM work_publications ORDER BY id,version").all(), frozenBefore);
    assert.deepEqual(db.prepare("SELECT * FROM revisions ORDER BY id,version").all(), revisionsBefore);
    assert.deepEqual(catalog.directory(db), catalogBefore);
    assert.equal(db.isTransaction, false);

    // Before native statistics support, a versioned native file with positive
    // weights could be frozen as the ordinary score-table projection.
    const oldWire = JSON.stringify(publishMatrixDocument(serializeMatrixFile(draft("matrix"))));
    db.prepare("INSERT INTO work_publications(id,version,digest,publishedAt,body) VALUES (?,?,?,?,?)")
      .run(oldNative.id, 1, sha(oldWire), "2026-12-22T00:00:00.000Z", oldWire);
    publication.verifyPublications(db, read);
    assert.equal(JSON.stringify(publication.read(db, oldNative.id, 1)?.snapshot), oldWire);
    assert.deepEqual(publication.read(db, old1.id, 1), plainOne);
    assert.deepEqual(publication.read(db, old2.id, 1), plainTwo);
    const wrong = { ...draft("baseline"), spec: { ...draft("baseline").spec,
      rows: [{ ...draft("baseline").spec.rows[0], values: [4] }, draft("baseline").spec.rows[1]] } };
    db.prepare("UPDATE revisions SET body=? WHERE id=? AND version=1")
      .run(JSON.stringify({ id: oldNative.id, kind: "matrix", document: serializeMatrixFile(wrong) }), oldNative.id);
    assert.throws(() => publication.verifyPublications(db, read), { code: "INVALID" });
    assert.equal(JSON.stringify(publication.read(db, oldNative.id, 1)?.snapshot), oldWire);
  } finally { db.close(); }
});
