import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { restore, WorkStore, type DatabaseSync } from "../src/backend/work-library/store";
import { defaultMatrixAppearance, serializeMatrixDraft } from "../src/shared/matrix-document";
import type { OfflineReview } from "../src/shared/offline-review";
import { planReview, type ReviewState } from "../src/shared/review-plan";
import { itemsRoute } from "../src/shared/work-items";
import { sampleHeaders, workRoute } from "../src/shared/work-library";

const path = workRoute + "/A/publications/17/reviews";
const max = { id: "note-max", rowId: "eastMax", text: "复核 0\n<纯文本> & 甲" };
const low = { id: "note-low", rowId: "eastLow", text: "核对出处" };
const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "wb-offline-review-"));
  const folder = join(dir, "library");
  const store = new WorkStore(folder);
  const library = libraryIdentity(store).id;
  const app = createApi({ version: "test", buildId: "review" }, store);
  const headers = { ...sampleHeaders, "X-WildBench-Library": library, "Content-Type": "application/json" };
  const file = join(folder, "workspace.sqlite");
  const db = new sqlite.DatabaseSync(file);
  t.after(() => {
    db.close();
    store.close();
    if (!process.env.WB_KEEP_TEST_DATA) rmSync(dir, { recursive: true, force: true });
  });
  const get = (url = path, h: Record<string, string> = headers) => app.request(url, { headers: h });
  const post = (command: unknown, url = path, h: Record<string, string> = headers) =>
    app.request(url, { method: "POST", headers: h, body: JSON.stringify(command) });
  return { dir, store, library, get, post, db, headers, bytes: () => readFileSync(file),
    format: () => db.prepare("PRAGMA user_version").get()?.user_version };
}

function board(id: string) {
  const model = (rowId: string, endpoint: string, reasoningEffort: string, score: number) => ({
    rowId, name: "同名", provider: "Lab", score, cost: null, publicApi: true, endpoint, hidden: false,
    originalMeasurement: { score, cost: null, source: "原测", sourceUrl: "#",
      evaluation: { dataset: "OCR", datasetVersion: "3", task: "合成", date: "2026-11-10", sampleCount: 10,
        modelVersion: "v2", reasoningEffort } },
  });
  return { id, updatedAt: "2026-01-01T00:00:00Z", customColors: {}, dataset: {
    title: "同名作品", source: "合成", sourceUrl: "#", metric: "质量", sortDirection: "desc",
    models: [model("eastMax", "A", "max", 80), model("eastLow", "A", "low", 0), model("westMax", "B", "max", 99)],
  } };
}

function populate(store: WorkStore, id: string) {
  const body = board(id);
  for (let n = 0; n < 17; n++) store.save({ id, baseVersion: n, operationId: id + n, body });
  const publication = store.publishRanking(id, 17, false)!;
  const review: OfflineReview = { schema: "wildbench-review-v1", version: 17,
    snapshotSha256: publication.digest, annotations: [max, low] };
  return { publication, review };
}

test("M12.8: explicit work selection, read-only preview, immutable v17, one accepted note at v19 and lost ACK", async t => {
  const { dir, store, library, get, post, headers, db, bytes, format } = fixture(t);
  const { publication, review } = populate(store, "A");
  const duplicate = populate(store, "B");
  assert.equal(duplicate.publication.digest, publication.digest);
  const changed = board("A");
  changed.dataset.models[0].score = 90;
  changed.dataset.models.reverse();
  store.save({ id: "A", baseVersion: 17, operationId: "edit18", body: changed });
  const previous = bytes();
  const state = await (await get()).json() as ReviewState;
  assert.deepEqual([state.id, state.head, state.version, state.digest, state.library, state.accepted],
    ["A", 18, 17, publication.digest, library, []]);
  assert.equal(format(), 8);
  assert.deepEqual(planReview(state, review).map(r => r.status), ["ready", "ready"]);
  assert.throws(() => planReview(state, { ...review, version: 18 }));
  const command = { library, id: "A", baseVersion: 18, review: { ...review, annotations: [low] } };
  assert.equal((await get(path, sampleHeaders)).status, 403);
  assert.equal((await post(command, path, { ...headers, "X-WildBench-Library": "another" })).status, 409);
  assert.equal((await post({ ...command, library: "another" })).status, 422);
  assert.equal((await post(command, path.replace("/A/", "/B/"))).status, 422);
  assert.equal((await post({ ...command, review: { ...review, snapshotSha256: "a".repeat(64) } })).status, 422);
  assert.deepEqual(bytes(), previous);

  assert.equal((await post(command)).status, 200);
  assert.equal(format(), 10);
  const saved = bytes();
  const result = await (await post(command)).json() as ReviewState;
  assert.deepEqual(result.accepted, [{ ...low, revision: 19 }]);
  assert.deepEqual(result, await (await get()).json());
  assert.equal(result.head, 19);
  assert.deepEqual(planReview(result, review).map(r => r.status), ["ready", "accepted"]);
  assert.deepEqual(store.history("A").slice(0, 2).map(m => m.body), [changed, changed]);
  assert.deepEqual(store.publication("A", 17, "ranking"), publication);
  assert.equal(store.get("B")?.version, 17);
  assert.deepEqual((await (await get(path.replace("/A/", "/B/"))).json() as ReviewState).accepted, []);
  assert.deepEqual(bytes(), saved);
  assert.deepEqual(store.evaluationBatches(), []);
  const conflict = { ...review, annotations: [{ ...low, text: "不同意见" }] };
  assert.equal(planReview(result, conflict)[0].status, "conflict");
  assert.equal((await post({ ...command, review: conflict, baseVersion: 19 })).status, 409);
  assert.throws(() => db.exec("DELETE FROM work_reviews"));
  assert.throws(() => db.exec("UPDATE work_reviews SET note='other'"));
  assert.throws(() => db.exec("INSERT OR REPLACE INTO work_reviews SELECT * FROM work_reviews"));
  assert.throws(() => store.save({ id: "A", body: changed, baseVersion: 19, operationId: "review:spoof" }));
  assert.deepEqual(bytes(), saved);

  store.save({ id: "A", body: changed, baseVersion: 19, operationId: "edit20" });
  const late = await (await post(command)).json() as ReviewState;
  assert.equal(late.head, 20);
  assert.deepEqual(late.accepted, result.accepted);
  const folder = join(dir, "restored");
  restore(store.backup(), folder);
  const copy = new WorkStore(folder);
  try {
    const identity = libraryIdentity(copy).id;
    assert.notEqual(identity, library);
    assert.deepEqual(copy.publicationReviews(identity, "A", 17, "ranking"), { ...late, library: identity });
    assert.deepEqual(copy.get("A"), store.get("A"));
    const latest = copy.publishRanking("A", 20, false);
    assert.doesNotMatch(JSON.stringify(latest), /批注|核对出处|note-low/);
  } finally { copy.close(); }
});

