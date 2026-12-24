import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { restore, WorkStore, type DatabaseSync } from "../src/backend/work-library/store";
import { defaultMatrixAppearance, serializeMatrixDraft, type MatrixDraft } from "../src/shared/matrix-document";
import { publishMatrixDocument, recomputePublication, type PublicationRecord } from "../src/shared/matrix-publication-snapshot";
import { itemsRoute } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const id = "alpha";
const path = itemsRoute + "/" + id + "/publications";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "wb-published-"));
  const folder = join(dir, "before");
  const store = new WorkStore(folder);
  const library = libraryIdentity(store).id;
  const app = createApi({ version: "test", buildId: "publish" }, store);
  const headers = { ...sampleHeaders, "X-WildBench-Library": library };
  const file = join(folder, "workspace.sqlite");
  const database = () => {
    const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };
    return new sqlite.DatabaseSync(file);
  };
  const post = (data: unknown, url = path, options: Record<string, string> = headers) =>
    app.request(url, { method: "POST", headers: { ...options, "Content-Type": "application/json" }, body: JSON.stringify(data) });
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, store, library, app, post, database, headers, bytes: () => readFileSync(file) };
}

function draft(next = false): MatrixDraft {
  const quality = { label: "质量", format: "number", unit: "分", better: "higher", scale: "linear", reversed: false } as const;
  const time = { ...quality, label: "耗时", unit: "ms", better: "lower" } as const;
  const row = (name: string, values: (number | null)[], hidden = false) =>
    ({ name, provider: "Lab", group: "private-group", values, hidden });
  return { presetId: "custom-saved", sortByWeighted: next, completeOnly: next,
    appearance: { ...defaultMatrixAppearance, participation: next ? {} : { 0: [2, 3] } },
    weights: next ? [20, 50] : [50, 50], columnIds: next ? ["t", "q"] : ["q", "t"],
    rowIds: next ? ["other", "low", "max"] : ["low", "private-id", "max", "tied", "no-score"],
    spec: { kind: "matrix", title: "同名", description: "private-notes", source: "private-source", referenceUrl: "#",
      measures: next ? [time, quality] : [quality, time],
      rows: next ? [row("换入", [50, 80]), row("同名", [40, 75]), row("同名", [90, 99])] :
        [row("同名", [0, null]), row("隐藏", [9999, 1], true), row("同名", [90, 100]),
          row("同分", [90, 100]), row("无有效分", [null, null])] } };
}
function body(next = false) {
  return { id, kind: "matrix", document: serializeMatrixDraft(draft(next)) };
}

test("published matrix: approved v17 freezes the visible, sorted stable IDs; replay, v18 and backup preserve it", async t => {
  const { dir, store, app, headers, post, bytes, library } = fixture(t);
  for (let n = 0; n < 17; n++) store.save({ id, baseVersion: n, operationId: "private-" + n, body: body() });
  store.save({ id: "beta", baseVersion: 0, operationId: "sibling", body: { ...body(), id: "beta" } });
  const edit = store.workMetadata(id, true);
  const original = bytes();
  assert.deepEqual(await (await app.request(path, { headers })).json(), { library, id, versions: [] });
  assert.equal((await app.request(path + "/17", { headers })).status, 404);
  assert.deepEqual(bytes(), original);
  const result = await post({ baseVersion: 17 });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("Cache-Control"), "no-store");
  const record = await result.json() as PublicationRecord;
  const { snapshot, digest } = record;
  assert.deepEqual([record.id, record.library, record.version], [id, library, 17]);
  assert.equal(digest, hash(JSON.stringify(snapshot)));
  assert.deepEqual(snapshot.columns.map(c => [c.id, c.unit, c.better, c.weight, c.range]),
    [["q", "分", "higher", 50, { min: 0, max: 90 }], ["t", "ms", "lower", 50, { min: 100, max: 100 }]]);
  assert.deepEqual(snapshot.rows.map(r => [r.id, r.values, r.participants, r.measured, r.possible]),
    [["max", [90, 100], [true, true], 2, 2], ["tied", [90, 100], [true, true], 2, 2], ["low", [0, null], [false, true], 1, 2]]);
  assert.deepEqual(recomputePublication(snapshot), [100, 100, 0]);
  assert.doesNotMatch(JSON.stringify(snapshot), /private|9999|隐藏|no-score|artwork|referenceUrl|document|sibling|library/);
  const pinned = bytes();
  assert.deepEqual(await (await post({ baseVersion: 17 })).json(), record);
  assert.deepEqual(store.workMetadata(id, true), edit);
  assert.deepEqual(bytes(), pinned);
  assert.equal(store.get(id)?.version, 17);
  store.save({ id, baseVersion: 17, operationId: "edit18", body: body(true) });
  const newest = bytes();
  assert.equal((await post({ baseVersion: 17 })).status, 409);
  assert.deepEqual(await (await app.request(path + "/17", { headers })).json(), record);
  assert.deepEqual(bytes(), newest);
  const fresh = await (await post({ baseVersion: 18 })).json() as PublicationRecord;
  assert.notEqual(fresh.digest, digest);
  assert.deepEqual(await (await app.request(path, { headers })).json(), { library, id, versions: [18, 17] });
  assert.deepEqual(store.publications("beta"), { id: "beta", versions: [] });
  assert.equal(store.get("beta")?.version, 1);
  assert.equal(store.get(id)?.version, 18);
  const restored = join(dir, "clone");
  restore(store.backup(), restored);
  const copy = new WorkStore(restored);
  try {
    assert.deepEqual({ library, ...copy.publication(id, 17) }, record);
    assert.deepEqual({ library, ...copy.publication(id, 18) }, fresh);
    assert.deepEqual(copy.get(id), store.get(id));
  } finally { copy.close(); }
});

