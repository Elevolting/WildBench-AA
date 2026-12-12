import assert from "node:assert/strict";
import { test } from "node:test";
import { pastedLeaderboard } from "../src/backend/ranking/apply";
import { imageArenaDataset } from "../src/shared/image-arena";
import { readLeaderboardBackup, serializeRankingProject, type RankedModel, type RankingDataset } from "../src/shared/ranking";
import { replacementTitle } from "../src/shared/ranking-import";
import {
  hasIdentityChange, hasMeasurementEdit, manualSource, mixedSource, preserveMeasurement, retainMeasurement,
} from "../src/shared/score-measurement";
import { parseEditableRows, toEditableRows, toPastedRows } from "../src/app/builder/_overview/editable-ranking-rows";
import { defaultLeaderboardStore } from "../src/app/builder/leaderboard-store";
import { previewRankingUndo } from "../src/app/builder/leaderboard-undo";
import { rankingToMarkdown } from "../src/app/builder/markdown-export";
import { mergeLeaderboardDataset } from "../src/app/builder/ranking-merge";
import { publicationDataset } from "../src/app/builder/_overview/ranking-overview-data";
import { publicationSource } from "../src/app/builder/ranking-publication";

const arena = defaultLeaderboardStore(imageArenaDataset, "2026-12-12T09:00:00.000Z").boards[0].dataset;
const [first, second] = arena.models;
const sample = first.originalMeasurement!;
const single = (row: RankedModel): RankingDataset => ({ ...arena, models: [row] });
const read = (value: RankingDataset) => readLeaderboardBackup(serializeRankingProject({ dataset: value, customColors: {} })).dataset;

test("legacy Arena enrichment requires a unique matching identity and published statistics", () => {
  const legacy = { ...first, originalMeasurement: undefined };
  assert.deepEqual(read(single(legacy)).models[0].originalMeasurement, sample);
  for (const change of [
    { provider: "OpenRouter" }, { endpoint: "standard-v2" }, { serviceTier: "标准" },
    { name: second.name }, { score: 1500 }, { ci: 5 }, { votes: 1 }, { ci: undefined, votes: undefined },
  ]) {
    assert.equal(read(single({ ...legacy, ...change })).models[0].originalMeasurement, undefined);
  }
  const duplicates = read({ ...arena, models: [legacy, { ...legacy, rowId: "other" }] });
  assert.ok(duplicates.models.every(row => !row.originalMeasurement));
  assert.equal(read({ ...single(legacy), sourceUrl: "#" }).models[0].originalMeasurement, undefined);
  assert.equal(read({ ...single(legacy), source: "本机来源" }).models[0].originalMeasurement, undefined);
  assert.equal(read({ ...single(legacy), metric: "browser" }).models[0].originalMeasurement, undefined);
});

test("new same-name rows do not inherit the original score estimate, interval, votes or publisher", () => {
  const entry = { ...first, ci: undefined, votes: undefined, originalMeasurement: undefined, rowId: "manual" };
  const manual = retainMeasurement(entry, manualSource, "#");
  const manualDataset = read({ ...arena, models: [...arena.models, manual] });
  const imported = manualDataset.models.at(-1)!;
  assert.deepEqual(imported.originalMeasurement, { source: manualSource, sourceUrl: "#", cost: null, score: first.score });
  assert.equal(imported.ci, undefined);
  assert.equal(imported.votes, undefined);
  assert.match(publicationSource(manualDataset, manualDataset.models), /含手动录入/);
  assert.equal(publicationSource(manualDataset, [imported]), manualSource);
  assert.equal(publicationSource(single(imported), [imported]), manualSource);
  assert.equal(publicationSource({ ...single(imported), source: "实验室手录" }, [imported]), "实验室手录");
  const [editable] = toEditableRows([entry], "case");
  const overview = parseEditableRows([{ ...editable, rowId: undefined, manual: true }], arena, undefined);
  assert.deepEqual(overview[0].originalMeasurement, imported.originalMeasurement);
});

test("a complete legacy copy retains its exact old interval only on the original estimate", () => {
  const rows = arena.models.map(row => ({ ...row, originalMeasurement: undefined }));
  const changed = { ...rows[0], score: 1500 };
  const source = { ...arena, title: "Image Arena Elo（副本）", models: [changed, ...rows.slice(1)] };
  const restored = read(source);
  assert.equal(restored.models[0].score, 1500);
  assert.equal(restored.models[0].ci, undefined);
  assert.equal(restored.models[0].votes, undefined);
  assert.deepEqual(restored.models[0].originalMeasurement, sample);
  assert.deepEqual(restored.models[1], second);
  assert.deepEqual(read(restored), restored);
  const incomplete = { ...source, models: source.models.slice(0, -1) };
  assert.equal(read(incomplete).models[0].originalMeasurement, undefined);
  const different = { ...source, models: [changed, { ...rows[1], votes: 1 }, ...rows.slice(2)] };
  assert.equal(read(different).models[0].originalMeasurement, undefined);
});

