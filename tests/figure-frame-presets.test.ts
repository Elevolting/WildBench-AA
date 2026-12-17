import assert from "node:assert/strict";
import { test } from "node:test";
import { figureEmphasisForRows, nativeFigureTableRowKey, galleryFigureTableRowKey, figureHeaderGroupRuns, figureHeaderUnit, updateFigureLayouts, figureDecimalParts, figureDecimalTail, activeFigurePaper, unframedTable, figureColumnVisualOrder, portableFigureFrame, figureRankColumnOptions, figureVisibleColumnIndices, figureRankColumnKey, nativeMatrixFigureColumnKey, nativeMatrixFigureUnit, figureTablePreset, framePresets, parseFigureFrame, readFigureFrame, tableDensityPresets } from "../src/shared/figure-frame";
import { FramePresetNameError, readFrameShelf, updateFrameShelf } from "../src/app/builder/figure-frame-presets";

function memory() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}
const add = (name: string, background = "#162537", radius = 12) =>
  ({ type: "add" as const, name, frame: { ...framePresets[0].frame, background, radius } });

test("identically named personal frames remain independent across libraries and browser-only editing", async () => {
  const storage = memory();
  const A = () => readFrameShelf("A", storage);
  const B = () => readFrameShelf("B", storage);
  const a = await updateFrameShelf(A(), add("  年报  "), () => "A", storage);
  const b = await updateFrameShelf(B(), add("年报", "#ffffff", 0), () => "B", storage);
  assert.notEqual(a.id, b.id);
  assert.equal(a.shelf.items[0].name, b.shelf.items[0].name);
  assert.deepEqual(A().items[0].frame, add("年报").frame);
  assert.deepEqual(B().items[0].frame, add("年报", "#ffffff", 0).frame);
  assert.equal(readFrameShelf(undefined, storage).raw, null);
  assert.equal(readFrameShelf("A", memory()).raw, null);
  await assert.rejects(updateFrameShelf(a.shelf, { type: "delete", id: a.id }, () => "B", storage), /工作库已切换/);
  await assert.rejects(updateFrameShelf(b.shelf, { type: "delete", id: a.id }, () => "B", storage), /找不到/);
  assert.equal(A().raw, a.shelf.raw);
  assert.equal(B().raw, b.shelf.raw);
  const applied = structuredClone(a.shelf.items[0].frame);
  await updateFrameShelf(a.shelf, { type: "delete", id: a.id }, () => "A", storage);
  assert.deepEqual(applied, add("年报").frame);
  assert.equal(B().raw, b.shelf.raw);
});

test("an old dialog cannot delete or rename after a change and a change back; never save mutated preview data", async () => {
  const store = memory();
  const load = () => readFrameShelf("race", store);
  const start = load();
  const results = await Promise.allSettled(["一", "二"].map(name => updateFrameShelf(start, add(name), undefined, store)));
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const stale = load();
  const { id, name } = stale.items[0];
  const tab = load();
  Object.assign(tab.items[0].frame, { radius: 0, background: "#ffffff" });
  const renamed = await updateFrameShelf(tab, { type: "rename", id, name: "临时" }, undefined, store);
  assert.deepEqual(renamed.shelf.items[0].frame, add("").frame);
  const back = await updateFrameShelf(load(), { type: "rename", id, name }, undefined, store);
  assert.deepEqual(stale.items, back.shelf.items);
  assert.notEqual(stale.raw, back.shelf.raw);
  await assert.rejects(updateFrameShelf(stale, { type: "rename", id, name: "其他" }, undefined, store), /刷新/);
  await assert.rejects(updateFrameShelf(stale, { type: "delete", id }, undefined, store), /刷新/);
  assert.equal(load().raw, back.shelf.raw);
});

test("invalid names, quota failure and unreadable shelves leave the stored bytes unchanged", async () => {
  const store = memory();
  const load = () => readFrameShelf("bad", store);
  const { shelf } = await updateFrameShelf(load(), add("晴空 A"), undefined, store);
  for (const name of ["晴空  a", "晴空 Ａ", "晴\u200b空 A", "\u200b", framePresets[0].name]) {
    await assert.rejects(updateFrameShelf(shelf, add(name), undefined, store), FramePresetNameError);
  }
  const full = { ...store, setItem() { throw new Error("quota"); } };
  await assert.rejects(updateFrameShelf(shelf, add("月夜"), undefined, full), /quota/);
  assert.equal(load().raw, shelf.raw);
  for (const broken of ["[", "null", JSON.stringify({ revision: crypto.randomUUID(), items: [
    { ...shelf.items[0], frame: { ...shelf.items[0].frame, radius: -1 } },
  ] })]) {
    store.setItem(shelf.key, broken);
    assert.throws(load, /无法读取/);
    assert.equal(store.getItem(shelf.key), broken);
  }
});