test("publication guards: no implicit selection, arbitrary projection, wrong version, absent IDs or retired work", async t => {
  const { store, app, headers, post, bytes } = fixture(t);
  const raw = draft();
  delete raw.rowIds;
  store.save({ id, baseVersion: 0, operationId: "older", body: { ...body(), document: serializeMatrixDraft(raw) } });
  const before = bytes();
  assert.equal((await post({ baseVersion: 1 }, path, sampleHeaders)).status, 403);
  assert.equal((await post({ baseVersion: 1 }, path, { ...headers, "X-WildBench-Library": "other" })).status, 409);
  assert.equal((await post({ baseVersion: 1, rows: [] })).status, 422);
  assert.equal((await post({ baseVersion: 2 })).status, 409);
  assert.equal((await post({ baseVersion: 1 })).status, 422);
  assert.equal((await app.request(path + "/01", { headers })).status, 400);
  assert.equal((await app.request(path + "?v=1", { headers })).status, 400);
  assert.deepEqual(bytes(), before);
  store.save({ id, baseVersion: 1, operationId: "new", body: body() });
  assert.equal((await post({ baseVersion: 2 })).status, 200);
  store.trash(id, 2, true);
  assert.equal((await app.request(path + "/2", { headers })).status, 404);
  assert.equal((await post({ baseVersion: 3 })).status, 404);
  store.trash(id, 3, false);
  assert.equal((await app.request(path + "/2", { headers })).status, 200);
});

test("publication replay verifies raw-mode scores, metadata, completeOnly, sealed order, ranges and field allowlist", () => {
  const raw = draft();
  raw.completeOnly = true;
  raw.spec.measures[1].role = "sample-count";
  const primary = publishMatrixDocument(serializeMatrixDraft(raw));
  assert.equal(primary.mode, "raw");
  assert.equal(primary.columns[1].weight, 0);
  assert.deepEqual(recomputePublication(primary), [90, 90, 0]);
  const snapshot = publishMatrixDocument(serializeMatrixDraft({ ...draft(), completeOnly: true }));
  assert.deepEqual(snapshot.columns[0].range, { min: 90, max: 90 });
  assert.deepEqual(snapshot.rows.map(r => r.id), ["max", "tied"]);
  assert.throws(() => recomputePublication({ ...primary, rows: [...primary.rows].reverse() }));
  assert.throws(() => recomputePublication({ ...primary, rows: [...primary.rows, primary.rows[0]] }));
  assert.throws(() => recomputePublication(Object.assign({ private: 1 }, primary)));
  snapshot.columns[0].range = null;
  assert.throws(() => recomputePublication(snapshot));
});

test("published imports cannot be rolled back, replaced or deleted through the ordinary SQLite paths", t => {
  const { store, database } = fixture(t);
  const input = { source: "test", records: [{ key: "first", raw: "synthetic", body: { kind: "matrix", document: body().document } }] };
  const batch = store.migrate(input, store.preview(input).planId);
  const key = batch.rows[0].id;
  const publication = store.publishMatrix(key, 1);
  assert.ok(publication);
  assert.throws(() => store.rollback(batch.batchId), /VERSION_CONFLICT/);
  const db = database();
  try {
    assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 6);
    assert.throws(() => db.exec("UPDATE work_publications SET publishedAt='wrong'"));
    assert.throws(() => db.exec("DELETE FROM work_publications"));
    assert.throws(() => db.exec(`INSERT OR REPLACE INTO work_publications
      SELECT id,version,digest,'2030-01-02T00:00:00.000Z',body FROM work_publications`));
  } finally { db.close(); }
  assert.deepEqual(store.publication(key, 1), publication);
  assert.equal(store.get(key)?.version, 1);
});
