import { figureCardStyle } from "../src/app/builder/figure-paint";
import { distinguishSeries } from "../src/app/builder/chart-library/series-identity";
import { chartArtwork, chartBackground, chartDefaults, chartPaintScope, chartPalette, heatMissingInk, liveSeries, nativeHeatInk } from "../src/app/builder/chart-library/chart-surface";
import { test } from "node:test";
import assert from "node:assert/strict";
import { barOutline, chartStyleMode, heatCell, markEdge, markRing, providerPalette } from "../src/app/builder/chart-library/metric-paint";
import { chartKinds } from "../src/shared/charts/chart-definitions";
import { markContrast } from "../src/app/builder/chart-library/chart-bar-fill";
import { galleryStyleSlots, metricKey, metricLabel, metricPalette, metricSlots, nominalSlots, radarSeries } from "../src/app/builder/chart-library/metric-paint";
import { figurePresets, readFigureStyle, seriesPaint, validFigureOverrideId } from "../src/shared/figure-style";

import type { MetricChartSpec } from "../src/shared/charts/chart-spec";

const style = figurePresets[2].style;
const rows = [
  { provider: "云", name: "晴空", group: "max", values: [0, null] },
  { provider: "云", name: "晴空", group: "low", values: [0, 12] },
  { provider: "海", name: "晴空", group: "max", values: [22, 0], hidden: true },
];

test("palette assignments use exact identity, not input order, displayed values or visibility", () => {
  const keys = rows.map(row => metricKey(row));
  assert.equal(new Set(keys).size, 3);
  const colors = metricPalette(style, rows);
  assert.equal(new Set(colors).size, 3);
  assert.deepEqual(metricPalette(style, rows.toReversed().map(row => ({ ...row, hidden: false, values: [1, 8] }))), colors.toReversed());
  assert.equal(metricPalette(style, rows, true)[0], metricPalette(style, rows, true)[2]);
  assert.equal(metricPalette(style, [...rows, rows[0]])[3], colors[0]);
  assert.notEqual(metricKey({ ...rows[0], provider: "A,B", name: "C" }), metricKey({ ...rows[0], provider: "A", name: "B,C" }));
});

test("radar series overrides keep a model's mark identity separate from another tier", () => {
  const keys = rows.map(row => metricKey(row));
  const colors = metricPalette(style, rows);
  const options = { ...style, series: [{ id: keys[1], color: "#123456", pointShape: "square" as const, lineStyle: "dotted" as const }] };
  const paint = (index: number) => seriesPaint(options, keys[index], keys.toReversed(), { dash: "solid", symbol: "circle" });
  assert.deepEqual(paint(1), { color: "#123456", symbol: "square", dash: "2 3" });
  assert.equal(paint(0).color, colors[0]);
  assert.equal(paint(2).color, colors[2]);
});

test("every library kind has an explicit encoding; semantic palettes are separate from the manufacturer switch", () => {
  for (const kind of chartKinds) assert.ok(chartStyleMode(kind), kind);
  assert.equal(chartStyleMode("paired"), "palette");
  assert.equal(chartStyleMode("heatmap"), "heatmap");
  assert.equal(chartStyleMode("rank-correlation"), "correlation");
  assert.equal(chartStyleMode("cumulative"), "ink");
  const swatches = providerPalette(style, rows)!;
  assert.equal(swatches.size, 2);
  assert.equal(swatches.get(rows[0].provider), swatches.get(rows[1].provider));
  assert.notEqual(swatches.get(rows[0].provider), swatches.get(rows[2].provider));
  assert.equal(providerPalette(undefined, rows), undefined);
});

