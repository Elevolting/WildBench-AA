import assert from "node:assert/strict";
import { test } from "node:test";
import { figureBrushDestination, figureBrushKey, PresetNameError, presetColors, presetLabels, presetScope, presetSearchText, presetExamples, presetUse, readShelf, updateShelf } from "../src/app/builder/figure-presets";
import { figurePresets, mergePreset, readFigureStyle } from "../src/shared/figure-style";

function memoryShelf() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, raw: string) => { values.set(key, raw); },
  };
}

test("personal styles are browser + library scoped; a reusable copy contains no work identities", async () => {
  const store = memoryShelf();
  const sheet = readShelf("A", store);
  const original = readFigureStyle({ ...figurePresets[1].style, rowColors: [{ id: "row-A", color: "#203040" }],
    series: [{ id: "series-B", lineStyle: "dotted", pointShape: "square" }] });
  const { id } = await updateShelf(sheet, { type: "add", name: "  月光  ", style: original }, store);
  const after = readShelf("A", store);
  assert.equal(after.items[0].id, id);
  assert.equal(after.items[0].name, "月光");
  assert.doesNotMatch(after.raw!, /row-A|series-B/);
  assert.equal(original.rowColors?.[0].id, "row-A");
  assert.deepEqual(after.items[0].style, figurePresets[1].style);
  assert.equal(readShelf(undefined, store).items.length, 0);
  assert.equal(readShelf("B", store).items.length, 0);
  assert.equal(readShelf("A", memoryShelf()).items.length, 0);
  const applied = readFigureStyle(after.items[0].style);
  const renamed = await updateShelf(after, { type: "rename", id, name: "月食" }, store);
  assert.equal(renamed.shelf.items[0].id, id);
  assert.equal(readShelf("A", store).items[0].name, "月食");
  await updateShelf(renamed.shelf, { type: "delete", id }, store);
  assert.equal(readShelf("A", store).items.length, 0);
  assert.deepEqual(applied, figurePresets[1].style);
});

test("concurrent personal preset writes, stale deletion and collisions never replace the winner", async () => {
  const store = memoryShelf();
  const sheet = readShelf("race", store);
  const save = (name: string) => updateShelf(sheet, { type: "add", style: figurePresets[0].style, name }, store);
  const attempts = await Promise.allSettled([save("A"), save("B")]);
  assert.equal(attempts.filter(a => a.status === "fulfilled").length, 1);
  const won = readShelf("race", store);
  const first = won.items[0];
  assert.equal(won.items.length, 1);
  await assert.rejects(updateShelf(sheet, { type: "delete", id: first.id }, store), /刷新预设/);
  for (const name of [first.name, figurePresets[0].name]) {
    await assert.rejects(updateShelf(won, { type: "add", name, style: first.style }, store), /已使用/);
  }
  await assert.rejects(updateShelf(won, { type: "delete", id: "classic" }, store), /找不到/);
  assert.equal(store.getItem(won.key), won.raw);
});

test("invalid or full storage fails without clearing existing presets", async () => {
  const store = memoryShelf();
  const sheet = readShelf("failed", store);
  const full = { ...store, setItem() { throw new Error("quota"); } };
  await assert.rejects(updateShelf(sheet, { type: "add", name: "A", style: figurePresets[0].style }, full), /quota/);
  assert.equal(store.getItem(sheet.key), null);
  store.setItem(sheet.key, "not JSON");
  assert.throws(() => readShelf("failed", store));
  assert.equal(store.getItem(sheet.key), "not JSON");
});

test("pasted preset names cannot create blank or indistinguishable actions; old aliases remain readable", async () => {
  const store = memoryShelf();
  const style = figurePresets[0].style;
  const { shelf } = await updateShelf(readShelf("labels", store), { type: "add", name: "流云 蓝", style }, store);
  for (const name of ["流云   蓝", "流\u200b云 蓝", "AA   经典"]) {
    await assert.rejects(updateShelf(shelf, { type: "add", name, style }, store), /已使用/);
  }
  await assert.rejects(updateShelf(shelf, { type: "add", name: "\u200b", style }, store), /可见字符/);
  assert.equal(store.getItem(shelf.key), shelf.raw);

  const id = "my-" + crypto.randomUUID();
  const legacy = JSON.stringify([...shelf.items, { id, name: "流云   蓝", style }]);
  store.setItem(shelf.key, legacy);
  const old = readShelf("labels", store);
  assert.equal(old.raw, legacy);
  assert.equal(old.items.length, 2);
  const names = presetLabels(old.items);
  assert.notEqual(names.get(old.items[0].id), names.get(id));
  assert.equal(store.getItem(old.key), legacy);
  await assert.rejects(updateShelf(old, { type: "rename", id, name: "流\u200b云 蓝" }, store), /已使用/);
  const family = "晴空 👨‍👩‍👧";
  const renamed = await updateShelf(old, { type: "rename", id, name: family }, store);
  assert.deepEqual(renamed.shelf.items.map(item => item.name), ["流云 蓝", family]);
  assert.equal(renamed.shelf.items[1].id, id);
});

