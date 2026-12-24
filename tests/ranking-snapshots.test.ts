import assert from "node:assert/strict";
import { test } from "node:test";
import { publicationClient } from "../src/app/builder/studio/work-publication-client";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import type { WorkSummary } from "../src/shared/work-library";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore, restore } from "../src/backend/work-library/store";
import { defaultPresentation } from "../src/shared/ranking-presentation";
import { itemsRoute } from "../src/shared/work-items";
import { workRoute, sampleHeaders } from "../src/shared/work-library";
import { publishRankingBoard } from "../src/shared/ranking-publication-snapshot";
import { recomputePublication, type PublicationRecord } from "../src/shared/matrix-publication-snapshot";
import { rankPublishedRows, compareMatrixPublications } from "../src/shared/matrix-publication-diff";
import { buildMatrixPublicationPackage } from "../src/shared/matrix-publication-package";
import { publicationPoster, publicationReport } from "../src/app/builder/studio/publication-poster";
import { defaultMatrixAppearance, serializeMatrixDraft } from "../src/shared/matrix-document";

const id = "isolated-board";
function row(rowId: string, endpoint: string, serviceTier: string, score: number, hidden = false) {
  return { rowId, name: "同名", provider: "实验室", endpoint, serviceTier, score, cost: null, publicApi: null, hidden };
}
function board(second = false) {
  const west = { ...row("west-low", "西", "low", second ? 90 : 20), originalMeasurement: {
    score: 20, cost: null, source: "PRIVATE_SOURCE", sourceUrl: "https://example.org/ocr/" + (second ? "v18" : "v17"),
    evaluation: { dataset: "合成 OCR", datasetVersion: second ? "2026-B" : "2026-A", task: "PRIVATE_TASK",
      date: "2026-12-14", sampleCount: 100, modelVersion: "A", reasoningEffort: "low" },
  } };
  const hidden = { ...west, rowId: "HIDDEN", hidden: true, score: -100, name: "HIDDEN_NAME" };
  const east = { ...row("east-max", "东", "max", 0), originalMeasurement: { ...west.originalMeasurement,
    evaluation: { ...west.originalMeasurement.evaluation, reasoningEffort: "max" },
    sourceUrl: "https://example.org/ocr?token=PRIVATE_ONLY" } };
  const tie = row("other-max", "西", "max", 0);
  const extra = row("other-low", "南", "low", second ? 1 : 30);
  const last = row("OUTSIDE_TOP", "南", "max", 999);
  return { id, customColors: {}, updatedAt: "2026-12-14T00:00:00.000Z", studioPresentation: { ...defaultPresentation, topN: 5 },
    dataset: { title: "单榜", metric: "耗时 ms", source: "PRIVATE_SOURCE", sourceUrl: "#", sortDirection: "asc",
      ...(second && { displayOrder: "manual" }),
      models: second ? [west, tie, hidden, east, extra, row("new", "新", "low", 10), last]
        : [west, east, hidden, tie, row("old", "旧", "max", 15), extra, last] } };
}

function previewBoard(second: boolean, sources: boolean) {
  return publishRankingBoard(JSON.parse(JSON.stringify(board(second))), sources);
}

