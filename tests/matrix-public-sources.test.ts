import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { restore, WorkStore } from "../src/backend/work-library/store";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixDraft, type MatrixDraft } from "../src/shared/matrix-document";
import { publishMatrixDocument, recomputePublication } from "../src/shared/matrix-publication-snapshot";
import { buildMatrixPublicationPackage } from "../src/shared/matrix-publication-package";
import { compareMatrixPublications } from "../src/shared/matrix-publication-diff";
import { readPublicMeasurements, type PublicMeasurement } from "../src/shared/matrix-public-sources";
import { normalizeDocument } from "../src/shared/work-items";
import { withoutMeasure, withoutRow } from "../src/app/builder/studio/_matrix/matrix-edits";

function citation(rowId: string, columnId: string, datasetVersion = "v17"): PublicMeasurement {
  return { rowId, columnId, dataset: "合成 OCR", datasetVersion,
    sourceUrl: "https://example.org/measurements/" + datasetVersion + ".json", handEdited: rowId === "max" };
}

function draft(publicMeasurements?: PublicMeasurement[]): MatrixDraft {
  const q = { label: "质量", format: "number", better: "higher", unit: "分", scale: "linear", reversed: false } as const;
  const row = (name: string, values: (number | null)[], hidden = false) =>
    ({ name, provider: "示例", group: "PRIVATE_ONLY", hidden, values });
  return {
    presetId: "custom-saved", sortByWeighted: true, completeOnly: false, weights: [50, 50, 0],
    columnIds: ["q", "t", "unused"], rowIds: ["low", "invisible", "max"], appearance: defaultMatrixAppearance,
    spec: { kind: "matrix", title: "合成评测", source: "PRIVATE_ONLY", referenceUrl: "#", description: "PRIVATE_ONLY",
      measures: [q, { ...q, label: "耗时", unit: "ms", better: "lower" }, { ...q, label: "停用" }],
      rows: [row("同名", [0, null, 5]), row("PRIVATE_ONLY", [4444, 5555, 0], true), row("同名", [90, 100, 2])] },
    ...(publicMeasurements && { publicMeasurements }),
  };
}

const publish = (d: MatrixDraft) => publishMatrixDocument(serializeMatrixDraft(d));
const sha = (body: string) => createHash("sha256").update(body).digest("hex");
function files(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const text = new TextDecoder("utf-8", { fatal: true });
  const entries = new Map<string, string>();
  for (let pos = 0; view.getUint32(pos, true) === 0x04034b50;) {
    const size = view.getUint32(pos + 18, true);
    const nameSize = view.getUint16(pos + 26, true);
    const start = pos + 30 + nameSize;
    entries.set(text.decode(data.subarray(pos + 30, start)), text.decode(data.subarray(start, start + size)));
    pos = start + size;
  }
  return entries;
}

test("explicit public sources follow the stable measured roster, not the draft order, private notes or all cells", () => {
  const low = citation("low", "q");
  const max = citation("max", "q");
  const d = draft([low, citation("invisible", "q", "HIDDEN"), citation("low", "t", "MISSING"),
    citation("max", "unused", "DISABLED"), max]);
  const text = normalizeDocument("matrix", serializeMatrixDraft(d));
  assert.equal(JSON.parse(text).version, 2);
  const snapshot = publishMatrixDocument(text);
  assert.equal(snapshot.schema, 2);
  assert.deepEqual(snapshot.citations, [max, low]);
  assert.equal(snapshot.rows[1].values[0], 0);
  assert.equal(snapshot.rows[1].values[1], null);
  assert.deepEqual(recomputePublication(snapshot), snapshot.rows.map(r => r.weightedScore));
  assert.doesNotMatch(JSON.stringify(snapshot), /PRIVATE_ONLY|HIDDEN|MISSING|DISABLED|invisible/);
  assert.deepEqual(publish({ ...d, completeOnly: true }).citations, [max]);
  assert.deepEqual(publish(draft([citation("invisible", "q")])), publish(draft()));
  assert.deepEqual(publish(withoutRow(d, 0)).citations, [max]);
  assert.deepEqual(publish(withoutMeasure(d, 1)).citations, [max, low]);
  assert.throws(() => recomputePublication({ ...snapshot, citations: [low, max] }));
  assert.throws(() => recomputePublication({ ...snapshot, citations: [max, low, citation("low", "t")] }));
  assert.throws(() => recomputePublication({ ...snapshot, schema: 1 }));
  assert.throws(() => recomputePublication({ ...snapshot, citations: [] }));
});