test("near-black marks on dark canvases keep their swatch plus a visible outline, not a theme replacement", () => {
  const dark = { ...style, text: "#eef7fc", background: "#121a27" };
  assert.ok(markContrast("#1f1f1f", dark.background) < 1.06);
  assert.equal(markEdge(dark, "#1f1f1f"), dark.text);
  assert.equal(markRing(dark, "#1f1f1f"), "0 0 0 1px #eef7fc");
  assert.equal(markEdge(dark, "#ffffff"), undefined);
  assert.equal(markRing(undefined, "#1f1f1f"), undefined);
  assert.equal(markEdge({ ...style, text: "#ffffff", background: "#ffffff" }, "#efefef"), "#000000");
});

test("heat cells use low/mid/high continuously and keep legible labels over both extremes", () => {
  const colors = { ...style, positive: "#ffffff", negative: "#000000", neutral: "#808080" };
  for (const [i, expected] of ["#000000", "#404040", "#808080", "#c0c0c0", "#ffffff"].entries()) {
    const { color, backgroundColor } = heatCell(colors, i / 4);
    assert.equal(backgroundColor, expected);
    assert.ok(markContrast(color, backgroundColor) >= 4.5);
  }
});

test("partial work typography does not invent a chart palette or switch a legacy model's color", () => {
  const figureStyle = { ...figurePresets[0].style, fontWeight: 700, applied: ["fontWeight"] } as const;
  const warm = { theme: "warm", labelPosition: "inside", paletteMode: "provider", figureStyle } as const;
  assert.equal(chartDefaults(warm).background, "#faf7f2");
  for (const kind of chartKinds) {
    assert.equal(chartPalette(kind, figureStyle), false, kind);
    const effective = chartArtwork(kind, warm);
    if (!effective) continue;
    assert.equal(effective.background, "#faf7f2");
    assert.equal(effective.labelPosition, "inside");
    assert.equal(seriesPaint(effective, "a", ["a"], { color: "#cc785c", dash: "solid", symbol: "square" }).color, "#cc785c");
  }
  assert.equal(figureStyle.background, "#ffffff");
  assert.equal(figureStyle.labelPosition, "auto");
  assert.equal(chartPalette("line", { ...figureStyle, series: [{ id: "a", color: "#113355" }] }), true);
  assert.equal(chartPalette("line", { ...figureStyle, series: [{ id: "a", lineStyle: "dashed" }] }), false);
});

test("one edited semantic channel leaves the other original chart colors in place", () => {
  const figureStyle = { ...figurePresets[0].style, positive: "#0f789a", applied: ["positive"] } as const;
  const aa = { theme: "aa", labelPosition: "auto", paletteMode: "provider", figureStyle } as const;
  const heat = chartArtwork("heatmap", aa)!;
  assert.equal(heat.positive, "#0f789a");
  assert.equal(heat.negative, "#f2cecb");
  assert.equal(heat.neutral, "#fbfbf7");
  const correlation = chartArtwork("rank-correlation", aa)!;
  assert.equal(correlation.positive, "#0f789a");
  assert.equal(correlation.negative, "#b57745");
  assert.equal(chartPalette("ternary", figureStyle), false);
  assert.equal(chartPalette("rank-correlation", figureStyle), true);
});

test("one-color palettes retain identity in automatic shapes and dashes without overruling manual channels", () => {
  const mono = { ...figurePresets[0].style, palette: ["#514c81"] };
  const initial = ["晴空", "风鹤", "南山"].map(label => ({
    label, color: "#514c81", dash: "solid", symbol: "circle" as const,
  }));
  const automatic = distinguishSeries(initial, mono, true);
  assert.equal(new Set(automatic.map(item => item.dash)).size, 3);
  assert.equal(new Set(automatic.map(item => item.symbol)).size, 3);
  assert.deepEqual(distinguishSeries(initial.slice().reverse(), mono, true).reverse(), automatic);
  assert.equal(new Set(distinguishSeries(initial, mono, false).map(item => item.symbol)).size, 3);
  const manual = distinguishSeries(initial, { ...mono, series: [{ id: "风鹤", lineStyle: "solid", pointShape: "circle" }] }, true);
  assert.equal(manual[1], initial[1]);
  assert.equal(new Set(manual.map(item => item.symbol)).size, 3);
  const local = distinguishSeries(initial, { ...figurePresets[0].style, localOnly: true, series: [{ id: "晴空", color: "#514c81" }] }, true);
  assert.equal(local[1], initial[1]);
  assert.equal(local[2], initial[2]);
  assert.notDeepEqual(local[0], initial[0]);
  assert.equal(distinguishSeries(initial, undefined, true), initial);
  assert.deepEqual(distinguishSeries(initial, { ...mono, pointShape: "circle", lineStyle: "solid" }, true), initial);
});

