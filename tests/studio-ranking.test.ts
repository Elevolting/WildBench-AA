import { checkMeasurementContext } from "../src/app/builder/ranking-merge";
import assert from "node:assert/strict";
import { test } from "node:test";
import example from "../src/shared/catalog/example.json";
import {
  createBlankDataset, createBoard, defaultLeaderboardStore, deleteBoard, duplicateBoard, parseLeaderboardStore, readableLeaderboards, restoreRemovedBoard,
} from "../src/app/builder/leaderboard-store";
import { captureRankingRedo, captureRemovedEndpoints, previewBoardRedo, previewBoardUndo, previewRankingUndo } from "../src/app/builder/leaderboard-undo";
import { applyRankingEdit } from "../src/app/builder/ranking-edit";
import {
  acknowledgeRankingRedo, acknowledgeRankingUndo, consumeRankingHistory, emptyRankingHistory, recordRankingHistory,
} from "../src/app/builder/studio/_ranking/studio-ranking-history";
import { parseRankingInput } from "../src/app/builder/_leaderboards/ranking-input";
import {
  afterCommittedDraft, applyStudioDraft, editProviderColor, editRankingRow, editStudioRanking, includesRankingChanges, removeRankingRow, updateRankingSaves,
} from "../src/app/builder/studio/_ranking/studio-ranking-session";
import { hasMeasurementEdit, preserveMeasurement } from "../src/shared/score-measurement";

const timestamp = "2026-12-12T05:00:00.000Z";
const initial = defaultLeaderboardStore(example, timestamp);
const { id: boardId, dataset: base } = initial.boards[0];
const [first, ...others] = base.models;

test("ranking fields preserve decimal values, valid zero and missing cost while rejecting malformed numbers", () => {
  assert.deepEqual(parseRankingInput("score", "74.375％", undefined), { value: 74.375 });
  assert.deepEqual(parseRankingInput("score", "1,234.56", undefined), { value: 1234.56 });
  assert.deepEqual(parseRankingInput("cost", "$0", undefined), { value: 0 });
  assert.deepEqual(parseRankingInput("cost", " ", undefined), { value: null });
  assert.deepEqual(parseRankingInput("cost", "€0.000001", "每任务成本（EUR）"), { value: 1e-6 });
  for (const text of ["", "1,5", "1 5", "1%2", "0x10", "1e-999", "1e10"]) {
    assert.ok("error" in parseRankingInput("score", text, undefined), text);
  }
  for (const text of ["1%", "$7.25", "¥4", "-0.01", "1e-7"]) {
    assert.ok("error" in parseRankingInput("cost", text, "每任务成本（EUR）"), text);
  }
  assert.ok("error" in parseRankingInput("cost", "$5", "耗时 (ms)"));
});

test("undo restores a blank board after its first row or title edit", () => {
  const before = createBlankDataset("新榜", base.metric);
  const created = createBoard(initial, before, "blank", timestamp);
  for (const dataset of [{ ...before, models: [first] }, { ...before, title: "新的名称" }]) {
    const edit = { boardId: created.activeId, base: before, dataset };
    const after = applyRankingEdit(created, edit, timestamp).state.boards[1].dataset;
    assert.deepEqual(previewRankingUndo([{ before, after }], after), { value: before, conflict: false });
  }
});

test("undoing a score keeps the other tab's cost and original measurement", () => {
  const scored = preserveMeasurement(first, { ...first, score: 74.375 }, base);
  const after = { ...base, models: [scored, ...others] };
  const costed = preserveMeasurement(scored, { ...scored, cost: 7.25 }, after);
  const latest = { ...after, models: [costed, ...others] };
  const result = previewRankingUndo([{ before: base, after }], latest);
  assert.equal(result.conflict, false);
  const restored = result.value.models[0];
  assert.equal(restored.score, first.score);
  assert.equal(restored.cost, costed.cost);
  assert.equal(hasMeasurementEdit(restored), true);
  assert.deepEqual(restored.originalMeasurement, scored.originalMeasurement);
});