test("a partial style advertises only saved channels, never placeholder colors", async () => {
  const store = memoryShelf();
  const style = readFigureStyle({ ...figurePresets[0].style, fontWeight: 700, applied: ["fontWeight"] });
  const { shelf } = await updateShelf(readShelf("scope", store), { type: "add", name: "加粗", style }, store);
  const saved = readShelf("scope", store).items[0].style;
  assert.deepEqual(saved, shelf.items[0].style);
  assert.equal(presetScope(saved), "只调：字重");
  assert.deepEqual(presetColors(saved), []);
  const withGrid = readFigureStyle({ ...style, applied: ["fontWeight", "grid"], grid: "#375688" });
  assert.deepEqual(presetColors(withGrid), ["#375688"]);
});

test("only name feedback is obsolete when a user types a new preset name", async () => {
  const store = memoryShelf();
  const sheet = readShelf("messages", store);
  const add = (name: string) => ({ type: "add" as const, name, style: figurePresets[1].style });
  const { shelf } = await updateShelf(sheet, add("浅水"), store);
  for (const name of ["浅水", " ", "\u200b", "长".repeat(49)]) {
    await assert.rejects(updateShelf(shelf, add(name), store), PresetNameError);
  }
  await assert.rejects(updateShelf(sheet, add("满月"), store),
    error => error instanceof Error && !(error instanceof PresetNameError) && /刷新预设/.test(error.message));
  const full = { ...store, setItem() { throw new Error("quota"); } };
  await assert.rejects(updateShelf(shelf, add("满月"), full),
    error => error instanceof Error && !(error instanceof PresetNameError) && error.message === "quota");
  assert.equal(store.getItem(shelf.key), shelf.raw);
});

test("a pasted break is not part of a visible search term, but joined emoji remain distinct", () => {
  assert.equal(presetSearchText("流\u200b云 Ａ"), presetSearchText("流云 a"));
  assert.equal(presetSearchText("  ＃ＢＣ４  "), "#bc4");
  assert.notEqual(presetSearchText("👨‍👩‍👧"), presetSearchText("👨👩👧"));
});

test("sparse presets describe the current chart without losing fields for other views", () => {
  const classic = figurePresets[0].style;
  assert.deepEqual(presetUse("plain", classic), { elsewhere: false, label: "" });
  const only = readFigureStyle({ ...classic, applied: ["distribution"], distribution: "#b52546" });
  assert.equal(presetExamples(only), "分布图");
  assert.deepEqual(presetUse("bars", only), { elsewhere: true, label: "本图不使用：分布条" });
  assert.deepEqual(presetUse("distribution", only), { elsewhere: false, label: "只调：分布条" });
  const mixed = readFigureStyle({ ...only, applied: ["distribution", "fontWeight"] });
  assert.deepEqual(presetUse("bars", mixed), { elsewhere: false, label: "本图：字重；其他视图：分布条" });
  assert.deepEqual(mixed.applied, ["distribution", "fontWeight"]);
  const shape = readFigureStyle({ ...classic, applied: ["lineStyle", "pointShape"] });
  assert.equal(presetUse("series", shape).label, "只调：线型、点形");
  assert.equal(presetUse("scatter", shape).label, "本图：点形；其他视图：线型");
  assert.equal(presetUse("matrix", shape).elsewhere, true);
});

test("format brush copies only destination-visible globals, preserving target overrides", () => {
  const a = readFigureStyle({ ...figurePresets[1].style,
    rowColors: [{ id: "row-A", color: "#203040" }], series: [{ id: "series-A", lineStyle: "dotted" }] });
  const b = readFigureStyle({ ...figurePresets[0].style,
    rowColors: [{ id: "row-B", color: "#345678" }], series: [{ id: "series-B", lineStyle: "dashed" }] });
  const brush = figureBrushDestination("bars", a, b);
  assert.ok(brush.next && brush.available.includes("text"));
  assert.ok(brush.skipped.includes("lineStyle"));
  const next = mergePreset(b, brush.next);
  assert.equal(next.text, a.text);
  assert.equal(next.lineStyle, b.lineStyle);
  assert.deepEqual(next.rowColors, b.rowColors);
  assert.deepEqual(next.series, b.series);
  assert.doesNotMatch(JSON.stringify(brush.next), /row-A|series-A/);
  assert.notEqual(figureBrushKey("library-A"), figureBrushKey("library-B"));
  assert.notEqual(figureBrushKey("library-A"), figureBrushKey());
});