test("model shades keep the author's edge; a fill matching the canvas needs ink instead", () => {
  assert.equal(barOutline("#0b89da", "#edf4ea", "#102538", true), "#0b89da");
  assert.equal(barOutline("#0b89da", "#edf4ea", "#102538"), undefined);
  assert.equal(barOutline("#ffffff", "#ffffff", "#111318", true), "#111318");
  assert.equal(barOutline("#ffffff", "#ffffff", "#111318"), "#111318");
  assert.equal(barOutline("#1f1f1f", "#0f172a", "#f8fafc"), "#f8fafc");
});

test("a heatmap-only edit cannot perturb a warm legacy chart; keep the transport value intact", () => {
  const figureStyle = { ...figurePresets[0].style, neutral: "#1158ad", applied: ["neutral"] } as const;
  const warm = { theme: "warm", labelPosition: "inside", paletteMode: "provider", figureStyle } as const;
  const bytes = JSON.stringify(warm);
  for (const kind of ["column", "line", "matrix", "group"] as const) {
    assert.equal(chartPaintScope(kind, figureStyle), undefined);
    assert.equal(chartArtwork(kind, warm), undefined);
    assert.equal(chartPalette(kind, figureStyle), false);
  }
  assert.equal(chartArtwork("heatmap", warm)?.neutral, "#1158ad");
  assert.equal(JSON.stringify(warm), bytes);
});

test("a repeated-color radar keeps its published marks when a neighbor is hidden", () => {
  const mono = { ...style, palette: ["#6b429e"], pointShape: "auto", lineStyle: "auto" } as const;
  const colors = metricPalette(mono, rows);
  const all = radarSeries(rows, colors, undefined, mono);
  assert.equal(new Set(all.map(s => s.dash + "/" + s.symbol)).size, 3);
  assert.deepEqual(radarSeries(rows, colors, [2, 1], mono), [all[2], all[1]]);
  assert.deepEqual(radarSeries(rows, colors, [1], mono), [all[1]]);
  const original = ["#9761df", "#7b226d", "#dc5634"];
  assert.equal(radarSeries(rows, original, [2, 0])[0].color, original[2]);
});

test("pre-indexed palette slots are identical to individual editor swatches", () => {
  const ids = ["云端 B", "02", "云端 A", "运动", "02", "z"];
  const slots = new Map([...new Set(ids)].sort().map((id, index) => [id, index]));
  const palette = { ...style, series: [{ id: "云端 A", color: "#ff3366" }] };
  const inherited = { color: "#456abc", dash: "solid", symbol: "circle" } as const;
  for (const id of [...ids, "missing"]) {
    assert.deepEqual(seriesPaint(palette, id, ids, inherited, slots), seriesPaint(palette, id, ids, inherited));
  }
});

test("dormant series never claims current palette; restoring the exact identity reuses its color", () => {
  const override = { id: "API A/max", color: "#4176ae" };
  const style = { ...figurePresets[0].style, localOnly: true as const, series: [override] };
  assert.equal(liveSeries(style, ["API A/low", "API B/max"]), undefined);
  assert.equal(liveSeries(style, [override.id]), style);
  const global = { ...figurePresets[0].style, series: [override] };
  const active = liveSeries(global, ["API A/low"]);
  assert.equal(active?.series, undefined);
  assert.equal(active?.palette, global.palette);
  assert.deepEqual(style.series, [override]);
  assert.deepEqual(global.series, [override]);
});

