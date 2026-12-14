import assert from "node:assert/strict";
import { test } from "node:test";
import type { RankingDataset } from "../src/shared/ranking";
import { comparisonOptions, comparisonScope, comparisonSlots, readComparison }
  from "../src/app/builder/_overview/published-comparison";

const key = comparisonScope("lib-a", "board", false);

function fixture(): RankingDataset {
  return {
    title: "Test", source: "Synthetic", sourceUrl: "#", metric: "Quality",
    models: Array.from({ length: 9 }, (_, index) => ({
      rowId: "r" + index, name: "Quartz v1 (" + (index % 2 ? "max" : "low") + ")",
      provider: "Synthetic", endpoint: "local-" + Math.floor(index / 2),
      serviceTier: "base", score: index, cost: index === 0 ? null : 0, publicApi: null,
    })),
  };
}

function view(dataset: RankingDataset) {
  return dataset.models.map((row, sourceIndex) => ({
    ...row, sourceIndex, color: "#abc", selectionKey: row.rowId ?? "legacy-" + sourceIndex,
  }));
}

test("two and eight explicit slots survive reordering, score updates and a fresh read without position fallback", async () => {
  const board = fixture();
  const options = await comparisonOptions(key, board, view(board));
  for (const count of [2, 8]) {
    const raw = JSON.stringify(options.slice(0, count).map(item => item.token));
    const reopened = fixture();
    reopened.models.reverse();
    reopened.models[7].score = 42;
    const restored = comparisonSlots(await comparisonOptions(key, reopened, view(reopened)), readComparison(raw));
    assert.deepEqual(restored.map(slot => slot.row?.rowId), board.models.slice(0, count).map(row => row.rowId));
    assert.equal(restored[0].row?.score, 0);
    assert.equal(restored[0].row?.cost, null);
    assert.equal(restored[1].row?.cost, 0);
    assert.equal(restored[1].row?.score, 42);
    assert.ok(!raw.includes("Quartz") && !raw.includes("local-"));
  }
});

test("filtered, deleted, hidden, duplicate and reassigned configurations cannot borrow another slot", async () => {
  const board = fixture();
  const tokens = (await comparisonOptions(key, board, view(board))).slice(0, 8).map(item => item.token);
  for (const action of ["filtered", "deleted", "hidden", "duplicate", "endpoint", "tier", "replacement"]) {
    const changed = fixture();
    if (action === "deleted") changed.models.splice(4, 1);
    if (action === "hidden") changed.models[4].hidden = true;
    if (action === "duplicate") changed.models[8].rowId = "r4";
    if (action === "endpoint") changed.models[4].endpoint = "different";
    if (action === "tier") changed.models[4].name = "Quartz v1 (max)";
    if (action === "replacement") changed.models[4].rowId = "new-row";
    const rows = view(changed).filter(row => action !== "filtered" || row.sourceIndex !== 4);
    const slots = comparisonSlots(await comparisonOptions(key, changed, rows.reverse()), tokens);
    assert.deepEqual(slots.map(slot => slot.row?.rowId), ["r0", "r1", "r2", "r3", undefined, "r5", "r6", "r7"], action);
  }
});

test("a different original configuration cannot inherit a slot; stale projected values cannot display", async () => {
  const board = fixture();
  const row = board.models[0];
  row.originalIdentity = { name: "First (low)", provider: row.provider, endpoint: "original" };
  row.originalMeasurement = { score: 5, cost: 0, source: "Synthetic", sourceUrl: "#" };
  const [pick] = await comparisonOptions(key, board, view(board));
  const stale = view(board);
  stale[0].score = 99;
  stale[1].cost = 12;
  assert.deepEqual((await comparisonOptions(key, board, stale)).map(item => item.row.rowId),
    board.models.slice(2).map(item => item.rowId));
  row.score = 99;
  row.cost = 12;
  const [updated] = await comparisonOptions(key, board, view(board));
  assert.equal(updated.token, pick.token);
  assert.deepEqual([updated.row.score, updated.row.cost], [99, 12]);
  row.originalIdentity = { ...row.originalIdentity, name: "First (max)" };
  const rebound = await comparisonOptions(key, board, view(board));
  assert.equal(comparisonSlots(rebound, [pick.token])[0].row, undefined);
});

test("no identity from bare position; scopes and malformed selections fail closed", async () => {
  const board = fixture();
  const options = await comparisonOptions(key, board, view(board));
  const tokens = options.map(item => item.token);
  for (const scope of [comparisonScope(null, "board", false), comparisonScope("lib-b", "board", false),
    comparisonScope("lib-a", "board", true), comparisonScope("lib-a", "other", false)]) {
    const other = await comparisonOptions(scope, board, view(board));
    assert.equal(comparisonSlots(other, [tokens[0]])[0].row, undefined);
  }
  delete board.models[0].rowId;
  assert.equal((await comparisonOptions(key, board, view(board))).length, 8);
  for (const bad of [tokens, [tokens[0], tokens[0]], ["x"], [5], {}, null]) {
    assert.throws(() => readComparison(JSON.stringify(bad)));
  }
  assert.deepEqual(readComparison(null), []);
});