test("a busy A shelf cannot block or redirect a save to B", async () => {
  const store = memory();
  const a = readFrameShelf("A", store);
  const b = readFrameShelf("B", store);
  await navigator.locks.request(a.key, async () => {
    await assert.rejects(updateFrameShelf(a, add("封面"), () => "A", store), /刷新/);
    const saved = await updateFrameShelf(b, add("封面"), () => "B", store);
    assert.equal(readFrameShelf("B", store).raw, saved.shelf.raw);
  });
  assert.equal(readFrameShelf("A", store).raw, null);
  assert.equal(readFrameShelf(undefined, store).raw, null);
});


test("figure table density is optional, canonical and reusable without changing legacy frame bytes", async () => {
  const old = framePresets[3].frame;
  assert.equal(JSON.stringify(readFigureFrame(old)), JSON.stringify(old));
  assert.deepEqual(tableDensityPresets.map(x => x.rowHeight), [24, 32, 44, 56, 72]);
  const table = { ...figureTablePreset("compact"), rowHeight: 36, rankGap: 2 };
  const saved = { ...old, table };
  assert.deepEqual(readFigureFrame(saved), saved);
  for (const next of [{ ...table, paddingY: -1 }, { ...table, rankGap: 1.5 },
    { ...table, headerHeight: null }, { ...table, density: "author text" },
    { ...table, sourceKey: "raw dataset" }]) {
    assert.throws(() => readFigureFrame({ ...old, table: next }), /表格/);
  }
  const store = memory();
  await updateFrameShelf(readFrameShelf("density", store),
    { type: "add", name: "群聊竖榜", frame: saved }, () => "density", store);
  assert.deepEqual(readFrameShelf("density", store).items[0].frame.table, table);
  assert.deepEqual(readFrameShelf("other", store).items, []);
});


test("rank heading overrides are work-local and bind to compatible measure semantics", async () => {
  const measure = { label: "很长的指标名", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: false };
  const key = figureRankColumnKey(measure);
  assert.notEqual(key, figureRankColumnKey({ ...measure, unit: "s" }));
  assert.notEqual(key, figureRankColumnKey({ ...measure, better: "higher" }));
  const column = { key, alias: "时延", width: 142 };
  const work = { ...framePresets[3].frame, table: figureTablePreset("compact"), rankColumns: [column] };
  assert.deepEqual(readFigureFrame(work), work);
  for (const bad of [{ ...column, width: 361 }, { ...column, alias: " " }, { key }, { ...column, secret: "meta" }]) {
    assert.throws(() => readFigureFrame({ ...work, rankColumns: [bad] }));
  }
  assert.throws(() => readFigureFrame({ ...work, rankColumns: [column, column] }));
  const storage = memory();
  await updateFrameShelf(readFrameShelf("column", storage),
    { type: "add", name: "分享版", frame: work }, () => "column", storage);
  const saved = readFrameShelf("column", storage).items[0].frame;
  assert.deepEqual(saved.table, work.table);
  assert.equal(saved.rankColumns, undefined);
  assert.equal(JSON.stringify(saved).includes(measure.label), false);
});

test("authored number display keeps zero precision and excludes unit/content metadata from shared presets", async () => {
  const key = figureRankColumnKey({ label: "延迟", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: false });
  const base = framePresets[3].frame;
  const frame = { ...base, rankColumns: [{ key, digits: 0, showUnit: true as const, content: "score" as const }] };
  assert.deepEqual(readFigureFrame(frame), frame);
  for (const patch of [{ digits: 9 }, { digits: -1 }, { digits: 1.5 }, { showUnit: "seconds" }, { showUnit: false }, { content: "maybe" }, { unit: "s" }]) {
    assert.throws(() => readFigureFrame({ ...base, rankColumns: [{ ...frame.rankColumns[0], ...patch }] }));
  }
  const store = memory();
  await updateFrameShelf(readFrameShelf("format", store), { type: "add", name: "数字清楚", frame }, () => "format", store);
  assert.equal(readFrameShelf("format", store).items[0].frame.rankColumns, undefined);
});