test("a delayed edit survives another tab adding or deleting an unrelated row after reload", () => {
  const scored = preserveMeasurement(first, { ...first, score: 74.375 }, base);
  const edit = { boardId, base, dataset: { ...base, models: [scored, ...others] } };
  const extra = { ...others[0], name: "新模型", rowId: "added" };
  for (const models of [[...base.models, extra], base.models.slice(0, -1)]) {
    const updated = applyRankingEdit(initial, { boardId, base, dataset: { ...base, models } }, timestamp);
    const latest = parseLeaderboardStore(example, timestamp, JSON.stringify(updated.state));
    const result = applyRankingEdit(latest, edit, timestamp);
    assert.deepEqual(result.state.boards[0].dataset.models, [scored, ...models.slice(1)]);
  }
  const removed = applyRankingEdit(initial, { boardId, base, dataset: { ...base, models: others } }, timestamp);
  assert.throws(() => applyRankingEdit(removed.state, edit, timestamp), /另一个标签页/);
  const changed = applyRankingEdit(initial, edit, timestamp);
  assert.throws(() => applyRankingEdit(changed.state, { boardId, base, dataset: { ...base, models: others } }, timestamp), /另一个标签页/);
});

test("a stale lock response cannot clear or replace a newer draft or a different board's failure", () => {
  const original = initial.boards[0];
  const second = createBoard(initial, base, "second", timestamp).boards[1];
  const named = editStudioRanking(original, new Map(), { title: "第一版" });
  const pending = updateRankingSaves(new Map(), { status: "saving", draft: named });
  const revised = editStudioRanking(original, pending, { metric: "新指标" });
  const newer = updateRankingSaves(pending, { status: "saving", draft: revised });
  const other = editStudioRanking(second, newer, { source: "" });
  const both = updateRankingSaves(newer, { status: "saving", draft: other });
  const failed = updateRankingSaves(both, { status: "failed", draft: other, message: "来源为空" });
  assert.equal(updateRankingSaves(failed, { status: "clear", draft: named }), failed);
  assert.equal(updateRankingSaves(failed, { status: "failed", draft: named, message: "旧错误" }), failed);
  assert.equal(revised.base, base);
  assert.equal(revised.dataset.title, named.dataset.title);
  assert.equal(revised.dataset.metric, "新指标");
  const remaining = updateRankingSaves(failed, { status: "clear", draft: revised });
  assert.equal(remaining.size, 1);
  assert.equal(remaining.get(second.id)?.status, "failed");
  assert.equal(pending.get(boardId)?.draft, named);
});

test("row actions resolve the current row ID after a move and never remove the next row twice", () => {
  assert.ok(first.rowId);
  const moved = { ...base, models: [...others, first] };
  const models = editRankingRow(moved, first.rowId, { hidden: true });
  assert.deepEqual(models.slice(0, -1), others);
  assert.equal(models.at(-1)?.hidden, true);
  const removed = removeRankingRow({ ...moved, models }, first.rowId);
  assert.deepEqual(removed, others);
  const rowId = first.rowId;
  assert.throws(() => removeRankingRow({ ...base, models: removed }, rowId), /已移除/);
  assert.throws(() => removeRankingRow({ ...base, models: [first] }, rowId), /至少保留/);
});

test("only typing in the same field groups undo steps, and intervening external edits separate them", () => {
  const renamed = { ...base, title: "改" };
  const continued = { ...renamed, title: "改名" };
  const changed = { ...continued, metric: "新指标" };
  const external = { ...changed, source: "其他标签页" };
  const final = { ...external, metric: "新指标 2" };
  const first = recordRankingHistory(emptyRankingHistory, { before: base, after: renamed }, 1);
  const typed = recordRankingHistory(first, { before: renamed, after: continued }, 100);
  assert.deepEqual(typed.edits, [{ before: base, after: continued }]);
  const metric = recordRankingHistory(typed, { before: continued, after: changed }, 200);
  const last = recordRankingHistory(metric, { before: external, after: final }, 300);
  assert.equal(last.available, 3);
  assert.deepEqual(previewRankingUndo(last.edits, final), { value: { ...base, source: external.source }, conflict: false });
  const remaining = consumeRankingHistory(last, last.edits.slice(-1));
  assert.equal(remaining.available, 2);
  assert.deepEqual(remaining.edits, metric.edits);
});