test("work center and library PNG use the authored surface only for an applied background", () => {
  const view = { theme: "warm", labelPosition: "auto", paletteMode: "provider" } as const;
  const style = { ...figurePresets[0].style, background: "#18203b" };
  assert.equal(chartBackground(view), "#faf7f2");
  assert.equal(chartBackground({ ...view, figureStyle: style }), "#18203b");
  assert.equal(chartBackground({ ...view, figureStyle: { ...style, applied: ["text"] } }), "#faf7f2");
});

test("metric palette labels follow the renderer's complete roster, identity, grouping and axis", () => {
  const source = { kind: "group", rows, measures: [{ label: "成本" }, { label: "质量" }], selection: [0] };
  const slots = metricSlots(source, false);
  assert.equal(metricLabel({ ...rows[0], group: "云" }), "晴空 · 云");
  assert.equal(metricLabel(rows[0]), "晴空 · 云 · max");
  assert.deepEqual(slots.map(item => item.id), rows.map(row => metricKey(row)));
  assert.deepEqual(slots.map(item => item.label), ["晴空 · 云 · max", "晴空 · 云 · low（未显示）", "晴空 · 海 · max（未显示）"]);
  assert.ok(slots.every(item => item.paletteOnly && item.paletteRole === "模型"));
  assert.deepEqual(metricSlots(source, true).map(item => item.id), ["成本", "质量"]);
  assert.deepEqual(metricSlots({ ...source, kind: "category", selection: [2] }, false).map(item => item.label),
    ["max", "low（未显示）"]);
  assert.deepEqual(metricSlots({ ...source, kind: "benchmark-editions" }, false).map(item => item.label),
    ["晴空 · 云 · max", "晴空 · 云 · low", "晴空 · 海 · max（未显示）"]);
});

test("厂商色位不随双模型对比重排；季度聚合按系列而非厂商", () => {
  const rows = [{ provider: "甲" }, { provider: "乙" }, { provider: "甲" }, { provider: "丙" }];
  const scope = { kind: "trait-elo", rows };
  const labels = (first: number, second: number) => nominalSlots(scope, { first, second })?.map(item => item.label);
  assert.deepEqual(labels(0, 1), ["甲", "乙", "丙（未显示）"]);
  assert.deepEqual(labels(3, 2), ["甲", "乙（未显示）", "丙"]);
  assert.deepEqual(labels(0, 2), ["甲", "乙（未显示）", "丙（未显示）"]);
  assert.ok(nominalSlots({ kind: "box", rows }, {})?.every(item => item.paletteOnly && item.paletteRole === "厂商"));
  assert.equal(nominalSlots({ kind: "heatmap", rows }, {}), undefined);
  const points = [{ series: "时序B" }, { series: "时序B" }, { series: "时序A" }];
  assert.deepEqual(nominalSlots({ kind: "quarter", points }, {})?.map(item => item.id), ["时序B", "时序A"]);
  assert.equal(nominalSlots({ kind: "line", points }, {}), undefined);
});

test("changing only the paper preserves legacy series colors but outlines indistinct marks", () => {
  const original = ["#9a601f", "#ffffff", "#9a601f"];
  const paper = { ...figurePresets[0].style, background: "#9a601f", applied: ["background"] } as const;
  const old = radarSeries(rows, original);
  const next = radarSeries(rows, original, undefined, paper);
  assert.ok(old.every(item => !item.edge));
  assert.deepEqual(next.map(item => item.color), original);
  assert.deepEqual(next[1], old[1]);
  assert.notDeepEqual([next[0].symbol, next[0].dash], [next[2].symbol, next[2].dash]);
  assert.deepEqual(radarSeries(rows, original, [2, 1], paper), [next[2], next[1]]);
  const manual = { ...paper, applied: ["background", "lineStyle", "pointShape"],
    lineStyle: "solid", pointShape: "circle" } as const;
  assert.ok(radarSeries(rows, original, undefined, manual).every(item => item.symbol === "circle" && item.dash === "solid"));
  assert.ok(next[0].edge && next[2].edge);
  assert.notEqual(next[0].edge, original[0]);
  assert.equal(next[1].edge, undefined);
  assert.deepEqual(radarSeries(rows, original, undefined, { ...paper, applied: ["fontSize"] }), old);
});