test("rank tint is reusable but alignment stays tied to the work's measure", async () => {
  const key = figureRankColumnKey({ label: "延迟", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: false });
  const base = framePresets[3].frame;
  const rankTint = { mode: "top" as const, color: "#e45532" };
  const rankColumns = [{ key, align: "end" as const, vertical: "top" as const }];
  const frame = { ...base, rankTint, rankColumns };
  assert.deepEqual(readFigureFrame(frame), frame);
  for (const patch of [{ rankTint: { mode: "off", color: "#e45532" } }, { rankTint: { mode: "top", color: "url(test)" } },
    { rankColumns: [{ ...rankColumns[0], align: "justify" }] }, { rankColumns: [{ ...rankColumns[0], vertical: "baseline" }] }]) {
    assert.throws(() => readFigureFrame({ ...frame, ...patch }));
  }
  const store = memory();
  await updateFrameShelf(readFrameShelf("tint", store), { type: "add", name: "导出重点", frame }, () => "tint", store);
  const saved = readFrameShelf("tint", store).items[0].frame;
  assert.deepEqual(saved.rankTint, rankTint);
  assert.equal(saved.rankColumns, undefined);
});

test("native matrix column preferences require a persistent distinct ID", () => {
  const m = { label: "延迟", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: false };
  assert.equal(nativeMatrixFigureColumnKey(undefined, m), undefined);
  assert.equal(nativeMatrixFigureUnit({ label: "耗时（ms）" }), "ms");
  assert.equal(nativeMatrixFigureUnit({ label: "取样(ms)非单位" }), undefined);
  assert.equal(nativeMatrixFigureUnit({ label: "耗时（ms）", unit: "s" }), "s");

  assert.notEqual(nativeMatrixFigureColumnKey("id-A", m), nativeMatrixFigureColumnKey("id-B", m));
  assert.notEqual(nativeMatrixFigureColumnKey("id-A", m), figureRankColumnKey(m));
  assert.notEqual(nativeMatrixFigureColumnKey("id-A", m), nativeMatrixFigureColumnKey("id-A", { ...m, better: "higher" }));
});


test("paper column visibility is local, guarded, and preserves raw indices", () => {
  const base = framePresets[0].frame;
  const configured = { ...base, rankColumns: [{ key: "A", hidden: true as const }] };
  assert.deepEqual(readFigureFrame(configured), configured);
  assert.throws(() => readFigureFrame({ ...configured, rankColumns: [{ key: "A", hidden: false }] }));
  assert.deepEqual(figureVisibleColumnIndices([configured.rankColumns[0], undefined, { hidden: true }]), [1]);
  assert.deepEqual(figureVisibleColumnIndices([{ hidden: true }, { hidden: true }]), [0, 1]);
});


test("ambiguous gallery keys never hide or style either matching column", () => {
  const a = { key: "A", hidden: true as const, width: 123 };
  const b = { key: "B", alias: "可读列" };
  const resolved = figureRankColumnOptions(["B", "A", "A", "C"], [a, b]);
  assert.deepEqual(resolved.map(item => item?.key), ["B", undefined, undefined, undefined]);
  assert.deepEqual(figureVisibleColumnIndices(resolved), [0, 1, 2, 3]);
  assert.deepEqual(figureVisibleColumnIndices(figureRankColumnOptions(["C", "A", "B"], [a, b])), [0, 2]);
});


test("visual order preserves raw indices and excludes work keys from portable shelves", () => {
  assert.deepEqual(figureColumnVisualOrder(["A", "B", "C"], ["C", "A"]), [2, 0, 1]);
  assert.deepEqual(figureColumnVisualOrder(["A", "B", "C"], ["D", "B"]), [1, 0, 2]);
  assert.deepEqual(figureColumnVisualOrder(["A", "A", "B", undefined], ["A", "B"]), [2, 0, 1, 3]);
  const frame = { ...framePresets[0].frame, rankOrder: ["C", "A", "B"] };
  assert.deepEqual(readFigureFrame(frame), frame);
  assert.equal(portableFigureFrame(frame).rankOrder, undefined);
  for (const rankOrder of [[], ["A", "A"], [1], [""]]) assert.throws(() => readFigureFrame({ ...frame, rankOrder }));
});