test("one locked write keeps independent undo boundaries and never restores another tab's metadata", () => {
  const board = initial.boards[0];
  const typing = editStudioRanking(board, new Map(), { metric: "指" });
  const first = updateRankingSaves(new Map(), { status: "saving", draft: typing });
  const metric = editStudioRanking(board, first, { metric: "指标" });
  const second = updateRankingSaves(first, { status: "saving", draft: metric });
  const source = editStudioRanking(board, second, { source: "独立来源" });
  assert.equal(source.steps.length, 2);
  const external = applyRankingEdit(initial, { boardId, base, dataset: { ...base, title: "另一个标签页" } }, timestamp);
  const update = applyStudioDraft(external.state, source, timestamp);
  const after = update.state.boards[0].dataset;
  const steps = update.edits;
  assert.equal(steps.length, 2);
  assert.deepEqual(previewRankingUndo(steps.slice(-1), after), {
    value: { ...base, title: "另一个标签页", metric: "指标" }, conflict: false,
  });
  assert.deepEqual(previewRankingUndo(steps, after), { value: external.state.boards[0].dataset, conflict: false });
  assert.deepEqual(applyStudioDraft(update.state, source, timestamp).edits, []);
});

test("a cell commit and a later cost change keep two undo steps while preserving another tab's title", () => {
  const board = initial.boards[0];
  const score = editStudioRanking(board, new Map(), { models: editRankingRow(base, first.rowId!, { score: 78.125 }) });
  const pending = updateRankingSaves(new Map(), { status: "saving", draft: score });
  const cost = editStudioRanking(board, pending, { models: editRankingRow(score.dataset, first.rowId!, { cost: 2.875 }) });
  const external = applyRankingEdit(initial, { boardId, base, dataset: { ...base, title: "他页标题" } }, timestamp).state;
  const saved = applyStudioDraft(external, cost, timestamp);
  const after = saved.state.boards[0].dataset;
  assert.equal(saved.edits.length, 2);
  assert.deepEqual(previewRankingUndo(saved.edits.slice(-1), after).value, { ...score.dataset, title: "他页标题" });
  assert.deepEqual(previewRankingUndo(saved.edits, after), { value: external.boards[0].dataset, conflict: false });
  const written = applyStudioDraft(external, score, timestamp);
  const remaining = applyStudioDraft(written.state, afterCommittedDraft(cost, score), timestamp);
  assert.equal(remaining.edits.length, 1);
  assert.deepEqual(remaining.state, saved.state);
});

test("provider colors share the data transaction, preserve concurrent colors and stay separate from undo", () => {
  const board = initial.boards[0];
  const color = editProviderColor(board, new Map(), first.provider, "#123456");
  assert.equal(color.dataset, base);
  const concurrent = applyRankingEdit(initial, {
    boardId, base, dataset: base, colors: { base: {}, draft: { [others[0].provider]: "#234567" } },
  }, timestamp).state;
  const written = applyStudioDraft(concurrent, color, timestamp);
  assert.deepEqual(written.edits, []);
  assert.deepEqual(written.state.boards[0].customColors, { [first.provider]: "#123456", [others[0].provider]: "#234567" });
  const pending = updateRankingSaves(new Map(), { status: "saving", draft: color });
  const scored = editStudioRanking(board, pending, { models: editRankingRow(base, first.rowId!, { score: 78.125 }) });
  const together = applyStudioDraft(concurrent, scored, timestamp);
  assert.equal(together.edits.length, 1);
  assert.deepEqual(previewBoardUndo(together.edits, together.state.boards[0]).value, written.state.boards[0]);
  assert.deepEqual(applyStudioDraft(written.state, afterCommittedDraft(scored, color), timestamp), together);
});

test("a queued color can replace its own completed write but cannot overwrite another tab's color", () => {
  const board = initial.boards[0];
  const firstColor = editProviderColor(board, new Map(), first.provider, "#123456");
  const pending = updateRankingSaves(new Map(), { status: "saving", draft: firstColor });
  const changed = editProviderColor(board, pending, first.provider, "#234567");
  const saved = applyStudioDraft(initial, firstColor, timestamp);
  assert.throws(() => applyStudioDraft(saved.state, changed, timestamp), /厂商颜色已在另一个标签页修改/);
  const next = afterCommittedDraft(changed, firstColor);
  const updated = applyStudioDraft(saved.state, next, timestamp);
  assert.deepEqual(updated.state.boards[0].customColors, { [first.provider]: "#234567" });
  assert.deepEqual(updated.state, applyStudioDraft(initial, changed, timestamp).state);
  assert.equal(applyStudioDraft(updated.state, next, timestamp).state, updated.state);
});