test("implicit marks use the edited surface only for outlines, without adopting the sample palette", () => {
  const sheets = [
    "stack", "share", "paired", "baseline", "box", "interval", "quarter",
    "personality-ranking", "trait-elo", "matrix", "benchmark-editions",
  ] as const;
  const paper = { ...figurePresets[0].style, background: "#2436d8", applied: ["background"] } as const;
  const aa = { theme: "aa", labelPosition: "auto", paletteMode: "provider", figureStyle: paper } as const;
  for (const kind of sheets) {
    const effective = chartArtwork(kind, aa);
    assert.equal(effective?.background, paper.background);
    assert.equal(providerPalette(effective, rows), undefined);
    assert.equal(chartPalette(kind, paper), false);
  }
  assert.equal(chartArtwork("benchmark-editions", aa)?.grid, "#334155");
  const grid = { ...paper, grid: "#2436d8", applied: ["grid"] } as const;
  assert.equal(chartArtwork("benchmark-editions", { ...aa, figureStyle: grid })?.grid, "#2436d8");
  assert.equal(chartArtwork("paired", { ...aa, figureStyle: grid }), undefined);
});

test("paper-only semantic charts retain their own source ink and heat scale", () => {
  const defaults = { theme: "aa", labelPosition: "auto", paletteMode: "provider" } as const;
  for (const [kind, color] of [["personality-tree", "#755096"], ["cumulative", "#5480aa"]] as const) {
    const figureStyle = { ...figurePresets[0].style, background: color, applied: ["background"] } as const;
    const effective = chartArtwork(kind, { ...defaults, figureStyle })!;
    assert.equal(chartDefaults(defaults, kind).accent, color);
    assert.equal(effective.accent, color);
    assert.ok(markEdge(effective, effective.accent));
    assert.equal(chartPalette(kind, figureStyle), false);
  }
  const figureStyle = { ...figurePresets[0].style, background: "#777376", applied: ["background"] } as const;
  const heat = chartArtwork("heatmap", { ...defaults, figureStyle })!;
  assert.equal(chartPalette("heatmap", figureStyle), false);
  for (let i = 0; i <= 20; i++) {
    const cell = heatCell(heat, i / 20);
    assert.ok(markContrast(cell.color, cell.backgroundColor) >= 4.5);
  }
  const rank = chartArtwork("rank-correlation", { ...defaults, figureStyle })!;
  assert.equal(rank.positive, "#5480aa");
  assert.equal(rank.negative, "#b57745");
});

test("custom paper keeps missing cells readable without changing the heat scale or authored paper", () => {
  for (const background of ["#777376", "#888888", "#ffffff", "#101019"]) {
    const paper = { ...style, background, applied: ["background"] as const };
    const css = figureCardStyle(paper) as Record<string, string>;
    assert.equal(css["--surface"], background);
    for (const key of ["--surface-subtle", "--control", "--control-hover"]) {
      assert.ok(markContrast(css["--ink"], css[key]) >= 4.5, background + " " + key);
    }
    if (background === "#777376") assert.equal(css["--control"], background);
    if (background === "#ffffff") assert.notEqual(css["--control"], background);
  }
  assert.equal(heatMissingInk(), undefined);
  for (const [background, control] of [["#ffffff", "#f5f6fa"], ["#faf7f2", "#f2ede3"], ["#0f172a", "#1e293b"]]) {
    const ink = heatMissingInk({ ...style, background, text: "#757575", applied: ["text"] });
    assert.ok(ink && markContrast(ink, control) >= 4.5);
  }
  assert.equal(figureCardStyle(), undefined);
  assert.equal("--control" in figureCardStyle({ ...style, applied: ["accent"] })!, false);
});

