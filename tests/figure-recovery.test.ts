import assert from "node:assert/strict";
import { test } from "node:test";
import { ownedFigureUndo } from "../src/app/builder/figure-undo";
import { framePresets } from "../src/shared/figure-frame";
import { figurePresets, readFigureStyle, withFigureFrame } from "../src/shared/figure-style";
import {
  stageFigure, pendingFigures, figureHints, verifyFigure, figureStatus, forgetFigure, type FigureScope,
} from "../src/app/builder/studio/figure-recovery";

const scope: FigureScope = { library: "A", id: "work_1", version: 7, kind: "ranking" };
const saved = readFigureStyle(figurePresets[0].style);
const edited = readFigureStyle(figurePresets[1].style);
const third = readFigureStyle(figurePresets[2].style);
function storage() {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

for (const kind of ["ranking", "matrix"] as const) {
  test(kind + ": style recovery stays in the original library, work, kind, revision and explicit operation", () => {
    const store = storage();
    const original = { ...scope, kind };
    const first = stageFigure(original, saved, edited, store);
    const second = stageFigure(original, saved, third, store);
    assert.ok(first.raw);
    assert.ok(second.raw);
    assert.notEqual(first.intent.operationId, second.intent.operationId);
    assert.equal(pendingFigures(original, store).items.length, 2);
    for (const other of [{ ...original, library: "B" }, { ...original, id: "work_2" },
      { ...original, kind: kind === "ranking" ? "matrix" as const : "ranking" as const }]) {
      assert.equal(pendingFigures(other, store).items.length, 0);
      assert.equal(figureStatus(first, other, saved), "stale");
    }
    assert.equal(figureStatus(first, original, saved), "retry");
    assert.equal(figureStatus(first, original, third), "stale");
    assert.equal(figureStatus(first, { ...original, version: 6 }, saved), "stale");
    assert.equal(figureStatus(first, { ...original, version: 8 }, saved), "stale");
    assert.equal(figureStatus(first, { ...original, version: 8 }, edited), "same");
    assert.equal(forgetFigure(first, store), true);
    assert.throws(() => verifyFigure(first, store));
    assert.equal(forgetFigure(first, store), false);
    assert.deepEqual(pendingFigures(original, store).items, [second]);
    verifyFigure(second, store);
  });
}

test("restore-to-default is distinct from an absent or malformed journal; no stale deletion", () => {
  const store = storage();
  const entry = stageFigure(scope, saved, undefined, store);
  const { items } = pendingFigures(scope, store);
  assert.equal(items[0].intent.after, null);
  assert.equal(figureStatus(items[0], scope, saved), "retry");
  assert.equal(figureStatus(items[0], { ...scope, version: 8 }), "same");
  const key = store.key(0)!;
  const raw = store.getItem(key)!;
  store.setItem(key, raw.slice(0, -2));
  assert.throws(() => verifyFigure(entry, store));
  assert.equal(forgetFigure(entry, store), false);
  assert.equal(pendingFigures(scope, store).items.length, 0);
  assert.ok(pendingFigures(scope, store).issue);
  assert.equal(store.length, 1);
  assert.throws(() => stageFigure(scope, saved, saved, store));
});

test("local quota and disabled storage preserve same-page editing without claiming durable recovery", () => {
  const denied = { ...storage(), setItem() { throw new Error("quota"); } };
  const entry = stageFigure(scope, undefined, edited, denied);
  assert.equal(entry.raw, undefined);
  assert.deepEqual(entry.intent.after, edited);
  assert.equal(figureStatus(entry, scope), "retry");
  const unreadable = { ...storage(), get length(): number { throw new Error("denied"); } };
  assert.ok(pendingFigures(scope, unreadable).issue);
  assert.equal(pendingFigures(undefined, unreadable).issue, "");
});

test("undo belongs only to the confirmed operation in this tab, work and exact revision", () => {
  const confirmedUndo = { workKey: "ranking:work_1", libraryId: "A", version: 8, operationId: "op-test",
    before: saved, after: edited };
  const target = { workKey: "ranking:work_1", libraryId: "A", revision: 8, value: edited, confirmedUndo };
  assert.equal(ownedFigureUndo(target), confirmedUndo);
  assert.equal(ownedFigureUndo({ ...target, value: readFigureStyle(edited) }), confirmedUndo);
  for (const changed of [
    { revision: 9 }, { revision: 10 }, { revision: undefined }, { value: third }, { value: undefined },
    { libraryId: "B" }, { workKey: "ranking:work_2" }, { workKey: "matrix:work_1" }, { libraryId: undefined },
    { confirmedUndo: undefined }, { confirmedUndo: { ...confirmedUndo, operationId: "" } },
    { confirmedUndo: { ...confirmedUndo, before: edited } },
  ]) assert.equal(ownedFigureUndo({ ...target, ...changed }), undefined);
  const clear = { ...confirmedUndo, after: undefined };
  assert.equal(ownedFigureUndo({ ...target, value: undefined, confirmedUndo: clear }), clear);
});

test("same-work pending styles: summaries and download tags are stable and omit private identities", () => {
  const store = storage();
  const first = stageFigure(scope, undefined, readFigureStyle({
    ...saved, localOnly: true, rowColors: [{ id: "private_row", color: "#b11600" }],
  }), store);
  const other = stageFigure(scope, saved, readFigureStyle({ ...saved, background: "#f3f7fc", radius: 0 }), store);
  const reset = stageFigure(scope, saved, undefined, store);
  const labels = figureHints([first, other, reset]);
  const order = figureHints([other, reset, first]);
  assert.deepEqual(labels, order);
  assert.equal(figureHints([first]).size, 0);
  assert.match(labels.get(first)!.label, /行色 #b11600$/);
  assert.match(labels.get(other)!.label, /背景 #f3f7fc · 圆角 0/);
  assert.match(labels.get(reset)!.label, /恢复默认样式/);
  for (const [item, hint] of labels) {
    assert.match(hint.code, /^[0-9a-f]{8}(?:-[1-9]\d*)?$/);
    assert.ok(!hint.label.includes("private_row") && !hint.label.includes(item.intent.operationId));
    verifyFigure(item, store);
  }
  const collide = { ...other, raw: first.raw };
  const a = figureHints([first, collide]);
  assert.notEqual(a.get(first)!.code, a.get(collide)!.code);
  assert.deepEqual(a, figureHints([collide, first]));
});

test("pending summaries distinguish the changed slot from the first color and omit unrelated rows", () => {
  const store = storage();
  const row = { id: "private_A", color: "#bb2233" };
  const other = { id: "private_B", color: "#571923" };
  const both = { ...saved, rowColors: [row, other] };
  const fifth = saved.palette.map((c, i) => i === 4 ? "#174cd4" : c);
  const single = stageFigure(scope, undefined, { ...saved, applied: ["palette"], palette: fifth }, store);
  const multi = stageFigure(scope, both, { ...both, palette: [...fifth, "#912a1b"] }, store);
  const remove = stageFigure(scope, both, { ...saved, rowColors: [other] }, store);
  const clear = stageFigure(scope, both, saved, store);
  const shrink = stageFigure(scope, both, { ...both, palette: saved.palette.slice(0, 3) }, store);
  const changed = stageFigure(scope, both, { ...saved, rowColors: [{ ...other, color: "#472ab2" }, row],
    radius: 0, background: "#664501", fontSize: 25 }, store);
  const whole = stageFigure(scope, undefined, edited, store);
  const all = [single, multi, remove, clear, shrink, changed, whole];
  const hints = figureHints(all);
  const label = (x: typeof single) => hints.get(x)!.label;
  assert.match(label(single), /色板第 5 色 #174cd4$/);
  assert.match(label(multi), /色板第 5 色 #174cd4 等$/);
  assert.match(label(remove), /复位行色$/);
  assert.match(label(clear), /复位行色 2 行$/);
  assert.match(label(shrink), /色板 3 色$/);
  assert.match(label(changed), /行色 #472ab2 · 背景 #664501 · 字号 25 等$/);
  assert.match(label(whole), /整套样式 · 背景 .+ 等$/);
  assert.deepEqual(figureHints(all.slice().reverse()), hints);
  for (const item of all) {
    assert.doesNotMatch(label(item), /private_|#7540da|#bb2233|#571923/);
    verifyFigure(item, store);
  }
});


test("two pending paper edits are identifiable; recovery only belongs to the original library and work", () => {
  const store = storage();
  const [,, report, poster] = framePresets;
  const dark = withFigureFrame(undefined, { ...report.frame, background: "#14182a", radius: 40 });
  const light = withFigureFrame(undefined, { ...poster.frame, background: "#faf0e2", radius: 0 });
  const first = stageFigure(scope, undefined, dark, store);
  const second = stageFigure(scope, undefined, light, store);
  const reset = stageFigure(scope, dark, undefined, store);
  const hints = figureHints([second, first, reset]);
  assert.match(hints.get(first)!.label, /横屏报告 16:9 · #14182a · 圆角 40$/);
  assert.match(hints.get(second)!.label, /竖版海报 9:16 · #faf0e2 · 圆角 0$/);
  assert.match(hints.get(reset)!.label, /恢复原外框$/);
  assert.deepEqual(pendingFigures({ ...scope, library: "B" }, store).items, []);
  assert.deepEqual(pendingFigures(scope, store).items.map(item => item.intent.after), [dark, light, null]);
  assert.equal(figureStatus(first, { ...scope, version: 8 }, light), "stale");
});