test("typing back to the initial title while the first write finishes still saves the correction", () => {
  const board = initial.boards[0];
  const title = editStudioRanking(board, new Map(), { title: "先保存的标题" });
  const pending = updateRankingSaves(new Map(), { status: "saving", draft: title });
  const restored = editStudioRanking(board, pending, { title: base.title });
  assert.equal(applyStudioDraft(initial, restored, timestamp).state, initial);
  const saved = applyStudioDraft(initial, title, timestamp);
  const next = applyStudioDraft(saved.state, afterCommittedDraft(restored, title), timestamp);
  assert.equal(next.state.boards[0].dataset.title, base.title);
  assert.equal(next.edits.length, 1);
});

test("a corrected conflict does not replay the rejected value or undo a peer's measurement", () => {
  const board = initial.boards[0];
  const rejected = editStudioRanking(board, new Map(), { models: editRankingRow(base, first.rowId!, { score: 71 }) });
  const peer = editStudioRanking(board, new Map(), { models: editRankingRow(base, first.rowId!, { score: 79 }) });
  const latest = applyStudioDraft(initial, peer, timestamp).state;
  assert.throws(() => applyStudioDraft(latest, rejected, timestamp), /另一个标签页/);
  const pending = updateRankingSaves(new Map(), { status: "saving", draft: rejected });
  const failed = updateRankingSaves(pending, { status: "failed", draft: rejected, message: "冲突" });
  const corrected = editStudioRanking(latest.boards[0], failed, {
    models: editRankingRow(rejected.dataset, first.rowId!, { score: 79 }),
  });
  const staged = updateRankingSaves(failed, { status: "saving", draft: corrected });
  const renamed = editStudioRanking(latest.boards[0], staged, { metric: "更正后指标" });
  const result = applyStudioDraft(latest, renamed, timestamp);
  assert.equal(result.edits.length, 1);
  assert.equal(result.state.boards[0].dataset.metric, "更正后指标");
  const undo = previewRankingUndo(result.edits, result.state.boards[0].dataset);
  assert.deepEqual(undo, { value: latest.boards[0].dataset, conflict: false });
});

test("undo never targets an unfinished required field in a queued transaction", () => {
  const board = initial.boards[0];
  const empty = editStudioRanking(board, new Map(), { title: "" });
  const first = updateRankingSaves(new Map(), { status: "saving", draft: empty });
  const metric = editStudioRanking(board, first, { metric: "每任务耗时" });
  const second = updateRankingSaves(first, { status: "saving", draft: metric });
  const fixed = editStudioRanking(board, second, { title: "用时" });
  const result = applyStudioDraft(initial, fixed, timestamp);
  assert.equal(result.edits.length, 1);
  assert.deepEqual(previewRankingUndo(result.edits, result.state.boards[0].dataset), { value: base, conflict: false });
});

test("a queued paste acknowledges its own rows only if the lock actually committed them", () => {
  const board = initial.boards[0];
  const requested = editStudioRanking(board, new Map(), { models: others });
  const pending = updateRankingSaves(new Map(), { status: "saving", draft: requested });
  const renamed = editStudioRanking(board, pending, { title: "后续输入" });
  const committed = applyRankingEdit(initial, renamed, timestamp).state.boards[0].dataset;
  assert.ok(includesRankingChanges(base, requested.dataset, committed));
  const replaced = editStudioRanking(board, pending, { models: [first] });
  const superseded = applyRankingEdit(initial, replaced, timestamp).state.boards[0].dataset;
  assert.equal(includesRankingChanges(base, requested.dataset, superseded), false);
});