test("table-only settings keep legacy paper and make explicit framing opt-in", () => {
  const aa = framePresets[0].frame;
  const poster = framePresets[3].frame;
  const table = figureTablePreset("compact");
  const explicit = { ...poster, table, rankOrder: ["B", "A"] };
  const edit = unframedTable(explicit)!;
  assert.equal(activeFigurePaper(edit), undefined);
  assert.equal(activeFigurePaper(explicit), explicit);
  assert.deepEqual(edit.rankOrder, ["B", "A"]);
  assert.deepEqual(edit.table, table);
  assert.equal(portableFigureFrame(edit).tableOnly, true);
  assert.equal(portableFigureFrame(edit).rankOrder, undefined);
  assert.equal(JSON.stringify(readFigureFrame(edit)), JSON.stringify(edit));
  assert.equal(unframedTable(aa), undefined);
  assert.throws(() => readFigureFrame({ ...poster, tableOnly: true }));
  assert.throws(() => readFigureFrame({ ...aa, tableOnly: false }));
  assert.doesNotThrow(() => readFigureFrame(edit));
});


test("decimal alignment uses only the displayed label, preserving signs, zeros and units", () => {
  assert.deepEqual(figureDecimalParts("$-1,025.125"), ["$-1,025", ".125"]);
  assert.deepEqual(figureDecimalParts("75.13%"), ["75", ".13%"]);
  assert.deepEqual(figureDecimalParts("0"), ["0", ""]);
  assert.deepEqual(figureDecimalParts("0%"), ["0", "%"]);
  assert.equal(figureDecimalParts("—"), undefined);
  assert.equal(figureDecimalParts("2026年12月16日"), undefined);
  assert.equal(figureDecimalTail(["1.2", "$-25.8125", "0", "—"]), 5);
  const frame = { ...framePresets[0].frame, rankColumns: [{ key: "quality", align: "decimal" as const }] };
  assert.deepEqual(readFigureFrame(frame), frame);
  assert.equal(portableFigureFrame(frame).rankColumns, undefined);
});


test("per-role type styles can be reused without a paper frame or work-local columns", () => {
  const aa = framePresets[0].frame;
  const tableType = { title: { size: 28 }, header: { weight: 800 as const }, value: { size: 14, weight: 500 as const } };
  const frame = unframedTable({ ...aa, tableType, rankColumns: [{ key: "x", width: 160 }] })!;
  assert.deepEqual(readFigureFrame(frame), frame);
  assert.deepEqual(portableFigureFrame(frame).tableType, tableType);
  assert.equal(portableFigureFrame(frame).rankColumns, undefined);
  for (const bad of [{}, { wrong: { size: 20 } }, { rank: {} }, { rank: { size: 100 } }, { rank: { weight: 675 } }]) {
    assert.throws(() => readFigureFrame({ ...frame, tableType: bad }));
  }
});

test("the optional preserved aspect width is copied with paper only and leaves legacy frames unchanged", () => {
  const legacy = structuredClone(framePresets[2].frame);
  const square = { ...legacy, ratio: "1:1" as const, aspectInkWidth: 954, aspectPlotHeight: 405 };
  assert.deepEqual(readFigureFrame(legacy), legacy);
  assert.deepEqual(readFigureFrame(square), square);
  assert.equal(portableFigureFrame(square).aspectInkWidth, 954);
  assert.equal(unframedTable({ ...square, table: figureTablePreset("compact") })?.aspectInkWidth, undefined);
  for (const invalid of [null, -1, 159, 4097, 256.5, "954", Infinity]) {
    assert.throws(() => readFigureFrame({ ...square, aspectInkWidth: invalid }), /画幅内容宽度/);
  }
  assert.throws(() => readFigureFrame({ ...legacy, aspectPlotHeight: 405 }), /画幅绘图区高度/);
  for (const bad of [3, 2001, null, "405"]) assert.throws(() => readFigureFrame({ ...square, aspectPlotHeight: bad }), /画幅绘图区高度/);
  assert.throws(() => readFigureFrame({ ...square, ratio: "auto" }), /画幅内容宽度/);
  assert.throws(() => readFigureFrame({ ...framePresets[0].frame, tableOnly: true, aspectInkWidth: 500 }), /画幅内容宽度/);
});


