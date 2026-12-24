import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode } from "../src/shared/matrix-interval-work";
import { serializeMatrixFile } from "../src/shared/matrix-document";
import { planTimelineSnapshotCodec, readTimelineSnapshotCodec, serializeTimelineSnapshotCodec,
  timelineSnapshotUtc } from "../src/shared/matrix-timeline-snapshot";
import { timelineGalleryAxesInput, timelineGalleryDocument, timelineGalleryTargetInput, timelineGalleryTokens,
  timelineMatrixWorkMode } from "../src/shared/matrix-timeline-work";
import { itemsRoute, normalizeDocument, readPortable, type Item } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const at = Date.UTC(2026, 11, 20, 1);
const annotated = at - 3_600_000, later = at + 3_600_000;
const own = "作者自己写的「原值快照（UTC）：这不是系统字段」";
const author = own + "测".repeat(380 - own.length);
const sourceId = "timeline-original";
const hash = (data: string) => createHash("sha256").update(data).digest("hex");
const stable = (axis: string, i: number) => axis + "-time-" + i;
const source = {
  kind: "line", title: "原折线", description: author, source: "合成出处", referenceUrl: "#",
  x: { label: "原日期", format: "date", scale: "linear", better: "higher", reversed: false },
  y: { label: "原数值", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
  points: [
    { name: "同名", provider: "同厂", series: "甲", x: annotated, y: 11, samples: 0, order: 0 },
    { name: "同名", provider: "同厂", series: "乙", x: at, y: 4 },
    { name: "同名", provider: "同厂", series: "甲", x: at, y: 0 },
    { name: "同名", provider: "同厂", series: "丙", x: later, y: 7 },
  ],
};
type Receipt = { snapshot: Item; replayed: boolean };

test("timeline work never infers missing samples, authored order or explicit discontinuity", () => {
  const raw = JSON.stringify(source);
  assert.throws(() => planTimelineSnapshotCodec(raw, annotated, stable), /样本数、观测顺序/);
  const step = JSON.stringify({ ...source, kind: "step" });
  assert.throws(() => planTimelineSnapshotCodec(step, at, stable), /阶梯原记录含样本数或观测顺序/);
  assert.throws(() => planTimelineSnapshotCodec(JSON.stringify({ ...source, points: source.points.map((row, i) =>
    i === 2 ? { ...row, breakBefore: true } : row) }), at, stable), /断点标记/);
  const okay = planTimelineSnapshotCodec(raw, at, stable);
  assert.equal(timelineSnapshotUtc(okay.capture), "2026-12-20T01:00:00.000Z");
  assert.equal(okay.draft.spec.description, author);
  assert.deepEqual(okay.capture.rows.map(r => r.originalValue), [0, 4, null]);
});

test("real private timeline work verifies the live line and UTC, keeps author text, commits only ordinary-authorized snapshots, and cold-opens undo", async t => {
  const dir = mkdtempSync(join(tmpdir(), "m17-private-timeline-"));
  let store: WorkStore | undefined = new WorkStore(dir);
  t.after(() => { store?.close(); rmSync(dir, { recursive: true, force: true }); });
  const build = { version: "test", buildId: "private-timeline-work" };
  let app = createApi(build, store);
  const library = libraryIdentity(store).id;
  const joined = { ...sampleHeaders, "X-WildBench-Library": library };
  const timeline = { ...joined, [intervalMatrixWorkHeader]: timelineMatrixWorkMode };
  const interval = { ...joined, [intervalMatrixWorkHeader]: intervalMatrixWorkMode };
  const book = (id: string) => "http://127.0.0.1" + itemsRoute + "/" + id;
  const get = (id: string, headers: Record<string, string> = timeline, suffix = "") => app.request(book(id) + suffix, { headers });
  const put = (id: string, document: string, baseVersion: number, operationId: string,
    headers: Record<string, string> = timeline, kind: Item["body"]["kind"] = "matrix", proof?: unknown) => app.request(book(id), {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ body: { id, kind, document }, baseVersion, operationId, timelineSource: proof }),
  });
  const conflict = async (r: Response, error = "TIMELINE_MATRIX_SOURCE_CONFLICT", status = 409) => {
    const body = await r.json() as { error: string; current?: unknown };
    assert.equal(r.status, status, JSON.stringify(body));
    assert.equal(body.error, error);
    assert.equal(body.current ?? undefined, undefined);
  };
  const original = JSON.stringify(source);
  assert.equal((await put(sourceId, original, 0, "source-v1", joined, "chart")).status, 200);
  const from = { id: sourceId, version: 1, utcEpochMs: at };
  const axes = hash(timelineGalleryAxesInput(library, from));
  const wire = timelineGalleryDocument(original, from, axes);
  assert.equal(normalizeDocument("matrix", wire, "private-work"), wire);
  assert.throws(() => normalizeDocument("matrix", wire), /不是 WildBench 矩阵作品/);
  const plan = readTimelineSnapshotCodec(wire);
  const ids = timelineGalleryTokens(hash(timelineGalleryTargetInput(library, from, wire)));
  const target = ids.id;
  assert.throws(() => readPortable(JSON.stringify({ id: target, version: 1, body: { id: target, kind: "matrix", document: wire } })), /不是 WildBench 矩阵作品/);
  const create = () => put(target, wire, 0, ids.operationId, timeline, "matrix", from);
  await conflict(await put(target, wire, 0, ids.operationId, sampleHeaders, "matrix", from), "LIBRARY_REQUIRED", 403);
  await conflict(await put(target, wire, 0, ids.operationId, interval, "matrix", from), "PRIVATE_TIMELINE_WORK_REQUIRED", 403);
  await conflict(await put(target, wire, 0, "manual-unproven"));
  await conflict(await put(target, wire, 0, ids.operationId), "OPERATION_CONFLICT");
  const forged = structuredClone(plan);
  forged.draft.spec.rows[0].values[0] = 14;
  const forgedWire = serializeTimelineSnapshotCodec(forged);
  const forgedIds = timelineGalleryTokens(hash(timelineGalleryTargetInput(library, from, forgedWire)));
  await conflict(await put(forgedIds.id, forgedWire, 0, forgedIds.operationId, timeline, "matrix", from));
  const sampled = { ...from, utcEpochMs: annotated };
  const sampledWire = serializeTimelineSnapshotCodec({ ...plan, capture: { ...plan.capture, utcEpochMs: annotated } });
  const sampledIds = timelineGalleryTokens(hash(timelineGalleryTargetInput(library, sampled, sampledWire)));
  await conflict(await put(sampledIds.id, sampledWire, 0, sampledIds.operationId, timeline, "matrix", sampled));
  assert.equal(store.get(target), null);
  assert.equal(store.get(forgedIds.id), null);
  assert.equal(store.get(sampledIds.id), null);

  const created = await create();
  assert.equal(created.status, 200);
  const first = await created.json() as Receipt;
  assert.deepEqual(first, { snapshot: { id: target, version: 1, body: { id: target, kind: "matrix", document: wire } }, replayed: false });
  const summary = store.directory().find(row => row.id === target);
  assert.deepEqual([summary?.title, summary?.count], ["原折线", 3]);
  assert.deepEqual(plan.capture.rows.map(r => [r.firstObservation, r.sourceObservation, r.originalValue]),
    [[1, 3, 0], [2, 2, 4], [4, null, null]]);
  assert.equal(plan.draft.spec.description.length, 380);
  assert.ok(!wire.includes(sourceId) && !wire.includes(library));
  await conflict(await get(target, joined), "PRIVATE_TIMELINE_WORK_REQUIRED", 403);
  await conflict(await get(target, interval, "/history"), "PRIVATE_TIMELINE_WORK_REQUIRED", 403);
  const normal = serializeMatrixFile(plan.draft);
  await conflict(await put(target, normal, 1, "drop-utc", timeline));
  assert.equal((await put("legacy-matrix", normal, 0, "legacy-create", sampleHeaders)).status, 200);

  const changedSource = JSON.stringify({ ...source, title: "原折线 v2" });
  assert.equal((await put(sourceId, changedSource, 1, "source-v2", joined, "chart")).status, 200);
  const other = { ...from, utcEpochMs: later };
  assert.equal(hash(timelineGalleryAxesInput(library, other)), axes);
  const staleWire = timelineGalleryDocument(original, other, axes);
  const stale = timelineGalleryTokens(hash(timelineGalleryTargetInput(library, other, staleWire)));
  await conflict(await put(stale.id, staleWire, 0, stale.operationId, timeline, "matrix", other));
  assert.equal(store.get(stale.id), null);
  const replay = await create();
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), { snapshot: first.snapshot, replayed: true });

  const edited = structuredClone(plan);
  edited.draft.spec.title = "可编辑时刻";
  edited.draft.spec.rows[0].values[0] = 5;
  edited.draft.spec.rows.reverse();
  edited.draft.rowIds!.reverse();
  const changed = await put(target, serializeTimelineSnapshotCodec(edited), 1, "timeline-edit");
  assert.equal(changed.status, 200);
  const after = readTimelineSnapshotCodec((await changed.json() as Receipt).snapshot.body.document);
  assert.deepEqual(after.capture, plan.capture);
  assert.deepEqual(after.draft.spec.rows.map(row => row.values[0]), [null, 4, 5]);
  const replacedAuthor = structuredClone(edited);
  replacedAuthor.draft.spec.description = "不是作者说明";
  const replacedSource = structuredClone(edited);
  replacedSource.capture.rows[0].originalValue = 5;
  const replacedInstant = structuredClone(edited);
  replacedInstant.capture.utcEpochMs = later;
  for (const bad of [replacedAuthor, replacedSource, replacedInstant]) {
    await conflict(await put(target, serializeTimelineSnapshotCodec(bad), 2, "blocked-update"));
  }
  const recover = (headers: Record<string, string>) => app.request(book(target) + "/recover", {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ baseVersion: 2, targetVersion: 1, operationId: "timeline-undo" }),
  });
  await conflict(await recover(joined), "PRIVATE_TIMELINE_WORK_REQUIRED", 403);
  const restored = await recover(timeline);
  assert.equal(restored.status, 200);
  const cooled = (await restored.json() as Receipt).snapshot;
  assert.equal(cooled.version, 3);
  assert.equal(cooled.body.document, wire);
  assert.equal(store.get(sourceId)?.body.document, changedSource);
  store.close();
  store = undefined;
  store = new WorkStore(dir, { create: false });
  app = createApi(build, store);
  const cold = await get(target);
  assert.equal(cold.status, 200);
  assert.deepEqual(await cold.json(), cooled);
  assert.deepEqual(store.history(target).map(revision => revision.version), [3, 2, 1]);
});
