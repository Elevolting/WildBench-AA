import assert from "node:assert/strict";
import { test } from "node:test";
import example from "../src/shared/catalog/example.json";
import { defaultLeaderboardStore } from "../src/app/builder/leaderboard-store";
import { multiModelSelection } from "../src/app/builder/_leaderboards/multi-model-selection";
import { selectRankingPublication } from "../src/app/builder/ranking-publication";

const { dataset } = defaultLeaderboardStore(example, "2026-12-12T01:00:00.000Z").boards[0];
const rows = dataset.models.slice(0, 7);
const ids = rows.map(row => {
  assert.ok(row.rowId);
  return row.rowId;
});

test("multi comparison defaults to four rows and keeps explicit identities after a reorder", () => {
  const choices: (readonly string[] | undefined)[] = [];
  const initial = multiModelSelection(rows, undefined, value => choices.push(value));
  assert.deepEqual(initial.sourceRows, rows.slice(0, 4));
  assert.equal(initial.hasPicks, false);
  assert.equal(initial.toggle(6), null);
  assert.deepEqual(choices[0], [...ids.slice(0, 4), ids[6]]);
  const selected = multiModelSelection([...rows].reverse(), choices[0], value => choices.push(value));
  assert.equal(selected.canExport, true);
  assert.deepEqual(selected.selectedIndices, [6, 5, 4, 3, 0]);
  assert.deepEqual(selected.sourceRows, [...rows.slice(0, 4), rows[6]]);
  assert.equal(selected.toggle(0), null);
  assert.deepEqual(choices[1], ids.slice(0, 4));
});

test("Top N and hidden rows reserve missing picks without publishing a partial comparison", () => {
  const saved = [ids[0], ids[6]];
  const changes: (readonly string[] | undefined)[] = [];
  const top = selectRankingPublication(rows, dataset, "visible", "5").displayModels;
  const hidden = selectRankingPublication(rows.map((row, index) => ({ ...row, hidden: index === 6 })), dataset, "visible", "all").displayModels;
  for (const candidates of [top, hidden]) {
    const selection = multiModelSelection(candidates, saved, value => changes.push(value));
    assert.deepEqual(selection.missingIds, [ids[6]]);
    assert.equal(selection.canExport, false);
    assert.deepEqual(selection.sourceRows, []);
    assert.ok(selection.toggle(1));
  }
  assert.equal(changes.length, 0);
  const restored = multiModelSelection(rows, saved, value => changes.push(value));
  assert.deepEqual(restored.sourceRows, [rows[0], rows[6]]);
  restored.clear();
  assert.deepEqual(changes, [undefined]);
});

test("limits, missing identity and duplicate picks never silently change selection", () => {
  const unexpected = () => assert.fail("Unexpected change to a blocked comparison");
  const pair = multiModelSelection(rows, ids.slice(0, 2), unexpected);
  const six = multiModelSelection(rows, ids.slice(0, 6), unexpected);
  assert.ok(pair.toggle(0));
  assert.ok(six.toggle(6));
  assert.ok(pair.toggle(7));
  assert.equal(multiModelSelection(rows.slice(0, 1), undefined, unexpected).canExport, false);
  assert.equal(multiModelSelection(rows.slice(0, 2), undefined, unexpected).canExport, true);
  assert.equal(multiModelSelection(rows, [ids[1], ids[1]], unexpected).canExport, false);
  assert.equal(multiModelSelection(rows, ids, unexpected).canExport, false);
  assert.equal(multiModelSelection(example.models, undefined, unexpected).canExport, false);
});
