import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { LeaderboardStorage } from "../src/app/builder/leaderboard-storage";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { editRankingRow, editStudioRanking } from "../src/app/builder/studio/_ranking/studio-ranking-session";
import { keepRecovery, openRecovery, pendingEdits, readRecoveryExcerpt } from "../src/app/builder/studio/_ranking/studio-small-recovery";
import { previewRankingUndo } from "../src/app/builder/leaderboard-undo";
import { mergeLeaderboardDataset } from "../src/app/builder/ranking-merge";
import { readDataset, readLeaderboardBackup, serializeLeaderboardBackup, type RankingDataset } from "../src/shared/ranking";
import { context } from "../src/shared/ranking-score-context";
import { hasIdentityChange, hasMeasurementEdit, preserveMeasurement } from "../src/shared/score-measurement";

const header = { title: "兼容性", metric: "OCR", source: "原表", sourceUrl: "#" };
const measurement = { score: 82, cost: null, source: "原始测评", sourceUrl: "#", ci: 1, votes: 2 };
const one = {
  rowId: "Opaque-019", provider: "R", name: "OCR v1", score: 0, cost: 0, endpoint: "East-22",
  serviceTier: "priority", publicApi: null, originalMeasurement: measurement,
};
const other = { rowId: "other-A", provider: "R", name: "OCR v1", score: 75, cost: null, publicApi: false };
const evaluation = {
  dataset: "OCR", datasetVersion: "1.5", task: "识别", date: "2024-02-29", sampleCount: 12, modelVersion: "v1", reasoningEffort: "low",
};
const changes = [{ row: one.rowId, field: "score" }];

function board(...models: object[]) {
  return readDataset(JSON.stringify({ ...header, models }));
}

function withRecord(value: unknown = evaluation) {
  return { ...one, originalMeasurement: { ...measurement, evaluation: value } };
}

test("legacy export bytes and pending edit fingerprints are unchanged without an evaluation", () => {
  const legacy = board(one, other);
  const raw = serializeLeaderboardBackup(legacy, {});
  assert.equal(createHash("sha256").update(raw).digest("hex"), "ed95d6adfd7bd27d6803e0d8daa3189881c87a88c0730bce03c369054411da72");
  assert.equal(context(legacy, changes), "b92af31c");
  assert.equal(context(legacy, [{ field: "metric" }]), "d5ff5b2f");
  assert.ok(!raw.includes("evaluation"));
  assert.deepEqual(readLeaderboardBackup(raw).dataset, legacy);
});

test("same-name rows retain distinct evaluation versions, endpoint IDs and measured samples after reordering", () => {
  const second = { ...withRecord({ ...evaluation, datasetVersion: "1.6", reasoningEffort: "max" }),
    rowId: other.rowId, endpoint: "West-11", score: 82, cost: null };
  const original = board(withRecord(), second);
  const rows = readLeaderboardBackup(serializeLeaderboardBackup({ ...original, models: [...original.models].reverse() }, {})).dataset.models;
  assert.deepEqual(rows.map(row => [row.rowId, row.endpoint, row.originalMeasurement?.evaluation?.reasoningEffort,
    row.originalMeasurement?.evaluation?.datasetVersion, hasMeasurementEdit(row)]),
  [["other-A", "West-11", "max", "1.6", false], ["Opaque-019", "East-22", "low", "1.5", true]]);
  assert.equal(rows[1].score, 0);
  assert.equal(rows[1].originalMeasurement?.score, 82);
  const modified = preserveMeasurement(rows[0], { ...rows[0], endpoint: "new-endpoint" }, original);
  assert.ok(hasIdentityChange(modified));
  assert.equal(modified.originalIdentity?.endpoint, "West-11");
  assert.equal(modified.originalMeasurement?.evaluation?.reasoningEffort, "max");
  assert.equal(modified.originalMeasurement?.evaluation?.sampleCount, 12);
  assert.equal(modified.votes, undefined);
});

test("tool configuration, a zero seed and an opaque sample reference survive a JSON round trip", () => {
  const tools = [{ id: "search", version: "1.0", mode: "offline" }, { id: "calc", version: "2", mode: "sandbox" }];
  const agent = { ...evaluation, task: "Agent", tools };
  const image = { dataset: "Image", datasetVersion: "v2", date: "2024-04-01", task: "图像", modelVersion: "v2",
    sampleCount: 1, seed: 0, sampleRef: "fixture_09-01" };
  for (const record of [agent, image]) {
    const input = board(withRecord(record));
    const file = readLeaderboardBackup(serializeLeaderboardBackup(input, {}));
    assert.deepEqual(file.dataset.models[0].originalMeasurement?.evaluation, record);
  }
});