test("single ranking: Top N, manual display, lower-is-better competition, stable rows and a reviewed public subset", () => {
  const snapshot = previewBoard(false, true);
  assert.deepEqual(snapshot.rows.map(r => r.id), ["east-max", "other-max", "old", "west-low", "other-low"]);
  assert.deepEqual(rankPublishedRows(snapshot).map(r => r.rank), [1, 1, 3, 4, 5]);
  assert.deepEqual(snapshot.citations.map(c => [c.rowId, c.datasetVersion, c.handEdited]), [["west-low", "2026-A", false]]);
  assert.doesNotMatch(JSON.stringify(snapshot), /HIDDEN|PRIVATE|OUTSIDE_TOP|originalMeasurement|token/);
  assert.doesNotMatch(JSON.stringify(previewBoard(false, false)), /https|OCR|2026-A/);
  assert.equal(snapshot.rows[0].reasoningEffort, "max");
  const changedTier = structuredClone(snapshot);
  changedTier.rows[0].reasoningEffort = "low";
  const envelope = { library: "synthetic", id, version: 17, publishedAt: "", digest: "", snapshot };
  const mismatch = compareMatrixPublications(envelope, { ...envelope, version: 18, snapshot: changedTier }).rows[0];
  assert.equal(mismatch.rankDelta, null);
  assert.equal(mismatch.scoreDelta, null);
  assert.match(mismatch.reason!, /档位/);
  const manual = previewBoard(true, true);
  assert.deepEqual(rankPublishedRows(manual).map(r => [r.row.id, r.position, r.rank]),
    [["west-low", 1, 5], ["other-max", 2, 1], ["east-max", 3, 1], ["other-low", 4, 3], ["new", 5, 4]]);
  assert.deepEqual(recomputePublication(manual), [90, 0, 0, 1, 10]);
  assert.equal(manual.citations[0].handEdited, true);
  const wrong = structuredClone(snapshot);
  wrong.rows[0].weightedScore = 91;
  assert.throws(() => recomputePublication(wrong));
  assert.throws(() => recomputePublication({ ...snapshot, includePublicSources: false }));
  assert.throws(() => recomputePublication({ ...snapshot, rows: [...snapshot.rows].reverse() }));
  assert.throws(() => recomputePublication({ ...snapshot, citations: [{ ...snapshot.citations[0], rowId: "HIDDEN" }] }));
  assert.throws(() => recomputePublication({ ...snapshot, rows: snapshot.rows.map(r => ({ ...r, endpoint: "/home/private" })) }));
});

test("single ranking API: preview is read-only, consent is pinned, kind/library guards, retries and backup replay", async t => {
  const dir = mkdtempSync(join(tmpdir(), "wb-ranking-archive-"));
  const store = new WorkStore(join(dir, "original"));
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const library = libraryIdentity(store).id;
  const app = createApi({ version: "test", buildId: "single" }, store);
  const headers = { ...sampleHeaders, "X-WildBench-Library": library, "Content-Type": "application/json" };
  const url = workRoute + "/" + id;
  const path = url + "/publications";
  const matrixPath = itemsRoute + "/" + id + "/publications";
  const get = (path: string) => app.request(path, { headers });
  const post = (body: object, address = path) => app.request(address, { method: "POST", headers, body: JSON.stringify(body) });
  const format = () => readFileSync(store.backup()).readUInt32BE(60);
  for (let i = 0; i < 17; i++) store.save({ id, operationId: "rank" + i, baseVersion: i, body: board() });
  assert.equal((await app.request(path, { headers: sampleHeaders })).status, 403);
  assert.equal((await app.request(path, { headers: { ...headers, "X-WildBench-Library": "other" } })).status, 409);
  assert.equal((await get(matrixPath)).status, 404);
  assert.equal((await post({ baseVersion: 17 }, matrixPath)).status, 404);
  assert.equal((await post({ baseVersion: 17 })).status, 422);
  assert.equal((await post({ baseVersion: 17, includePublicSources: true, rows: [] })).status, 422);
  const preview = await get(url + "/publication-preview/17");
  assert.equal(preview.status, 200);
  assert.deepEqual((await preview.json() as PublicationRecord).snapshot, previewBoard(false, true));
  assert.equal(format(), 5);
  assert.equal((await get(url + "/publication-preview/16")).status, 409);
  assert.deepEqual(store.publications(id, "ranking")?.versions, []);
  const first = { baseVersion: 17, includePublicSources: true };
  const v17 = await (await post(first)).json() as PublicationRecord;
  assert.deepEqual(v17.snapshot, previewBoard(false, true));
  assert.equal(format(), 8);
  assert.equal((await post({ ...first, includePublicSources: false })).status, 409);
  assert.deepEqual(await (await post(first)).json(), v17);
  assert.equal((await get(matrixPath + "/17")).status, 404);
  store.save({ id, operationId: "edited", baseVersion: 17, body: board(true) });
  const v18 = await (await post({ baseVersion: 18, includePublicSources: true })).json() as PublicationRecord;
  assert.deepEqual(await (await get(path + "/17")).json(), v17);
  assert.deepEqual(await (await get(path)).json(), { id, library, versions: [18, 17] });
  const diff = compareMatrixPublications(v17, v18);
  const delta = (rowId: string) => diff.rows.find(r => r.rowId === rowId)!;
  assert.equal(delta("west-low").rankDelta, -1);
  assert.equal(delta("west-low").scoreDelta, null);
  assert.equal(delta("other-low").rankDelta, 2);
  assert.equal(delta("other-low").scoreDelta, -29);
  assert.equal(delta("new").kind, "entered");
  assert.equal(delta("old").kind, "exited");
  assert.equal(delta("east-max").rankDelta, 0);
  const poster = publicationPoster(publicationReport(v17, v18, diff));
  assert.match(poster, /东 · max/);
  assert.match(poster, /西 · low/);
  const packageBytes = await buildMatrixPublicationPackage(v17);
  const contents = new TextDecoder().decode(packageBytes);
  assert.match(contents, /2026-A/);
  assert.match(contents, /"east-max","同名","实验室",0,1,1,0,"东","max","A","max",1/);
  assert.match(contents, /Ranking publication schema 3/);
  assert.doesNotMatch(contents, /2026-B|HIDDEN|OUTSIDE_TOP|PRIVATE|isolated-board/);
  assert.equal(createHash("sha256").update(JSON.stringify(v17.snapshot)).digest("hex"), v17.digest);
  store.save({ id, operationId: "declaration", baseVersion: 18, body: board(true) });
  const privateCopy = await (await post({ baseVersion: 19, includePublicSources: false })).json() as PublicationRecord;
  assert.equal(privateCopy.snapshot.kind, "ranking");
  assert.deepEqual(privateCopy.snapshot.citations, []);
  const matrix = { id: "matrix", kind: "matrix", document: serializeMatrixDraft({
    presetId: "custom-saved", sortByWeighted: true, weights: [100], columnIds: ["q"], rowIds: ["a"],
    appearance: defaultMatrixAppearance,
    spec: { kind: "matrix", title: "另一份", source: "原始", referenceUrl: "#", description: "对照",
      measures: [{ label: "质量", format: "number", unit: "分", better: "higher", scale: "linear", reversed: false }],
      rows: [{ name: "A", provider: "B", group: "A", values: [0] }] },
  }) };
  store.save({ id: matrix.id, operationId: "another", baseVersion: 0, body: matrix });
  assert.equal((await get(workRoute + "/matrix/publications")).status, 404);
  assert.equal((await post({ baseVersion: 1, includePublicSources: false }, workRoute + "/matrix/publications")).status, 404);
  store.publishMatrix(matrix.id, 1);
  assert.equal(format(), 8);
  const target = join(dir, "restored");
  restore(store.backup(), target);
  const reopened = new WorkStore(target);
  try {
    for (const record of [v17, v18, privateCopy]) {
      assert.deepEqual({ library, ...reopened.publication(id, record.version, "ranking") }, record);
    }
    assert.equal(reopened.get(id)?.version, 19);
    assert.equal(reopened.publication(id, 17), null);
  } finally { reopened.close(); }
});