test("tight paper retains a bounded ink width and padding only on the natural aspect", () => {
  const natural = { ...framePresets[2].frame, ratio: "auto" as const, trimExtraPaper: true as const, padding: 28, aspectInkWidth: 900, aspectPlotHeight: 405 };
  assert.deepEqual(readFigureFrame(natural), natural);
  assert.equal(portableFigureFrame(natural).padding, 28);
  assert.throws(() => readFigureFrame({ ...natural, ratio: "1:1" }), /收紧画布/);
  assert.throws(() => readFigureFrame({ ...natural, aspectInkWidth: undefined }), /画幅内容宽度/);
  assert.throws(() => readFigureFrame({ ...natural, trimExtraPaper: false }), /收紧画布/);
});

test("three work paper layouts update one slot and never escape into reusable presets", () => {
  const wide = { ...framePresets[0].frame, ratio: "16:9" as const, padding: 18 };
  const square = { ...wide, ratio: "1:1" as const, padding: 26 };
  const tall = { ...wide, ratio: "9:16" as const, padding: 34 };
  const a = updateFigureLayouts(undefined, wide, "16:9")!;
  const b = updateFigureLayouts(a, square, "1:1")!;
  const c = updateFigureLayouts(b, tall, "9:16")!;
  const next = updateFigureLayouts(c, { ...square, padding: 31 }, "1:1")!;
  assert.deepEqual(next.layouts?.["16:9"], c.layouts?.["16:9"]);
  assert.deepEqual(next.layouts?.["9:16"], c.layouts?.["9:16"]);
  assert.equal(next.layouts?.["1:1"]?.padding, 31);
  assert.equal(portableFigureFrame(next).layouts, undefined);
  assert.deepEqual(readFigureFrame(JSON.parse(JSON.stringify(next))), next);
  assert.throws(() => readFigureFrame({ ...wide, layouts: { "16:9": c } }));
  assert.throws(() => readFigureFrame({ ...wide, layouts: { "1:1": tall } }));
  const reset = updateFigureLayouts(next, undefined)!;
  assert.equal(activeFigurePaper(reset), undefined);
  assert.deepEqual(reset.layouts, next.layouts);
});

test("group labels merge only adjacent compatible visible columns after reorder and hiding", () => {
  const columns = [
    { key: "quality", headerGroup: "效果" }, { key: "quality-alt", headerGroup: "效果" },
    { key: "latency", headerGroup: "效率" }, { key: "cost", headerGroup: "效果", hidden: true as const },
  ];
  const original = framePresets[0].frame;
  const configured = readFigureFrame({ ...original, rankColumns: columns });
  assert.deepEqual(configured.rankColumns, columns);
  const keys = ["quality", "quality-alt", "latency", "cost", "extra"];
  const options = figureRankColumnOptions(keys, configured.rankColumns);
  const visible = figureVisibleColumnIndices(options);
  assert.deepEqual(figureHeaderGroupRuns(visible.map(i => options[i])), [
    { label: "效果", span: 2 }, { label: "效率", span: 1 }, { span: 1 },
  ]);
  const shifted = figureColumnVisualOrder(keys, ["quality", "latency", "quality-alt"]).filter(i => visible.includes(i));
  assert.deepEqual(figureHeaderGroupRuns(shifted.map(i => options[i])), [
    { label: "效果", span: 1 }, { label: "效率", span: 1 }, { label: "效果", span: 1 }, { span: 1 },
  ]);
  assert.deepEqual(figureHeaderGroupRuns([undefined, { key: "x", alias: "原简称" }]), []);
  for (const headerGroup of ["", " 错误", "a".repeat(33)]) {
    assert.throws(() => readFigureFrame({ ...original, rankColumns: [{ key: "quality", headerGroup }] }), /分组表头/);
  }
  assert.deepEqual(portableFigureFrame(configured).rankColumns, undefined);
});