test("malformed or unsafe metadata is rejected, not silently lost or interpreted", () => {
  assert.throws(() => readDataset('{"models":['));
  assert.throws(() => board(withRecord(null)));
  const tool = { id: "calc", version: "1", mode: "test" };
  for (const patch of [
    { date: "2025-02-29" }, { date: "2026-04-31" }, { date: "2024-2-9" }, { task: " " }, { datasetVersion: undefined },
    { sampleCount: 0 }, { sampleCount: 1.2 }, { seed: -1 }, { seed: 2 ** 53 }, { edited: false }, { source: "替换" },
    { tools: [] }, { tools: [tool, tool] }, { tools: [{ ...tool, url: "https://invalid.test" }] },
    ...["/tmp/a", "..", "x/../y", "C:\\x", "file:///x", "https://invalid.test/a", "data:image/png,0", "x%2fy", "x\n"]
      .map(sampleRef => ({ sampleRef })),
  ]) assert.throws(() => board(withRecord({ ...evaluation, ...patch })), /evaluation/);
});

test("a peer changing the evaluation blocks stale result writes, restoration and undo but not color edits", () => {
  const original = board(withRecord(), other);
  const changed = board(withRecord({ ...evaluation, datasetVersion: "2.0" }), other);
  const patched = (patch: object): RankingDataset => ({ ...original, models: [{ ...original.models[0], ...patch }, original.models[1]] });
  const edit = patched({ score: 91 });
  assert.notEqual(context(original, changes), context(changed, changes));
  assert.equal(context(original, changes), context({ ...original, models: [...original.models].reverse() }, changes));
  assert.equal(context(original, changes), context(board(withRecord(Object.fromEntries(Object.entries(evaluation).reverse())), other), changes));
  assert.throws(() => mergeLeaderboardDataset(original, edit, changed), /评测/);
  assert.throws(() => mergeLeaderboardDataset(original, changed, edit), /评测/);
  assert.throws(() => mergeLeaderboardDataset(original, patched({ endpoint: "new-api" }), changed), /评测/);
  assert.throws(() => mergeLeaderboardDataset(original, edit, board(one, other)), /评测/);
  assert.throws(() => previewRankingUndo([{ before: original, after: edit }], changed), /评测/);
  const merged = mergeLeaderboardDataset(original, patched({ customColor: "#012345" }), changed);
  assert.equal(merged.models[0].customColor, "#012345");
  assert.equal(merged.models[0].originalMeasurement?.evaluation?.datasetVersion, "2.0");
});

test("an old first-edit patch cannot mask a newly added evaluation before pending-draft preview", t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const entries = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index],
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, data: string) => entries.set(key, data),
    removeItem: (key: string) => entries.delete(key),
  } });
  t.after(() => {
    bindLibrary();
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const library = "qa-93", id = "board-93";
  bindLibrary(library);
  function dataset(version: string | null) {
    const row = { ...other, score: 82 };
    return board(version === null ? row : { ...row, originalMeasurement: {
      score: 82, cost: null, source: "原表", sourceUrl: "#", evaluation: { ...evaluation, datasetVersion: version },
    } });
  }
  for (const [from, to] of [[null, null], [null, "v2"], ["v1", "v1"], ["v1", "v2"]] as const) {
    const body = { id, updatedAt: "2026-01-03T00:00:00Z", customColors: {}, dataset: dataset(from) };
    const head = { id, body, version: 1 };
    const storage = { identity: { id: library }, snapshot: () => head } as unknown as LeaderboardStorage;
    const edit = editStudioRanking(body, new Map(), { models: editRankingRow(body.dataset, other.rowId, { score: 0 }) });
    const saved = keepRecovery(storage, edit);
    assert.ok(saved?.raw);
    head.version++;
    head.body = { ...body, dataset: dataset(to) };
    const pending = pendingEdits(storage, id).found.find(item => item.raw === saved.raw);
    assert.ok(pending);
    const snapshot = [...entries];
    if (from === to) assert.equal(openRecovery(storage, id, pending).dataset.models[0].score, 0);
    else assert.throws(() => openRecovery(storage, id, pending), /未写入/);
    const excerpt = readRecoveryExcerpt(storage, id, pending);
    assert.equal(excerpt.changes.find(change => change.field === "score")?.after, 0);
    assert.ok(!JSON.stringify(excerpt).includes("datasetVersion"));
    assert.equal(head.body.dataset.models[0].score, 82);
    assert.deepEqual([...entries], snapshot);
  }
});