test("unrounded native heat cells choose ink for the actual surface, not quantized picker colors", () => {
  const inkAt = nativeHeatInk({ ...style, background: "#ffffff", text: "#747474", applied: ["text"] })!;
  assert.equal(inkAt(.496), "#000000");
  assert.equal(nativeHeatInk({ ...style, background: "#ffffff", text: "#122334", applied: ["text"] })!(.496), "#122334");
  assert.equal(nativeHeatInk({ ...style, applied: ["positive"] }), undefined);
  assert.equal(nativeHeatInk(), undefined);
});

test("gallery style slots retain first position/last paint, distinguish absent and empty, and read the caller's current radar colors", () => {
  const spec: MetricChartSpec = { kind: "group", title: "合成", description: "", source: "", referenceUrl: "#", rows,
    measures: [{ label: "成本", format: "number", better: "lower", scale: "linear", reversed: false }] };
  const project = (groups: { label: string; originalColor: string }[] | undefined) => galleryStyleSlots(spec, groups, undefined, true, {});
  assert.deepEqual(project(undefined), metricSlots(spec, true));
  assert.deepEqual(project([]), []); // Not the metric fallback.
  const groups = ["A", "B", "A"].map((label, i) => ({ label, originalColor: ["#111111","#222222","#333333"][i] }));
  assert.deepEqual(project(groups), [
    { id: "A", label: "A", originalColor: "#333333", paletteOnly: false },
    { id: "B", label: "B", originalColor: "#222222", paletteOnly: false },
  ]);
  const radar: MetricChartSpec = { ...spec, kind: "radar", rows: [rows[0], rows[1], { ...rows[0], values: [9,7] }] };
  const before=JSON.stringify(radar);
  for (const last of ["#114477","#775511"]) {
    assert.deepEqual(galleryStyleSlots(radar, undefined, ["#111111","#222222",last], false, {}), [
      { id: metricKey(rows[0]), label: metricLabel(rows[0]), originalColor: last, paletteOnly: false },
      { id: metricKey(rows[1]), label: metricLabel(rows[1]), originalColor: "#222222", paletteOnly: false },
    ]);
  }
  assert.equal(JSON.stringify(radar),before);
  const paired: MetricChartSpec = { ...spec, kind: "paired" };
  assert.deepEqual(galleryStyleSlots(paired, undefined, undefined, false, {}), nominalSlots(paired, {}));
});

test("gallery bindings and the saved style agree on exact characters; row and series limits, duplicate rejection stay distinct", () => {
  const spec: MetricChartSpec = { kind: "group", title: "合成", description: "", source: "", referenceUrl: "#", rows, measures: [] };
  const cases: [string,boolean,boolean][]=[
    ["",false,false],[" 前",false,false],["后 ",false,false],["a\nb",false,false],["a\0b",false,false],
    ["A/B",true,true],["a\u007fb",true,true],["🙂".repeat(64),true,true],
    ["🙂".repeat(64)+"a",false,true],["🙂".repeat(120),false,true],["🙂".repeat(120)+"a",false,false],
  ];
  for (const [id,rowOK,seriesOK] of cases) {
    const slots=galleryStyleSlots(spec,[{label:id,originalColor:"#aaaaaa"}],undefined,false,{});
    assert.deepEqual(slots,[{id,label:id,originalColor:"#aaaaaa",paletteOnly:!seriesOK}]);
    for (const [key,allowed] of [["rowColors",rowOK],["series",seriesOK]] as const) {
      assert.equal(validFigureOverrideId(id,key),allowed);
      const item={id,color:"#112233"}, read=()=>readFigureStyle({...style,[key]:[item]});
      if (allowed) { assert.equal(read()[key]?.[0].id,id); assert.throws(()=>readFigureStyle({...style,[key]:[item,item]}),TypeError); }
      else assert.throws(read,TypeError);
    }
  }
});