test("an appended row is acknowledged after a later cell edit but not after complete replacement", () => {
  const imported = { ...first, rowId: "pasted-row", score: 74.375 };
  const request = { ...base, models: [...base.models, imported] };
  const later = { ...request, models: editRankingRow(request, first.rowId!, { score: 81.875 }) };
  assert.ok(includesRankingChanges(base, request, later));
  assert.equal(includesRankingChanges(base, request, base), false);
});

test("a stale deletion cannot remove a changed board or the last board left by another tab", () => {
  const pair = duplicateBoard(initial, boardId, "copy", timestamp);
  const [original, copy] = pair.boards;
  const changed = applyRankingEdit(pair, {
    boardId: copy.id, base: copy.dataset, dataset: { ...copy.dataset, title: "已修改副本" },
  }, copy.updatedAt);
  assert.throws(() => deleteBoard(changed.state, copy), /已变化/);
  assert.throws(() => deleteBoard(pair, original), /已变化/);
  const remaining = deleteBoard(pair, copy);
  assert.throws(() => deleteBoard(remaining, original), /仅剩一张/);
  assert.throws(() => deleteBoard(remaining, copy), /已在另一个标签页删除/);
  assert.deepEqual(remaining.boards, [original]);
});

test("undo restores a deleted arrow endpoint but preserves a new choice from another tab", () => {
  const from = first.rowId;
  const to = others[0].rowId;
  const replacement = others[1].rowId;
  assert.ok(from && to && replacement);
  const original = { ...initial.boards[0], generationArrow: { enabled: true, from, to } };
  const state = { ...initial, boards: [original] };
  const next = applyRankingEdit(state, { boardId, base, dataset: { ...base, models: others } }, timestamp);
  const deleted = next.state.boards[0];
  assert.equal(deleted.generationArrow?.from, "");
  const edits = captureRemovedEndpoints([{ before: base, after: deleted.dataset }], original.generationArrow);
  const restored = previewBoardUndo(edits, deleted);
  assert.deepEqual(restored, { value: original, conflict: false });
  const selected = { enabled: true, from: replacement, to };
  const updated = previewBoardUndo(edits, { ...deleted, generationArrow: selected });
  assert.deepEqual(updated.value.generationArrow, selected);
  assert.equal(updated.conflict, false);
  const reverse = previewBoardUndo([{ before: deleted.dataset, after: base }], original);
  assert.equal(reverse.conflict, true);
});

test("partial recovery only accepts the inspected raw store and preserves a readable duplicate ID", () => {
  const board = initial.boards[0];
  const damaged = { ...board, dataset: { ...board.dataset, models: [{ ...first, score: "invalid" }] } };
  const raw = JSON.stringify({ activeId: board.id, boards: [damaged, board] });
  const parsed = parseLeaderboardStore(example, timestamp, raw);
  assert.deepEqual(parsed.recovery?.counts, { readable: 1, damaged: 1 });
  assert.equal(parsed.recovery?.raw, raw);
  assert.throws(() => readableLeaderboards(parsed, JSON.stringify(initial)), /已变化/);
  const restored = readableLeaderboards(parsed, raw);
  assert.equal(restored.recovery, undefined);
  assert.equal(restored.boards[0].dataset.title, board.dataset.title);
  assert.equal(restored.boards[0].dataset.models[0].score, first.score);
  assert.equal(parsed.recovery?.raw, raw);
});

test("a completely unreadable store cannot be replaced by the displayed example", () => {
  for (const raw of ["", "null", "{}", "{", '{"boards":[]}', '{"boards":[{"id":"lost"}]}']) {
    const parsed = parseLeaderboardStore(example, timestamp, raw);
    assert.equal(parsed.recovery?.raw, raw);
    assert.throws(() => readableLeaderboards(parsed, raw), /没有可直接恢复的榜单/);
  }
});


test("storage rejects underflow and overflow before either can be mistaken for a zero or missing quote", () => {
  const original = defaultLeaderboardStore(example, timestamp);
  const text = JSON.stringify(original);
  const firstCost = `"cost":${original.boards[0].dataset.models[0].cost}`;
  for (const invalid of ["1e-999", "1e999"]) {
    const raw = text.replace(firstCost, `"cost":${invalid}`);
    const result = parseLeaderboardStore(example, timestamp, raw);
    assert.equal(result.recovery?.raw, raw);
    assert.match(result.recovery.reason, /cost/);
  }
  assert.equal(parseLeaderboardStore(example, timestamp, text.replace(firstCost, '"cost":0e-999')).recovery, undefined);
});