test("single publication client verifies preview and readback, explicit source flag, no replay on lost receipt", async () => {
  const previous = globalThis.fetch;
  const library = "isolated";
  const target: WorkSummary = { id, title: "同名", kind: "ranking", count: 7, version: 17,
    updatedAt: "2026-12-14T00:00:00.000Z", lastOpened: null, trashed: false };
  const preview = previewBoard(false, true);
  const plain = previewBoard(false, false);
  const posts: object[] = [];
  let mode = "plain";
  bindLibrary(library);
  globalThis.fetch = async (url, options) => {
    assert.equal(new Headers(options?.headers).get("X-WildBench-Library"), library);
    assert.ok(String(url).startsWith("/api/v1/work-library/" + id + "/"));
    if (options?.method === "POST") {
      posts.push(JSON.parse(String(options.body)));
      throw new Error("lost acknowledgement");
    }
    const incoming = String(url).includes("/publication-preview/");
    const snapshot = incoming || mode === "cited" ? preview : plain;
    const digest = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
    if (mode === "switch") bindLibrary("other");
    return Response.json({ id, library, version: 17, snapshot, digest });
  };
  try {
    const client = publicationClient(library, target, () => true);
    await assert.rejects(client.save());
    const review = await client.preview();
    assert.deepEqual(review, preview);
    assert.deepEqual((await client.save(review)).snapshot, plain);
    mode = "cited";
    assert.deepEqual((await client.save(review, true)).snapshot, preview);
    await assert.rejects(client.save(review, false));
    mode = "switch";
    await assert.rejects(client.preview());
    await assert.rejects(client.save(review, true));
    assert.deepEqual(posts, [{ baseVersion: 17, includePublicSources: false },
      { baseVersion: 17, includePublicSources: true }, { baseVersion: 17, includePublicSources: false }]);
  } finally {
    bindLibrary();
    globalThis.fetch = previous;
  }
});