test("editing a pasted measurement before saving keeps its first value and statistics on the original only", () => {
  const input: RankedModel = {
    name: first.name, provider: first.provider, score: first.score, cost: first.cost, publicApi: null,
    ci: first.ci, votes: first.votes,
  };
  const data = { ...single(input), source: "用户导入数据", sourceUrl: "#" };
  const [row] = toPastedRows(data, 0, "clipboard");
  assert.deepEqual(parseEditableRows([row], arena, undefined), [input]);
  const [edited] = parseEditableRows([{ ...row, score: "1500" }], arena, undefined);
  assert.equal(edited.score, 1500);
  assert.equal(edited.ci, undefined);
  assert.equal(edited.votes, undefined);
  assert.equal(edited.originalMeasurement?.sourceUrl, "#");
  assert.equal(edited.originalMeasurement?.score, first.score);
  assert.equal(edited.originalMeasurement?.votes, first.votes);
  const [renamed] = parseEditableRows([{ ...row, name: second.name }], arena, undefined);
  assert.equal(renamed.ci, undefined);
  assert.equal(renamed.originalIdentity?.name, first.name);
});

test("a changed model, effort, endpoint or tier suspends statistics until identity and score are both restored", () => {
  for (const change of [{ name: second.name }, { name: first.name + " (max)" }, { provider: "OpenRouter" },
    { endpoint: "standard-v2" }, { serviceTier: "标准" }]) {
    const row = preserveMeasurement(first, { ...first, ...change }, arena);
    const restored = read(single(row)).models[0];
    assert.deepEqual(restored.originalMeasurement, sample);
    assert.deepEqual(restored.originalIdentity, { name: first.name, provider: first.provider });
    assert.equal(hasIdentityChange(restored), true);
    assert.equal(hasMeasurementEdit(restored), false);
    assert.equal(restored.ci, undefined);
    assert.equal(restored.votes, undefined);
    assert.match(publicationSource(arena, [restored]), /配置已变更/);
    const scored = preserveMeasurement(restored, { ...first, score: 1500 }, arena);
    assert.equal(scored.ci, undefined);
    assert.equal(scored.originalIdentity, undefined);
    const original = preserveMeasurement(scored, { ...scored, score: sample.score }, arena);
    assert.deepEqual(original, first);
  }
  const label = preserveMeasurement(first, { ...first, name: first.name.toUpperCase() }, arena);
  assert.equal(label.ci, first.ci);
  assert.equal(hasMeasurementEdit(label), false);
  assert.equal(hasIdentityChange(label), false);
  assert.equal(label.originalIdentity?.name, first.name);
});

test("concurrent score restoration, undo and deletion keep an unrelated endpoint and its provenance", () => {
  const changed = preserveMeasurement(first, { ...first, score: 1500 }, arena);
  const endpoint = preserveMeasurement(changed, { ...changed, endpoint: "standard-v2" }, arena);
  const merged = mergeLeaderboardDataset(single(changed), single(first), single(endpoint));
  const undone = previewRankingUndo([{ before: single(first), after: single(changed) }], single(endpoint));
  assert.equal(undone.conflict, false);
  for (const result of [merged, undone.value]) {
    const row = result.models[0];
    assert.equal(row.score, sample.score);
    assert.equal(row.endpoint, endpoint.endpoint);
    assert.equal(row.ci, undefined);
    assert.equal(row.votes, undefined);
    assert.deepEqual(row.originalMeasurement, sample);
  }
  const before = { ...arena, models: [endpoint, second] };
  const removed = single(second);
  const recovered = previewRankingUndo([{ before, after: removed }], { ...removed, title: "其他标签更新" });
  assert.equal(recovered.conflict, false);
  assert.deepEqual(recovered.value.models[0], endpoint);
  assert.equal(recovered.value.title, "其他标签更新");
});

test("only a homogeneous subset of a mixed board adopts a single source in a publication", () => {
  const imported = { name: "人工测试图像模型", provider: "测试厂商", score: 1200, publicApi: null, cost: null, rowId: "extra" };
  const mixed = pastedLeaderboard(arena, { models: [imported], skippedRows: [], unparsedFields: [] }, "append", null);
  const rows = mixed.models.map((row, sourceIndex) => ({ ...row, sourceIndex, selectionKey: row.rowId!, color: "#000000" }));
  const originalOnly = publicationDataset(mixed, rows.slice(0, 2));
  assert.equal(read(originalOnly).sourceUrl, arena.sourceUrl);
  assert.equal(publicationSource(mixed, originalOnly.models), arena.source);
  assert.ok(rankingToMarkdown(mixed, originalOnly.models).includes(arena.sourceUrl));
  const added = publicationDataset(mixed, rows.slice(-1));
  assert.equal(added.source, "用户导入数据");
  assert.equal(added.sourceUrl, "#");
  assert.equal(publicationSource(mixed, rows), mixedSource);
  assert.ok(rankingToMarkdown(mixed, rows).includes(arena.sourceUrl));
  assert.equal(mixed.title, arena.title);
  assert.equal(mixed.sourceUrl, "#");
  const custom = { ...mixed, title: "本次独立复核", source: "手填来源", sourceUrl: arena.sourceUrl };
  assert.equal(publicationDataset(custom, rows.slice(-1)).source, custom.source);
  assert.equal(publicationDataset(custom, rows.slice(-1)).sourceUrl, custom.sourceUrl);
  assert.equal(replacementTitle(custom, [arena]), custom.title);
  assert.equal(replacementTitle({ ...mixed, title: custom.title }, [arena]), custom.title);
  assert.equal(replacementTitle(mixed, [arena]), "自定义榜单");
  const browser = { name: "gemini-4-neon", provider: "Google", score: 95.6, cost: null, publicApi: null };
  const parsed = { models: [browser], metric: "browser", mappedScore: true as const, skippedRows: [], unparsedFields: [] };
  assert.equal(pastedLeaderboard(mixed, parsed, "replace", "desc").title, "自定义榜单");
  assert.equal(pastedLeaderboard(custom, parsed, "replace", "desc").title, custom.title);
});
