import assert from "node:assert/strict";
import { test } from "node:test";
import example from "../src/app/builder/example.json";
import { applyStudioDraft, editStudioRanking, protectsPendingColors } from "../src/app/builder/studio/_ranking/studio-ranking-session";
import { previewBoardUndo } from "../src/app/builder/leaderboard-undo";
import { defaultLeaderboardStore } from "../src/app/builder/leaderboard-store";
import { chartExamples } from "../src/app/builder/chart-library/chart-examples";
import { scopedFigure, takesChannel } from "../src/app/builder/figure-scope";
import { matrixDisplayStyle, matrixFigureOptions, matrixFigureMode, matrixMarkerRows } from "../src/app/builder/studio/_matrix/matrix-figure-roles";
import { insideLabelColor, stackSegmentPaint, studioFigure, figureRowSlots, figureRows, figureEdge, insetEdge, figureSurface, rankingPaint, figureInk, figureDark, figureCardStyle } from "../src/app/builder/figure-paint";
import { markContrast } from "../src/app/builder/chart-library/chart-bar-fill";
import { chartSurfaceTokens } from "../src/app/builder/chart-theme";
import { applyAppearance, originalAppearance } from "../src/app/builder/studio/_ranking/ranking-appearance";
import { defaultPresentation } from "../src/shared/ranking-presentation";
import { readLeaderboardBackup, serializeRankingProject } from "../src/shared/ranking";
import { normalizeDocument } from "../src/shared/work-items";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { defaultMatrixPresentation, replacementPresentation } from "../src/shared/matrix-presentation";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { activeFigure, resetFigureChannel, mergePreset, paints, paintValue, resolveFigure, figurePresets, readFigureStyle, reusableStyle, seriesPaint } from "../src/shared/figure-style";

const store = defaultLeaderboardStore(example, "2026-12-15T06:00:00.000Z");
const board = store.boards[0];
const [left, right] = board.dataset.models.map(row => row.rowId!);
const style = readFigureStyle({
  ...figurePresets[1].style, positive: "#186688", negative: "#ab3743", distribution: "#116249", spacing: 0,
  rowColors: [{ id: left, color: "#01858c" }], series: [{ id: "A", color: "#aa0022", lineStyle: "dashed", pointShape: "diamond" }],
});

test("all builtin styles are closed, cloned values, not mutable preset references", () => {
  assert.equal(new Set(figurePresets.map(p => p.id)).size, 4);
  for (const { style: preset } of figurePresets) {
    const next = readFigureStyle(preset);
    assert.deepEqual(next, preset);
    assert.notEqual(next.palette, preset.palette);
    next.distribution = "#000000";
    assert.notEqual(next.distribution, preset.distribution);
  }
  const copy = reusableStyle(style);
  assert.equal(copy.series, undefined);
  assert.equal(copy.rowColors, undefined);
  assert.equal(style.rowColors?.[0].id, left);
  assert.equal(copy.distribution, style.distribution);
});

test("CSS, duplicate ID, malformed colors and bounds cannot reach a figure", () => {
  for (const patch of [
    { version: 2 }, { css: "unknown" }, { text: "red" }, { grid: "#b123cc " }, { accent: "url(file:test)" },
    { font: "invalid" }, { spacing: -1 }, { barWidth: 0 }, { radius: 0.5 }, { fontSize: 33 }, { fontWeight: 100 },
    { palette: [] }, { palette: Array(25).fill("#657ac4") }, { lineStyle: 3 }, { pointShape: "bad" },
    { rowColors: [style.rowColors![0], style.rowColors![0]] }, { rowColors: [{ id: " ", color: "#01858c" }] },
    { series: [{ id: "A" }] }, { series: [{ id: "x", color: "invalid" }] }, { rowColors: [{ id: "a".repeat(129), color: "#01858c" }] },
  ]) assert.throws(() => readFigureStyle({ ...style, ...patch }), TypeError);
  const longId = "b".repeat(128);
  assert.equal(readFigureStyle({ ...style, rowColors: [{ id: longId, color: "#01858c" }] }).rowColors?.[0].id, longId);
});

