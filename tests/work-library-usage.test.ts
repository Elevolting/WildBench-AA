import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { createApi } from "../src/backend/api";
import { WorkStore, restore, type DatabaseSync } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { defaultMatrixAppearance, serializeMatrixDraft } from "../src/shared/matrix-document";
import { readLibraryUsage, type LibraryUsage } from "../src/shared/library-usage";
import { sampleHeaders, workRoute } from "../src/shared/work-library";

const usageRoute = workRoute + "/internal/usage";
function picture(color: string) {
  const raw = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="' + color + '"/></svg>');
  return { raw, logo: "data:image/svg+xml;base64," + raw.toString("base64") };
}
function matrix(id: string, logo: string, score: number) {
  return { id, kind: "matrix", document: serializeMatrixDraft({
    presetId: "custom-saved", weights: [50], sortByWeighted: true, appearance: defaultMatrixAppearance,
    rowIds: ["r"], columnIds: ["q"],
    artwork: { logos: [logo, logo], entries: [{ name: "A", provider: "Lab", color: "#113399", logo: 0 }] },
    spec: { kind: "matrix", title: "PRIVATE_TITLE", source: "PRIVATE_SOURCE", description: "private", referenceUrl: "#",
      measures: [{ label: "质量", unit: "分", format: "number", scale: "linear", reversed: false, better: "higher" }],
      rows: [{ name: "A", provider: "Lab", group: "private", values: [score] }] },
  }) };
}
function digest(buffer: Uint8Array) { return createHash("sha256").update(buffer).digest("hex"); }