test("restoring a deleted work keeps its position without overwriting new works or an occupied ID", () => {
  const original = defaultLeaderboardStore(example, timestamp);
  const pair = duplicateBoard(original, original.activeId, "removed", timestamp);
  const removed = { board: pair.boards[1], index: 1 };
  const after = deleteBoard(pair, removed.board);
  const concurrent = duplicateBoard(after, original.activeId, "newer", timestamp);
  const restored = restoreRemovedBoard(concurrent, removed);
  assert.equal(restored.activeId, "removed");
  assert.deepEqual(restored.boards, [...pair.boards, concurrent.boards[1]]);
  assert.throws(() => restoreRemovedBoard(restored, removed), /已存在/);
});


test("undo reinserts removed runs without displacing a peer's reordered and newly added rows", () => {
  const [a, b, c, d, e, f, g] = base.models;
  const peer = { ...a, name: "New", rowId: "only-peer" };
  const before = { ...base, models: [a, b, c, d, e, f, g] };
  const after = { ...base, models: [b, e, f] };
  const latest = { ...base, models: [e, peer, b, f] };
  const result = previewRankingUndo([{ before, after }], latest);
  assert.equal(result.conflict, false);
  assert.deepEqual(result.value.models, [e, peer, a, b, c, d, f, g]);
  assert.deepEqual(latest.models, [e, peer, b, f]);
});

test("a concurrent edit cannot reinterpret a measurement under a different metric or cost denominator", () => {
  const priced = { ...base, models: editRankingRow(base, first.rowId!, { cost: 4.125 }) };
  const perToken = { ...base, costLabel: "每百万 Token（USD）" };
  const elapsed = { ...base, metric: "耗时（秒）" };
  const scored = { ...base, models: editRankingRow(base, first.rowId!, { score: 74.375 }) };
  for (const [amount, heading] of [[priced, perToken], [scored, elapsed]]) {
    assert.throws(() => checkMeasurementContext(base, amount, heading), /核对.*指标和单位/);
    assert.throws(() => checkMeasurementContext(base, heading, amount), /核对.*指标和单位/);
    assert.throws(() => previewRankingUndo([{ before: base, after: amount }], { ...heading, models: amount.models }), /核对.*指标和单位/);
  }
  assert.doesNotThrow(() => checkMeasurementContext(base, priced, elapsed));
  assert.doesNotThrow(() => checkMeasurementContext(base, scored, perToken));
  assert.doesNotThrow(() => checkMeasurementContext(base, priced, { ...base, costLabel: "每任务成本(USD)" }));
});

test("ranking redo restores the exact undone step, never replacing a divergent dataset", () => {
  const original = initial.boards[0];
  const a = { ...base, title: "合成甲" };
  const b = { ...a, metric: "合成乙" };
  const ea = { before: base, after: a }, eb = { before: a, after: b };
  const board = (dataset: typeof base) => ({ ...original, dataset });
  const rb = captureRankingRedo(eb, board(b), board(a));
  const ra = captureRankingRedo(ea, board(a), board(base));
  const h0 = recordRankingHistory(recordRankingHistory(emptyRankingHistory, ea, 1), eb, 2);
  const h1 = acknowledgeRankingUndo(acknowledgeRankingUndo(h0, rb), ra);
  assert.equal(h1.available, 0);
  assert.deepEqual(h1.future, [rb, ra]);
  assert.deepEqual(previewBoardRedo(ra, board(base)), { value: board(a), conflict: false });
  const h2 = acknowledgeRankingRedo(h1, ra);
  assert.deepEqual(previewBoardRedo(rb, board(a)), { value: board(b), conflict: false });
  assert.equal(acknowledgeRankingRedo(h2, rb).available, 2);
  const divergent = board({ ...a, source: "另一标签独立来源" });
  assert.deepEqual(previewBoardRedo(rb, divergent), { value: divergent, conflict: true });
  assert.deepEqual(recordRankingHistory(h1, { before: base, after: divergent.dataset }, 9).future, []);
});