test("rankings preserve score, omissions, anchor and original rc.2 shape", () => {
  const prior = serializeRankingProject(board);
  const restored = readLeaderboardBackup(prior);
  assert.equal(restored.studioPresentation?.figureStyle, undefined);
  // Legacy parsing places rowId and sortDirection first. Preserve the data, and
  // require the same bytes after the first normalization.
  const normalized = serializeRankingProject(restored);
  assert.deepEqual(JSON.parse(normalized), JSON.parse(prior));
  assert.equal(serializeRankingProject(readLeaderboardBackup(normalized)), normalized);
  const data = { ...board, studioPresentation: { ...defaultPresentation, gapAnchorId: right, figureStyle: style } };
  const round = readLeaderboardBackup(serializeRankingProject(data));
  assert.deepEqual(round.studioPresentation, data.studioPresentation);
  assert.deepEqual(round.dataset, restored.dataset);
  assert.deepEqual(round.customColors, restored.customColors);
});

test("custom paint is a real chart change even with all legacy flags at their defaults", () => {
  const original = readChartDocument(JSON.stringify(chartExamples[0].spec));
  const raw = serializeChartDocument(original);
  assert.equal(raw.includes("libraryAppearance"), false);
  assert.equal(normalizeDocument("chart", raw), raw);
  const decorated = { ...original, appearance: { ...original.appearance, figureStyle: style } };
  const normalized = normalizeDocument("chart", serializeChartDocument(decorated));
  assert.deepEqual(readChartDocument(normalized), decorated);
  assert.equal(normalizeDocument("chart", normalized), normalized);
  const reset = { ...decorated, appearance: { ...decorated.appearance, figureStyle: undefined } };
  assert.equal(serializeChartDocument(reset), raw);
});

test("matrix chart paint survives normalized work JSON, replacement clears local identities only", () => {
  const presentation = { ...defaultMatrixPresentation("weighted-bar"), figureStyle: style };
  const draft: MatrixDraft = {
    presetId: "custom-saved", rowIds: [left, right], columnIds: ["quality", "ms"],
    spec: {
      kind: "matrix", title: "原值", referenceUrl: "#", description: "无迁移", source: "合成",
      measures: ["质量", "耗时"].map((label, i) => ({
        label, format: "number", better: i ? "lower" : "higher", scale: "linear", reversed: false,
      })),
      rows: [
        { name: "同名", group: "A", provider: "Lab", values: [0, null] },
        { name: "同名", group: "B", provider: "Lab", values: [92, 0], hidden: true },
      ],
    },
    weights: [30, 70], sortByWeighted: true, completeOnly: false, appearance: defaultMatrixAppearance,
    artwork: { logos: [], entries: [] }, presentation,
  };
  const text = normalizeDocument("matrix", serializeMatrixFile(draft));
  const restored = readMatrixFile(text);
  assert.deepEqual(restored.presentation, presentation);
  assert.deepEqual(restored.weights, draft.weights);
  assert.deepEqual(restored.rowIds, draft.rowIds);
  const unpainted = readMatrixFile(serializeMatrixFile({ ...draft, presentation: defaultMatrixPresentation("weighted-bar") }));
  assert.deepEqual(restored.spec.rows, unpainted.spec.rows);
  assert.deepEqual(restored.spec.rows.map(row => row.values), [[0, null], [92, 0]]);
  assert.equal(restored.spec.rows[1].hidden, true);
  assert.deepEqual(replacementPresentation(presentation, "table").figureStyle, reusableStyle(style));
});

test("stable-ID row color, series geometry and legend paint do not change when reordered", () => {
  const before = figureRows(style, [right, left]);
  const reordered = figureRows(style, [left, right]);
  assert.deepEqual(before, reordered);
  assert.equal(before.single.get(left), "#01858c");
  assert.equal(before.single.get(right), undefined);
  const fallback = { dash: "solid", symbol: "square" } as const;
  assert.deepEqual(seriesPaint(style, "A", ["B", "A"], fallback), { color: "#aa0022", dash: "7 4", symbol: "diamond" });
  assert.deepEqual(seriesPaint(style, "B", ["A", "B"], fallback), seriesPaint(style, "B", ["B", "A"], fallback));
});

