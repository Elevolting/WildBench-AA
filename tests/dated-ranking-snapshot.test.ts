import assert from "node:assert/strict";
import { test } from "node:test";
import historical from "../src/shared/catalog/example.json";
import selected from "../src/shared/catalog/aa-intelligence-2026-12-16.json";
import astra from "../src/shared/catalog/aa-astra-2026-12-16.json";
import { builtinSnapshot, snapshotId, snapshotKeys } from "../src/app/builder/_leaderboards/ranking-snapshot";
import { currentExample, astraComparison, CURRENT_EXAMPLE_SNAPSHOT, ASTRA_COMPARISON_SNAPSHOT, CURRENT_EXAMPLE_WORK, datedSubtitleWithoutPrintedSource } from "../src/shared/catalog/ranking-snapshot-data";
import { defaultLeaderboardStore } from "../src/app/builder/leaderboard-store";

test("the undated share alias is immutably the November snapshot, not the current seed", () => {
  assert.deepEqual(builtinSnapshot("default"), historical);
  assert.equal(snapshotId(historical), "default");
  assert.equal(snapshotId(currentExample), CURRENT_EXAMPLE_SNAPSHOT);
  assert.equal(snapshotId(astraComparison), ASTRA_COMPARISON_SNAPSHOT);
  assert.deepEqual(builtinSnapshot(CURRENT_EXAMPLE_SNAPSHOT)?.models, selected.models);
  assert.deepEqual(builtinSnapshot(ASTRA_COMPARISON_SNAPSHOT)?.models, astra.models);
  const now = "2026-12-16T09:30:00Z";
  assert.equal(defaultLeaderboardStore(currentExample, now).activeId, CURRENT_EXAMPLE_WORK);
  assert.equal(defaultLeaderboardStore(historical, now).activeId, "default-example");
});

test("the supplied AA subset preserves counts, provenance, real zeros and missing values", () => {
  const rows = currentExample.models;
  assert.equal(rows.length, 31);
  assert.equal(new Set(snapshotKeys(rows)).size, 31);
  const max = rows.find(r => r.name === "GPT-6.3 Astra (max)")!;
  assert.deepEqual([max.score, max.cost, max.taskMinutes], [64, 6.13, 12.2]);
  assert.equal(rows.filter(r => r.cost === null).length, 1);
  assert.equal(rows.filter(r => r.taskMinutes === undefined).length, 1);
  assert.ok(rows.every(r => r.originalMeasurement?.sourceUrl?.startsWith("https://artificialanalysis.ai/")));
  const scores = rows.map(r => r.score);
  const lo = Math.min(...scores), hi = Math.max(...scores);
  const counts = Array<number>(6).fill(0);
  for (const score of scores) counts[Math.min(5, Math.floor((score-lo)*6/(hi-lo)))]++;
  assert.deepEqual(counts, [5,5,3,4,6,8]);
  assert.equal(astraComparison.models.length, 11);
  assert.ok(astraComparison.models.every(r => !/(?:fast|ultrafast)/i.test(r.name)));
});


test("dated built-in subtitle projection does not remove author text or change saved data", () => {
  assert.deepEqual(datedSubtitleWithoutPrintedSource(currentExample), { primary: { preset: "hidden" } });
  assert.deepEqual(currentExample.studioSubtitle, { primary: { preset: "source" } });
  const text = currentExample.source;
  assert.equal(datedSubtitleWithoutPrintedSource({
    ...currentExample, studioSubtitle: { primary: { preset: "custom", text } },
  }), undefined);
  assert.equal(datedSubtitleWithoutPrintedSource({ ...currentExample, title: "我的作品" }), undefined);
  const manual = { preset: "custom" as const, text };
  assert.deepEqual(datedSubtitleWithoutPrintedSource({
    ...currentExample, studioSubtitle: { ...currentExample.studioSubtitle, secondary: manual },
  }), { primary: { preset: "hidden" }, secondary: manual });
});