test("source declaration rejects credentials, local or private paths, ambiguous IDs, missing hand-edit status and unknown fields", () => {
  const c = citation("low", "q");
  const parse = (entries: unknown) => readPublicMeasurements(entries, ["low"], ["q"]);
  for (const sourceUrl of ["file:///home/secret", "http://example.org/x", "https://127.0.0.1/x",
    "https://user:pass@example.org/x", "https://example.org/?key=x", "https://example.org/x#secret",
    "https://internal.example.org/data", "https://dev.example.org/report", "https://repo.local/data",
    "https://example.org/confidential/eval", "https://example.org/private/key", "https://example.org/internal/doc",
    "https://example.org/credentials/key", "https://example.org/%2fhome", "https://example.org/C:/Documents/",
    "https://example.org/../workspace/data", "https://example.org/.env", "https://example.org/Users/foo"]) {
    assert.throws(() => parse([{ ...c, sourceUrl }]), sourceUrl);
  }
  for (const change of [{ rowId: "unknown" }, { columnId: "other" }, { handEdited: null },
    { dataset: "/home/private" }, { datasetVersion: "C:\\path" }, { note: "not public" }]) {
    assert.throws(() => parse([{ ...c, ...change }]));
  }
  assert.throws(() => parse([c, c]));
  assert.throws(() => readMatrixFile(JSON.stringify({ ...draft([c]), version: 1 })));
  assert.deepEqual(parse([c]), [c]);
});

test("schema 6 backup → v2 source publication upgrades only on publish; old immutable record and new archive survive v7 backup", async t => {
  const root = mkdtempSync(join(tmpdir(), "wb-citations-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const id = "fixture";
  const original = new WorkStore(join(root, "legacy"));
  const save = (store: WorkStore, baseVersion: number, measurements?: PublicMeasurement[]) =>
    store.save({ id, baseVersion, operationId: "src-" + baseVersion,
      body: { id, kind: "matrix", document: normalizeDocument("matrix", serializeMatrixDraft(draft(measurements))) } });
  save(original, 0);
  const old = original.publishMatrix(id, 1)!;
  const backup = original.backup();
  original.close();
  assert.equal(old.snapshot.schema, 1);
  assert.equal("citations" in old.snapshot, false);
  assert.equal(readFileSync(backup).readUInt32BE(60), 6);
  const dir = join(root, "after");
  restore(backup, dir);
  const store = new WorkStore(dir);
  t.after(() => store.close());
  const first = citation("max", "q");
  save(store, 1, [first]);
  assert.deepEqual(store.publication(id, 1), old);
  assert.equal(readFileSync(store.backup()).readUInt32BE(60), 6);
  assert.throws(() => store.publishMatrix(id, 1), /VERSION_CONFLICT/);
  assert.equal(readFileSync(store.backup()).readUInt32BE(60), 6);
  const v2 = store.publishMatrix(id, 2)!;
  assert.deepEqual(store.publishMatrix(id, 2), v2);
  assert.deepEqual(v2.snapshot.citations, [first]);
  assert.equal(readFileSync(store.backup()).readUInt32BE(60), 7);
  const second = { ...citation("max", "q", "v18"), handEdited: false };
  save(store, 2, [second]);
  const v3 = store.publishMatrix(id, 3)!;
  assert.deepEqual(v3.snapshot.citations, [second]);
  assert.deepEqual(store.publications(id)?.versions, [3, 2, 1]);
  const diff = compareMatrixPublications({ library: "isolated", ...v2 }, { library: "isolated", ...v3 });
  assert.equal(diff.rows.find(row => row.rowId === "max")?.scoreDelta, null);
  assert.equal(diff.rows.find(row => row.rowId === "low")?.scoreDelta, 0);
  const recovered = join(root, "again");
  restore(store.backup(), recovered);
  const copy = new WorkStore(recovered);
  try {
    for (const record of [old, v2, v3]) {
      const frozen = copy.publication(id, record.version)!;
      assert.deepEqual(frozen, record);
      const result = files(await buildMatrixPublicationPackage({ library: "isolated", ...frozen }));
      const body = result.get("publication.json")!;
      assert.equal(sha(body), record.digest);
      assert.equal(body, JSON.stringify(record.snapshot));
      const sources = JSON.parse(result.get("sources.json")!);
      assert.equal(sources.snapshotSha256, record.digest);
      assert.deepEqual(sources.citations, record.snapshot.citations ?? []);
      assert.equal(sources.citationStatus, record.version === 1 ? "not-frozen-in-snapshot-schema-1" : "frozen-public-measurements");
      assert.doesNotMatch([...result.values()].join(""), /PRIVATE_ONLY|invisible|workspace.sqlite|isolated/);
      if (record.version !== 3) assert.doesNotMatch([...result.values()].join(""), /v18/);
    }
  } finally { copy.close(); }
});