test("styles on dark and light work surfaces keep the requested fill but protect readable labels", () => {
  assert.equal(figureCardStyle(undefined), undefined);
  const dark = { ...style, background: "#000000", text: "#000000" };
  const light = { ...style, background: "#ffffff", text: "#ffffff" };
  assert.equal(figureDark(dark), true);
  assert.equal(figureDark(light, true), false);
  assert.equal(figureInk(dark, dark.text), "#ffffff");
  assert.equal(figureInk(light, light.text), "#000000");
  assert.equal(figureCardStyle(dark)?.backgroundColor, dark.background);
  assert.equal(figureCardStyle(light)?.backgroundColor, light.background);
});

test("reset changes only the user's applied style; concurrent data survives and another style conflicts", () => {
  const initial = originalAppearance(board);
  const first = applyAppearance(store, { ...initial, presentation: { ...initial.presentation, figureStyle: style } }, "2026-12-15T06:01:00Z");
  const user = originalAppearance(first.boards[0]);
  const reset = { ...user, presentation: { ...user.presentation, figureStyle: undefined } };
  const external = { ...first, boards: first.boards.map((value, i) => i ? value :
    { ...value, dataset: { ...value.dataset, title: "他端新标题" } }) };
  const reverted = applyAppearance(external, reset, "2026-12-15T06:03:00Z");
  assert.equal(reverted.boards[0].dataset.title, "他端新标题");
  assert.equal(reverted.boards[0].studioPresentation?.figureStyle, undefined);
  const other = applyAppearance(first, { ...user, presentation: { ...user.presentation, figureStyle: figurePresets[2].style } }, "2026-12-15T06:02:00Z");
  assert.throws(() => applyAppearance(other, reset, "2026-12-15T06:03:00Z"));
});

test("low contrast edges follow the actual track, not the page, without touching swatches", () => {
  const white = { ...style, text: "#1b1022", background: "#ffffff", distribution: "#e5e7eb", grid: "#e5e7eb" };
  const saved = JSON.stringify(white);
  assert.equal(insetEdge(figureEdge(white, white.distribution, white.grid)), "inset 0 0 0 1px #1b1022");
  assert.equal(figureEdge(white, "#ffffff"), white.text);
  assert.equal(figureEdge(white, "#030404"), undefined);
  assert.equal(figureEdge(white, "#030404", "#040606"), "#ffffff");
  assert.equal(figureEdge({ ...white, text: "#fffcfa" }, "#ffffff"), "#000000");
  assert.equal(insetEdge(figureEdge(undefined, "#ffffff")), undefined);
  assert.equal(JSON.stringify(white), saved);
});

test("authored surfaces and text follow the work, including custom low-contrast colors and old defaults", () => {
  for (const dark of [false, true]) {
    assert.deepEqual(figureSurface(dark), chartSurfaceTokens(dark));
    for (const background of ["#12161f", "#fafbfe", "#777777", "#767676", "#878715", "#ff0088"]) {
      for (const text of [background, "#f4f6fe", "#13151f", "#7655cc"]) {
        const tokens = figureSurface(dark, { ...style, background, text });
        assert.equal(tokens.surface, background);
        assert.equal(tokens.grid, style.grid);
        if (markContrast(text, background) >= 4.5) assert.equal(tokens.ink, text);
        for (const adjacent of [tokens.surface, tokens.subtleSurface]) {
          for (const shade of [tokens.ink, tokens.muted, tokens.inkSecondary]) {
            assert.ok(markContrast(shade, adjacent) >= 4.5, shade + " over " + adjacent);
          }
        }
      }
    }
  }
});

test("a row override applies only where one mark represents a single stable row", () => {
  for (const view of ["index", "compare", "cost", "quadrant", "lollipop", "ci", "multi", "tier",
    "podium", "dot", "provider-distribution"] as const) assert.equal(rankingPaint(view), "series");
  assert.equal(rankingPaint("gap"), "marker");
  for (const view of ["provider", "budget", "distribution"] as const) assert.equal(rankingPaint(view), "aggregate");
});