test("usage is joined-only, read-only on format 5, and distinguishes logical pages from file allocation", async t => {
  const dir = mkdtempSync(join(tmpdir(), "wb-usage-fresh-"));
  const store = new WorkStore(dir);
  t.after(() => { store.close(); if (!process.env.WB_KEEP_TEST_DATA) rmSync(dir, { recursive: true, force: true }); });
  const app = createApi({ version: "test", buildId: "usage" }, store);
  const library = libraryIdentity(store).id;
  const file = join(dir, "workspace.sqlite");
  const bytes = readFileSync(file);
  const headers = { ...sampleHeaders, "X-WildBench-Library": library };
  assert.equal(bytes.readUInt32BE(60), 5);
  assert.equal((await app.request(usageRoute, { headers: sampleHeaders })).status, 403);
  assert.equal((await app.request(usageRoute, { headers: { ...headers, "X-WildBench-Library": "different" } })).status, 409);
  assert.equal((await app.request(usageRoute + "?format=raw", { headers })).status, 400);
  assert.equal((await app.request(usageRoute, { headers: { ...headers, origin: "https://example.org" } })).status, 403);
  const response = await app.request(usageRoute, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const report = await response.json() as { library: string; usage: LibraryUsage };
  assert.equal(report.library, library);
  const u = readLibraryUsage(report.usage);
  assert.deepEqual(u, store.libraryUsage());
  assert.equal(u.pageCount * u.pageSize, u.databaseBytes);
  assert.equal(u.fileBytes, statSync(file).size);
  if (u.allocatedBytes !== null) assert.equal(u.allocatedBytes, statSync(file).blocks * 512);
  assert.deepEqual([u.works, u.references, u.publications, u.uniqueImages, u.historyOnlyBytes, u.repeatedRawBytes], [0, 0, 0, 0, 0, 0]);
  assert.throws(() => readLibraryUsage({ ...u, historyOnlyImages: 2 }));
  assert.throws(() => readLibraryUsage({ ...u, freePageBytes: u.databaseBytes + 1 }));
  assert.throws(() => readLibraryUsage({ ...u, allocatedBytes: -1 }));
  assert.deepEqual(bytes, readFileSync(file));
});

test("a sole historical reference, reused and recycled assets survive backup alongside the old publication and latest draft", async t => {
  const root = mkdtempSync(join(tmpdir(), "wb-usage-mixed-"));
  const source = join(root, "source");
  const file = join(source, "workspace.sqlite");
  const store = new WorkStore(source);
  t.after(() => { store.close(); if (!process.env.WB_KEEP_TEST_DATA) rmSync(root, { recursive: true, force: true }); });
  const app = createApi({ version: "test", buildId: "usage" }, store);
  const headers = { ...sampleHeaders, "X-WildBench-Library": libraryIdentity(store).id };
  const old = picture("#4488aa"), active = picture("tomato"), recycled = picture("gold");
  const draft = matrix("one", old.logo, 92);
  const newer = matrix("one", active.logo, 0);
  store.save({ id: "one", operationId: "a1", baseVersion: 0, body: draft });
  const pinned = store.publishMatrix("one", 1)!;
  store.save({ id: "one", operationId: "a2", baseVersion: 1, body: newer });
  store.save({ id: "two", operationId: "b1", baseVersion: 0, body: matrix("two", active.logo, 91) });
  store.save({ id: "trash", operationId: "c1", baseVersion: 0,
    body: { id: "trash", kind: "asset", document: JSON.stringify({ name: "PRIVATE_ICON", color: "#999999", logo: recycled.logo }) } });
  store.trash("trash", 1, true);
  store.save({ id: "rank", operationId: "d1", baseVersion: 0,
    body: { id: "rank", updatedAt: "2026-12-14T05:00:00.000Z", customColors: {},
      dataset: { title: "PRIVATE_RANKING", metric: "分", source: "sample", sourceUrl: "#",
        models: [{ name: "A", rowId: "stable", provider: "Lab", score: 0, cost: null, publicApi: null }] } } });
  const ranking = store.publishRanking("rank", 1, false);
  const before = digest(readFileSync(file));
  const response = await app.request(usageRoute, { headers });
  assert.equal(response.status, 200);
  const report = await response.json() as { library: string; usage: LibraryUsage };
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE|data:image|sqlite|\.svg|source\/|workspace|#4488aa|tomato|gold/);
  assert.equal(JSON.stringify(report).includes(digest(old.raw)), false);
  const u = readLibraryUsage(report.usage);
  assert.deepEqual([u.works, u.trashed, u.revisions, u.publications], [4, 1, 6, 2]);
  assert.deepEqual([u.uniqueImages, u.references, u.duplicateImages, u.repeatReferences], [3, 5, 2, 2]);
  assert.deepEqual([u.activeImages, u.trashOnlyImages, u.historyOnlyImages, u.unreferencedImages], [1, 1, 1, 0]);
  assert.deepEqual([u.historyReferences, u.publicationReferences, u.historyOnlyBytes], [2, 1, old.raw.length]);
  assert.equal(u.rawBytes, old.raw.length + active.raw.length + recycled.raw.length);
  assert.equal(u.repeatedRawBytes, active.raw.length + recycled.raw.length);
  assert.equal(store.assetStats().references, u.references);
  assert.equal(store.assetStats().rawBytes, u.rawBytes);
  // Read-only mirror of the existing retention predicate. No cleanup command
  // or simulated "space saved" write is needed to check the last reference.
  const sqlite = process.getBuiltinModule("node:sqlite") as {
    DatabaseSync: new (path: string, options: { readOnly: boolean }) => DatabaseSync;
  };
  const read = new sqlite.DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(read.prepare("SELECT count(*) AS n FROM work_images WHERE hash NOT IN (SELECT hash FROM work_image_refs)").get()?.n, 0);
    assert.equal(read.prepare("SELECT count(*) AS n FROM work_image_refs WHERE hash=? AND id='one' AND version=1").get(digest(old.raw))?.n, 1);
    assert.equal(read.prepare("PRAGMA user_version").get()?.user_version, 8);
  } finally { read.close(); }
  assert.equal(digest(readFileSync(file)), before);
  const backup = store.backup();
  const target = join(root, "restored");
  restore(backup, target);
  const copy = new WorkStore(target);
  try {
    assert.notEqual(libraryIdentity(copy).id, libraryIdentity(store).id);
    assert.equal((await createApi({ version: "test", buildId: "restored" }, copy).request(usageRoute, { headers })).status, 409);
    assert.deepEqual(copy.publication("one", 1), pinned);
    assert.deepEqual(copy.publication("rank", 1, "ranking"), ranking);
    assert.deepEqual(copy.history("one")[1].body, draft);
    assert.deepEqual(copy.get("one")?.body, newer);
    assert.equal(copy.get("one")?.version, 2);
    const reread = copy.libraryUsage();
    for (const key of ["references", "historyReferences", "publicationReferences", "historyOnlyImages", "historyOnlyBytes",
      "rawBytes", "repeatedRawBytes", "trashOnlyImages", "activeImages", "uniqueImages", "works", "revisions"] as const) {
      assert.equal(reread[key], u[key]);
    }
    console.log(JSON.stringify({ usage: u, digestUnchanged: before, backupBytes: statSync(backup).size,
      restoredPublication: pinned.digest, oldScore: pinned.snapshot.rows[0].values[0], latestScore: JSON.parse(newer.document).spec.rows[0].values[0],
      restoredVersion: copy.get("one")?.version, newLibraryIdentity: true }));
  } finally { copy.close(); }
});