test("visible table headers append an enabled unit only if it is not already the suffix", () => {
  assert.equal(figureHeaderUnit("响应时延 (ms)", "ms"), undefined);
  assert.equal(figureHeaderUnit("速度（ｍｓ）  ", "ms"), undefined);
  assert.equal(figureHeaderUnit("时延", "ms"), "ms");
  assert.equal(figureHeaderUnit("推理（p99）", "ms"), "ms");
  assert.equal(figureHeaderUnit("不同倍率 (MB)", "MiB"), "MiB");
  assert.equal(figureHeaderUnit("区分大小写 (MS)", "ms"), "ms");
  assert.equal(figureHeaderUnit("作者关闭单位 (s)", undefined), undefined);
});

test("optional table grid, corners and group wash survive paper reset and personal reuse", () => {
  const base = framePresets[0].frame;
  assert.equal(readFigureFrame(base).tableDecoration, undefined);
  const decoration = { rules: "both", weight: 2, dash: "dashed", radius: 8, striped: true, groupFill: "#c83850" } as const;
  const withLines = readFigureFrame({ ...base, tableDecoration: decoration, rankColumns: [{ key: "only-source", width: 160 }] });
  assert.deepEqual(withLines.tableDecoration, decoration);
  const reset = unframedTable(withLines)!;
  assert.equal(reset.tableOnly, true);
  assert.deepEqual(reset.tableDecoration, decoration);
  assert.equal(portableFigureFrame(reset).rankColumns, undefined);
  assert.deepEqual(portableFigureFrame(reset).tableDecoration, decoration);
  for (const tableDecoration of [{}, { rules: "none", dash: "solid" }, { rules: "rows", weight: 5 }, { radius: -1 },
    { radius: 17 }, { groupFill: "url(example)" }, { striped: false }, { tag: true }]) {
    assert.equal(parseFigureFrame({ ...base, tableDecoration }), null);
  }
  assert.deepEqual(readFigureFrame({ ...base, tableDecoration: { radius: 0, rules: "none" } }).tableDecoration, { radius: 0, rules: "none" });
});

test("row emphasis is stable across visual order, ignores ambiguous Gallery identities, and is not a portable preset", () => {
  const a = nativeFigureTableRowKey("studio-a")!;
  const b = nativeFigureTableRowKey("studio-b")!;
  const g = galleryFigureTableRowKey({ name: "Same max", provider: "A" });
  const other = galleryFigureTableRowKey({ name: "Same max", provider: "B" });
  const entries = [{ key: a, bold: true as const }, { key: g, outline: true as const }, { key: other, highlight: true as const }];
  assert.deepEqual([...figureEmphasisForRows([b, a, g, g, other], entries).keys()], [a, other]);
  assert.deepEqual([...figureEmphasisForRows([a, b, other, g], entries).keys()], [a, g, other]);
  const frame = { ...framePresets[0].frame, rowEmphasis: entries };
  assert.deepEqual(readFigureFrame(frame)?.rowEmphasis, entries);
  assert.deepEqual(unframedTable(frame)?.rowEmphasis, entries);
  assert.equal(portableFigureFrame(frame).rowEmphasis, undefined);
  assert.equal(parseFigureFrame({ ...frame, rowEmphasis: [entries[0], entries[0]] }), null);
});

test("natural plot size is explicit, bounded, and cannot silently pick trim or a fixed aspect", () => {
  const old = framePresets[0].frame;
  const original = { ...old, ratio: "auto" as const, naturalPlotSize: true as const, aspectInkWidth: 910, aspectPlotHeight: 390 };
  assert.deepEqual(readFigureFrame(original), original);
  assert.deepEqual(readFigureFrame(old), old);
  assert.throws(() => readFigureFrame({ ...original, naturalPlotSize: false }), /原始画布绘图区/);
  assert.throws(() => readFigureFrame({ ...original, ratio: "9:16" }), /原始画布绘图区/);
  assert.throws(() => readFigureFrame({ ...original, trimExtraPaper: true }), /原始画布绘图区/);
  assert.throws(() => readFigureFrame({ ...original, aspectInkWidth: 99999 }), /画幅内容宽度/);
  assert.throws(() => readFigureFrame({ ...original, aspectPlotHeight: 99999 }), /画幅绘图区高度/);
  assert.throws(() => readFigureFrame({ ...original, aspectPlotHeight: undefined }), /画幅绘图区高度/);
  const bare = { ...original, aspectInkWidth: undefined, aspectPlotHeight: undefined };
  assert.throws(() => readFigureFrame(bare), /画幅内容宽度/);
});