test("row/series-only paint cannot replace a work theme, import a disguised base or become a reusable preset", () => {
  const base = figurePresets[0].style;
  const original = { color: "#e3678d", dash: "3 2", symbol: "square" } as const;
  const local = readFigureStyle({ ...base, localOnly: true, rowColors: style.rowColors, series: style.series });
  assert.equal(activeFigure(local), undefined);
  assert.equal(activeFigure(style), style);
  assert.deepEqual(seriesPaint(local, "B", ["A", "B"], original), original);
  assert.deepEqual(seriesPaint(local, "A", ["A", "B"], original), { color: "#aa0022", dash: "7 4", symbol: "diamond" });
  assert.deepEqual(readFigureStyle(JSON.parse(JSON.stringify(local))), local);
  assert.throws(() => reusableStyle(local), /单项覆盖/);
  const matrix = { ...defaultMatrixPresentation("table"), theme: "dark" as const, figureStyle: local };
  assert.deepEqual(replacementPresentation(matrix, "table"), { ...defaultMatrixPresentation("table"), theme: "dark" });
  for (const data of [
    { ...local, background: "#123456" }, { ...local, palette: ["#778899"] },
    { ...local, fontWeight: 600 }, { ...local, localOnly: "true" }, { ...local, localOnly: false },
    { ...base, localOnly: true }, { ...base, localOnly: true, series: [], rowColors: [] },
  ]) assert.throws(() => readFigureStyle(data));
});

test("sparse channels do not silently turn a dark legacy work into a full AA preset", () => {
  const classic = figurePresets[0].style;
  const weight = readFigureStyle({ ...classic, applied: ["fontWeight"], fontWeight: 700 });
  const dark = { background: "#0f172a", text: "#f8fafc", fontSize: 17, palette: ["#784723"] };
  const view = resolveFigure(weight, dark)!;
  assert.deepEqual(view, { ...weight, ...dark });
  assert.equal(paints(view, "background"), false);
  assert.equal(paintValue(view, "fontSize"), undefined);
  assert.equal(paintValue(view, "fontWeight"), 700);
  assert.equal(weight.background, "#ffffff");
  assert.throws(() => readFigureStyle(view));
  assert.deepEqual(readFigureStyle(JSON.parse(JSON.stringify(weight))), weight);
  const source = { color: "#556677", symbol: "square" as const, dash: "3 2" };
  assert.equal(seriesPaint(view, "A", ["A", "B"], source).color, source.color);
  assert.equal(seriesPaint(view, "B", ["A", "B"], { ...source, color: undefined }).color, "#784723");
  const named = reusableStyle({ ...weight, rowColors: style.rowColors, series: style.series });
  assert.deepEqual(named, weight);
  assert.deepEqual(mergePreset(undefined, named), weight);
  assert.deepEqual(mergePreset({ ...classic, localOnly: true, series: style.series }, named),
    { ...weight, series: style.series });
  const tint = readFigureStyle({ ...classic, applied: ["background"], background: "#112233" });
  assert.deepEqual(mergePreset(weight, tint),
    { ...weight, applied: ["background", "fontWeight"], background: tint.background });
  const full = { ...figurePresets[1].style, rowColors: style.rowColors };
  assert.deepEqual(mergePreset(full, weight), { ...full, fontWeight: 700 });
  assert.deepEqual(mergePreset({ ...weight, rowColors: full.rowColors }, figurePresets[1].style), full);
  assert.deepEqual(mergePreset(weight, full), figurePresets[1].style);
  for (const applied of [null, "", [], ["localOnly"], ["rowColors"], ["version"], ["series"],
    ["fontWeight", "fontWeight"], ["font"], ["__proto__"], [1], [["fontWeight"]]]) {
    assert.throws(() => readFigureStyle({ ...weight, applied }));
  }
  assert.throws(() => readFigureStyle({ ...weight, localOnly: true, rowColors: style.rowColors }));
  assert.deepEqual(readFigureStyle({ ...weight, applied: ["fontWeight", "accent"] }).applied, ["accent", "fontWeight"]);
});