test("M12.8: stale head, changed endpoint and missing row cannot be rebound; bad selection fails atomically", async t => {
  const { store, get, library, post, format, bytes } = fixture(t);
  const { review } = populate(store, "A");
  const state = await (await get()).json() as ReviewState;
  const next = board("A");
  next.dataset.models[0].endpoint = "C";
  next.dataset.models[1].hidden = true;
  store.save({ id: "A", baseVersion: 17, operationId: "intervening", body: next });
  const before = bytes();
  const command = { library, id: "A", baseVersion: state.head, review };
  assert.equal((await post(command)).status, 409);
  const latest = await (await get()).json() as ReviewState;
  const unknown = { ...max, id: "note-foreign", rowId: "unknown" };
  const ready = { ...max, id: "note-west", rowId: "westMax" };
  const sample = { ...review, annotations: [max, low, unknown, ready] };
  assert.deepEqual(planReview(latest, sample).map(row => row.status), ["changed", "missing", "unknown", "ready"]);
  for (const annotations of [[ready, max], [ready, low], [ready, unknown], [ready, ready], []]) {
    assert.equal((await post({ ...command, baseVersion: 18, review: { ...review, annotations } })).status, 422);
  }
  assert.deepEqual(bytes(), before);
  assert.equal(format(), 8);
  store.trash("A", 18, true);
  assert.equal((await get()).status, 404);
  assert.equal((await post(command)).status, 404);
});

test("M12.8: matrix v6 upgrade, unordered notes use one revision; backup still verifies after trash", async t => {
  const { store, get, library, post, format, dir } = fixture(t);
  const id = "matrix";
  const document = serializeMatrixDraft({
    presetId: "custom-saved", weights: [50], sortByWeighted: true, rowIds: ["eastMax", "eastLow"], columnIds: ["q"],
    appearance: defaultMatrixAppearance, spec: { kind: "matrix", title: "同名", source: "sample", description: "合成", referenceUrl: "#",
      measures: [{ label: "质量", unit: "分", format: "number", scale: "linear", reversed: false, better: "higher" }],
      rows: [80, 0].map(value => ({ name: "同名", provider: "Lab", group: "合成", values: [value] })) },
  });
  store.save({ id, operationId: "matrix-1", baseVersion: 0, body: { id, kind: "matrix", document } });
  const record = store.publishMatrix(id, 1)!;
  const url = itemsRoute + "/" + id + "/publications/1/reviews";
  const review = { schema: "wildbench-review-v1", version: 1, snapshotSha256: record.digest, annotations: [max, low] };
  assert.equal((await get(url)).status, 200);
  assert.equal(format(), 6);
  const command = { id, library, baseVersion: 1, review };
  assert.equal((await post(command, url)).status, 200);
  const repeated = await (await post({ ...command, review: { ...review, annotations: [low, max] } }, url)).json() as ReviewState;
  assert.equal(repeated.head, 2);
  assert.deepEqual(repeated.accepted, [{ ...low, revision: 2 }, { ...max, revision: 2 }]);
  assert.equal(format(), 10);
  store.trash(id, 2, true);
  restore(store.backup(), join(dir, "retired"));
});