test("first weight edit keeps studio skins, underlying chart tokens and automatic bar geometry", () => {
  const weight = readFigureStyle({ ...figurePresets[0].style, applied: ["fontWeight"], fontWeight: 700 });
  const next = studioFigure(weight, "dark")!;
  assert.equal(next.background, "#0f172a");
  assert.equal(next.text, "#f8fafc");
  assert.equal(figureDark(next, true), true);
  assert.deepEqual(figureCardStyle(next), { "--figure-weight": 700, fontWeight: 700 });
  assert.deepEqual(figureSurface(true, next), chartSurfaceTokens(true));
  assert.equal(studioFigure(weight, "warm")!.background, "#faf7f2");
  assert.equal(paintValue(next, "barWidth"), undefined);
  const custom = studioFigure({ ...weight, background: "#110023", applied: ["background", "fontWeight"] }, "warm")!;
  assert.equal(custom.background, "#110023");
  assert.equal(figureCardStyle(custom)?.fontSize, undefined);
  assert.equal(figureDark(custom), true);
  assert.ok(markContrast(String(figureCardStyle(custom)?.color), custom.background) >= 4.5);
  assert.deepEqual(figureCardStyle(studioFigure({ ...weight, applied: ["fontWeight", "fontSize"] }, "warm")), {
    "--figure-weight": 700, fontWeight: 700, "--figure-size": "14px", fontSize: 14,
  });
});

test("in-bar numbers meet 4.5:1 against both custom and default fills, including the crossover", () => {
  for (const fill of ["#0cb370", "#94a3b8", "#990033", "#ffffff",
    ...Array.from({ length: 256 }, (_, value) => "#" + value.toString(16).padStart(2, "0").repeat(3))]) {
    assert.ok(markContrast(insideLabelColor(fill), fill) >= 4.5, fill);
  }
  assert.equal(insideLabelColor("#0cb370", false), "#ffffff");
  assert.equal(insideLabelColor("#ffffff"), "#111214");
  assert.equal(insideLabelColor("#000000"), "#ffffff");
});

test("out-of-view edits never trigger defaults on an untouched kind of chart", () => {
  const settings = readFigureStyle({ ...figurePresets[0].style, distribution: "#b52546", applied: ["distribution"] });
  const before = JSON.stringify(settings);
  assert.equal(scopedFigure("bars", settings), undefined);
  assert.equal(scopedFigure("horizontal", settings), undefined);
  assert.equal(scopedFigure("gap", settings), undefined);
  assert.equal(scopedFigure("distribution", settings), settings);
  assert.equal(scopedFigure("series", style), style);
  assert.equal(scopedFigure("heatmap", undefined), undefined);
  assert.equal(takesChannel("ink", "accent"), true);
  assert.equal(takesChannel("plain", "grid"), false);
  assert.equal(takesChannel("scatter", "lineStyle"), false);
  assert.equal(JSON.stringify(settings), before);
});

test("projecting a mixed style preserves in-scope overrides without reauthoring the source", () => {
  const mixed = readFigureStyle({ ...figurePresets[0].style, negative: "#5f00cd", applied: ["negative"],
    rowColors: [{ id: left, color: "#0b89da" }] });
  const before = JSON.stringify(mixed);
  const rows = scopedFigure("bars", mixed);
  assert.equal(rows?.localOnly, true);
  assert.deepEqual(rows?.rowColors, mixed.rowColors);
  assert.equal(paintValue(rows, "negative"), undefined);
  assert.deepEqual(readFigureStyle(rows), rows);
  assert.equal(scopedFigure("gap", mixed), mixed);
  assert.equal(scopedFigure("palette", mixed, false), undefined);
  const typed = readFigureStyle({ ...mixed, fontWeight: 700, applied: ["fontWeight", "negative"] });
  const projected = scopedFigure("series", typed);
  assert.equal(projected?.fontWeight, 700);
  assert.deepEqual(projected?.applied, ["fontWeight"]);
  assert.equal(projected?.rowColors, undefined);
  assert.deepEqual(readFigureStyle(projected), projected);
  assert.equal(JSON.stringify(mixed), before);
});

test("matrix role colors are by status or rank, never by whichever row happens to be first", () => {
  const overlay = readFigureStyle({ ...figurePresets[0].style, localOnly: true,
    rowColors: [{ id: left, color: "#a251f7" }] });
  for (const [mode, slots] of [["coverage", 3], ["rank-distribution", 5]] as const) {
    const visible = { ...defaultMatrixPresentation(mode), viewMode: mode, figureStyle: overlay };
    const options = matrixFigureOptions(visible, false);
    assert.equal(options.mode, "palette");
    assert.equal(options.paletteLabels.length, slots);
    assert.equal(options.defaults.palette.length, slots);
    for (const color of options.defaults.palette) assert.match(color, /^#[0-9a-f]{6}$/);
    assert.equal(matrixDisplayStyle(visible, 10), undefined);
    assert.equal(matrixDisplayStyle({ ...visible, viewMode: "group" }, 10), overlay);
    assert.equal(matrixDisplayStyle({ ...visible, viewMode: "weight-sensitivity" }, 10), undefined);
    assert.equal(matrixDisplayStyle({ ...visible, viewMode: "weighted-bar" }, 10), overlay);
  }
  assert.equal(matrixFigureMode("weighted-bar", 8), "bars");
  assert.equal(matrixFigureMode("weighted-bar", 9), "horizontal");
  assert.equal(matrixFigureMode("weight-sensitivity", 9), "ink");
});


test("Studio rechecks covered row colors by stable id on a stale edit, batch reset and undo", () => {
  const old = { ...board, dataset: { ...board.dataset, models: board.dataset.models.map((row, i) =>
    i < 2 ? { ...row, customColor: i ? "#de6221" : "#15627c" } : row) } };
  const locked = { ...old, studioPresentation: { ...defaultPresentation, figureStyle: style } };
  const state = { ...store, boards: [locked] };
  const edit = (patch: Partial<(typeof old.dataset.models)[number]>, id = left) =>
    editStudioRanking(old, new Map(), { models: old.dataset.models.map(row =>
      row.rowId === id || id === "both" ? { ...row, ...patch } : row) });
  const apply = (draft: ReturnType<typeof edit>) => applyStudioDraft(state, draft, "2026-12-15T09:00:00.000Z");
  const stale = edit({ customColor: "#16663c" });
  assert.equal(protectsPendingColors(stale, locked), true);
  assert.equal(protectsPendingColors(stale, old), false);
  assert.equal(protectsPendingColors(edit({ customColor: undefined }, "both"), locked), true);
  assert.equal(protectsPendingColors(edit({ customColor: "#ab2211" }, right), locked), false);
  assert.equal(protectsPendingColors(edit({ score: 0 }), { ...locked, dataset: stale.dataset }), false);
  assert.throws(() => apply(stale), /作品样式覆盖/);
  assert.throws(() => apply(edit({ customColor: undefined }, "both")), /作品样式覆盖/);
  assert.equal(locked.dataset.models[0].customColor, "#15627c");
  assert.equal(locked.dataset.models[1].customColor, "#de6221");
  const replay = previewBoardUndo([{ before: stale.dataset, after: old.dataset }], locked);
  assert.equal(replay.conflict, true);
  assert.equal(replay.value.dataset.models[0].customColor, "#16663c"); // Available for an explicit copy, not in-place.
  const neighbor = apply(edit({ customColor: "#102030" }, right)).state.boards[0];
  assert.equal(neighbor.dataset.models[1].customColor, "#102030");
  assert.deepEqual(neighbor.studioPresentation?.figureStyle, style);
  const score = apply(edit({ score: 0 })).state.boards[0];
  assert.equal(score.dataset.models[0].score, 0);
  assert.equal(score.dataset.models[0].customColor, "#15627c");
});

test("An unmatched retained row style does not alter unrelated marks or labels", () => {
  const rowColors = [{ id: left, color: "#ab306f" }];
  const local = readFigureStyle({ ...figurePresets[0].style, localOnly: true, rowColors });
  const sparse = readFigureStyle({ ...figurePresets[0].style, applied: ["fontWeight"], fontWeight: 700, rowColors });
  assert.equal(scopedFigure("bars", local, new Set([right])), undefined);
  assert.deepEqual(scopedFigure("bars", local, new Set([left])), local);
  const visible = scopedFigure("bars", sparse, new Set([right]));
  assert.equal(visible?.rowColors, undefined);
  assert.equal(visible?.fontWeight, 700);
  assert.deepEqual(visible?.applied, ["fontWeight"]);
  assert.deepEqual(sparse?.rowColors, rowColors);
  assert.deepEqual(scopedFigure("gap", sparse, new Set([left])), sparse);
});

test("Undo copy reveals only the requested underlay, never mutating the submitted work", () => {
  const withColors = (color: string) => ({ ...board.dataset,
    models: board.dataset.models.map((row, i) => i === 0 ? { ...row, customColor: color } : row) });
  const edit = { before: withColors("#15627c"), after: withColors("#16663c") };
  const target = { id: left, color: "#ab306f" };
  const other = { id: right, color: "#de6221" };
  for (const extra of [{ localOnly: true }, { applied: ["fontWeight"], fontWeight: 700 }, {}]) {
    for (const rowColors of [[target], [target, other]]) {
      const figureStyle = readFigureStyle({ ...figurePresets[0].style, ...extra, rowColors });
      const latest = { ...board, dataset: edit.after, studioPresentation: { ...defaultPresentation, figureStyle } };
      const copy = previewBoardUndo([edit], latest);
      assert.ok(copy.conflict);
      assert.equal(copy.value.dataset.models[0].customColor, "#15627c");
      const rescued = copy.value.studioPresentation?.figureStyle;
      if (rowColors.length === 1 && figureStyle.localOnly) assert.equal(rescued, undefined);
      else {
        assert.deepEqual(rescued?.rowColors, rowColors.length === 2 ? [other] : undefined);
        assert.deepEqual(readFigureStyle(rescued).fontWeight, figureStyle.fontWeight);
      }
      assert.equal(latest.dataset.models[0].customColor, "#16663c");
      assert.deepEqual(figureStyle.rowColors, rowColors);
    }
  }
});

test("matrix row hints keep authored identities, hide the baseline and only show the actual pair", () => {
  const roster = [1, 3, 4, 5];
  const ranked = [{ originalIndex: 2 }, { originalIndex: 0 }];
  assert.deepEqual([...matrixMarkerRows("table", roster, {}, ranked)], roster);
  assert.deepEqual([...matrixMarkerRows("weighted-bar", roster, {}, ranked)], [4, 1]);
  assert.deepEqual([...matrixMarkerRows("delta", roster, {}, ranked)], [3, 4, 5]);
  assert.deepEqual([...matrixMarkerRows("delta", roster, { baselineIndex: 3 }, ranked)], [1, 4, 5]);
  assert.deepEqual([...matrixMarkerRows("delta", roster, { baselineIndex: 2 }, ranked)], []);
  assert.deepEqual([...matrixMarkerRows("waterfall", roster, {}, ranked)], [1, 3]);
  assert.deepEqual([...matrixMarkerRows("waterfall", roster, { waterfallPair: [4, 5] }, ranked)], [4, 5]);
  assert.deepEqual([...matrixMarkerRows("waterfall", roster, { waterfallPair: [4, null] }, ranked)], []);
  assert.deepEqual([...matrixMarkerRows("radar", roster, {}, ranked)], [1, 3, 4]);
  assert.deepEqual([...matrixMarkerRows("radar", roster, { radarRows: [3, 2] }, ranked)], [3]);
});

test("layout reset inherits only the chosen measurement; the original preset stays immutable", () => {
  const original = figurePresets[1].style;
  const sparse = resetFigureChannel(original, "barWidth")!;
  assert.equal(paintValue(sparse, "barWidth"), undefined);
  assert.equal(paintValue(sparse, "fontSize"), original.fontSize);
  assert.equal(paintValue(sparse, "radius"), original.radius);
  assert.deepEqual(paintValue(sparse, "palette"), original.palette);
  assert.equal(paintValue(original, "barWidth"), 10);
  assert.deepEqual(readFigureStyle(sparse), sparse);
  assert.equal(resetFigureChannel(sparse, "barWidth"), sparse);
  const single = readFigureStyle({ ...figurePresets[0].style, applied: ["fontSize"], fontSize: 20 });
  assert.equal(resetFigureChannel(single, "fontSize"), undefined);
  const rowColors = [{ id: "x", color: "#16663c" }];
  const local = resetFigureChannel({ ...single, rowColors }, "fontSize");
  assert.deepEqual(readFigureStyle(local), { ...figurePresets[0].style, localOnly: true, rowColors });
});

test("palette hints use the entire stable row roster, even for equal swatches and filtered rows", () => {
  const style = { ...figurePresets[0].style, palette: ["#117722", "#117722", "#3344aa"],
    rowColors: [{ id: "d", color: "#852290" }] };
  const rows = [
    { id: "c", label: "晴空 low", pinnedColor: "#614464" },
    { id: "b", label: "山岚", offPlot: "未显示" },
    { id: "d", label: "远景" },
    { id: "a", label: "晴空 max" },
  ];
  const slots = figureRowSlots(style, rows);
  assert.deepEqual(slots, ["晴空 max；远景（已单独设色）", "山岚（未显示）", "晴空 low（已单独设色）"]);
  assert.deepEqual(figureRowSlots(style, rows.slice().reverse()), slots);
  assert.deepEqual(figureRowSlots(style, rows.slice(-1)).slice(1), Array(2).fill("本图未分配，可留给其他作品"));
});

test("a preset field reset inherits from the current work without losing other overrides", () => {
  const initial = readFigureStyle({
    ...figurePresets[1].style,
    rowColors: [{ id: "row", color: "#8b0c74" }],
    series: [{ id: "lane", color: "#932754" }],
  });
  const background = resetFigureChannel(initial, "background")!;
  const inherited = resetFigureChannel(background, "palette")!;
  const defaults = { background: "#0f172a", palette: ["#cc785c", "#3186ff"] };
  const resolved = resolveFigure(inherited, defaults)!;
  assert.equal(resolved.background, defaults.background);
  assert.deepEqual(resolved.palette, defaults.palette);
  assert.equal(resolved.text, initial.text);
  assert.equal(resolved.legend, initial.legend);
  assert.deepEqual(resolved.rowColors, initial.rowColors);
  assert.deepEqual(resolved.series, initial.series);
  assert.deepEqual(readFigureStyle(inherited), inherited);
  assert.equal(resetFigureChannel(inherited, "palette"), inherited);
  assert.equal(resetFigureChannel(undefined, "palette"), undefined);
  assert.deepEqual(paintValue(background, "palette"), initial.palette);
  assert.equal(paintValue(inherited, "palette"), undefined);
});

test("stack segments use their print opacity, preserve short marks and keep numbers legible", () => {
  const style = figurePresets[0].style;
  const paper = "#ffffff";
  assert.equal(stackSegmentPaint(style, "#202020", paper, 1, 20).edge, undefined);
  const tinted = stackSegmentPaint(style, "#202020", paper, .52, 20);
  assert.equal(tinted.background, "#8b8b8b");
  assert.ok(markContrast(tinted.background, tinted.label) >= 4.5);
  const white = stackSegmentPaint(style, paper, paper, 1, 20);
  assert.ok(markContrast(white.label, paper) >= 4.5);
  assert.ok(white.edge && markContrast(white.edge, paper) >= 3);
  for (const h of [0, .1, 2.9]) assert.equal(stackSegmentPaint(style, paper, paper, .72, h).edge, undefined);
});
