import assert from "node:assert/strict";
import { test } from "node:test";
import { appearanceForSpec, defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/app/builder/chart-library/chart-document";
import { chartExamples } from "../src/app/builder/chart-library/chart-examples";
import { readChartSpec } from "../src/shared/charts/chart-spec";

test("legacy ChartSpec and styled chart files share compatible root fields", () => {
  const column = chartExamples.find(example => example.spec.kind === "column")?.spec;
  if (column?.kind !== "column") throw new TypeError("Missing column example");
  const original = readChartDocument(JSON.stringify(column));
  assert.deepEqual(original.appearance, defaultChartAppearance);
  assert.deepEqual(JSON.parse(serializeChartDocument(original)), JSON.parse(JSON.stringify(original.spec)));
  const appearance = { ...original.appearance, theme: "warm", metricLabel: column.measures[2].label } as const;
  const text = serializeChartDocument({ ...original, appearance });
  assert.deepEqual(readChartDocument(text).appearance, appearance);
  assert.deepEqual(readChartSpec(text), original.spec);
  const renamed = { ...column, measures: column.measures.map((item, n) => n === 2 ? { ...item, label: "替换指标" } : item) };
  assert.equal(appearanceForSpec(appearance, renamed).metricLabel, undefined);
  assert.equal(appearanceForSpec(appearance, { ...column, measures: [...column.measures].reverse() }).metricLabel, appearance.metricLabel);
  assert.throws(() => readChartDocument(serializeChartDocument({ spec: renamed, appearance })), TypeError);
});

test("group axis and color choices remain local to a compatible chart", () => {
  const chart = chartExamples.find(example => example.spec.kind === "group")?.spec;
  if (chart?.kind !== "group") throw new TypeError("Missing group example");
  const appearance = { ...defaultChartAppearance, groupAxis: "benchmark", groupColor: "benchmark" } as const;
  assert.deepEqual(readChartDocument(serializeChartDocument({ spec: chart, appearance })).appearance, appearance);
  assert.deepEqual(appearanceForSpec(appearance, { ...chart, kind: "column" }), defaultChartAppearance);
  for (const patch of [{ groupAxis: 4 }, { groupColor: "unlisted" }, { theme: "unsupported" }, { paletteMode: false }]) {
    assert.throws(() => readChartDocument(JSON.stringify({ ...chart, libraryAppearance: { ...appearance, ...patch } })), TypeError);
  }
});

test("zero-decimal axis formatting round-trips without rewriting measurements or range", () => {
  const spec = chartExamples.find(example => example.spec.kind === "line")?.spec;
  if (spec?.kind !== "line") throw new TypeError("Missing line example");
  const original = readChartDocument(JSON.stringify(spec));
  const appearance = { ...original.appearance, yTickDecimals: 0 };
  const text = serializeChartDocument({ ...original, appearance });
  assert.deepEqual(readChartDocument(text).appearance, appearance);
  assert.deepEqual(readChartSpec(text), original.spec);
  assert.equal(readChartDocument(text).appearance.yDisplay, undefined);
  assert.equal(appearanceForSpec(appearance, { ...spec, y: { ...spec.y, unit: "另一单位" } }, spec).yTickDecimals, undefined);
  assert.throws(() => readChartDocument(serializeChartDocument({ ...original, appearance: { ...appearance, yTickDecimals: 9 } })), TypeError);
});

test("scatter x and y display fields are independent of each other and of original observations", () => {
  const spec = chartExamples.find(example => example.spec.kind === "scatter")?.spec;
  if (spec?.kind !== "scatter") throw new TypeError("Missing scatter example");
  const scatter = readChartSpec(JSON.stringify({ ...spec, x: { ...spec.x, format: "number", scale: "linear" },
    y: { ...spec.y, format: "number", scale: "linear" } }));
  if (scatter.kind !== "scatter") throw new TypeError("Missing numeric scatter");
  const appearance = { ...defaultChartAppearance, xDisplay: { min: 0, max: 60, step: 10 }, xTickDecimals: 2,
    yDisplay: { min: 7, max: 33 }, yTickDecimals: 0 };
  const serialized = serializeChartDocument({ spec: scatter, appearance });
  assert.deepEqual(readChartDocument(serialized).appearance, appearance);
  assert.deepEqual(readChartSpec(serialized), scatter);
  const renamed = appearanceForSpec(appearance, { ...scatter, x: { ...scatter.x, unit: "新单位" } }, scatter);
  assert.deepEqual(renamed, { ...defaultChartAppearance, yDisplay: appearance.yDisplay, yTickDecimals: 0 });
  assert.deepEqual(appearanceForSpec(appearance, { ...scatter, kind: "linked" }, scatter), defaultChartAppearance);
  for (const x of [{ ...scatter.x, format: "date" }, { ...scatter.x, scale: "log" }]) {
    assert.throws(() => readChartDocument(JSON.stringify({ ...scatter, x, libraryAppearance: appearance })), TypeError);
  }
  assert.throws(() => readChartDocument(serializeChartDocument({ spec: scatter, appearance: {
    ...appearance, xDisplay: { min: 4, max: 0 },
  } })), TypeError);
});

test("author registered axes survive document serialization without rewriting values or old appearances", () => {
  const meta={title:"合成轴",description:"作者说明",source:"合成出处",referenceUrl:"#"};
  const axis={label:"耗时",format:"number" as const,scale:"linear" as const,better:"lower" as const,reversed:false};
  const spec=readChartSpec(JSON.stringify({...meta,kind:"scatter",x:{...axis,unit:"秒"},y:{...axis,label:"偏移",unit:"条"},
    points:[{name:"合成行",provider:"合成厂",series:"原系列",x:0,y:-2}]}));
  assert.equal(spec.kind,"scatter");
  if (spec.kind!=="scatter") throw new Error("fixture");
  const ordinary=serializeChartDocument({spec,appearance:defaultChartAppearance});
  assert.ok(!("libraryAppearance" in JSON.parse(ordinary)));
  const appearance={...defaultChartAppearance,showRegisteredAxisUnits:true as const};
  const styled=serializeChartDocument({spec,appearance});
  assert.deepEqual(readChartDocument(styled),{spec,appearance});
  assert.deepEqual(readChartSpec(styled),spec);
  assert.equal(appearanceForSpec(appearance,{...spec,x:axis,y:axis}).showRegisteredAxisUnits,undefined);
  assert.throws(()=>readChartDocument(JSON.stringify({...spec,x:axis,y:axis,libraryAppearance:appearance})),/登记单位/);
});

test("registered unit display round-trips for explicitly authored distribution charts only", () => {
  const meta={title:"合成箱线",description:"作者说明",source:"合成出处",referenceUrl:"#"};
  const measure={label:"差值",unit:"分",format:"number" as const,scale:"linear" as const,better:"higher" as const,reversed:false};
  const box={...meta,kind:"box" as const,measure,
    rows:[{name:"合成",provider:"合成厂",low:-4,q1:-2,median:0,q3:1,high:5}]};
  const interval={...meta,kind:"interval" as const,measure,
    rows:[{name:"合成",provider:"合成厂",low:-2,value:0,high:3,samples:0,rankRange:"合成范围"}]};
  const appearance={...defaultChartAppearance,showRegisteredAxisUnits:true as const};
  for (const spec of [box,interval]) {
    assert.deepEqual(readChartDocument(serializeChartDocument({spec,appearance})),{spec,appearance});
    assert.equal(appearanceForSpec(appearance,{...spec,measure:{...measure,unit:undefined}}).showRegisteredAxisUnits,undefined);
    assert.ok(!("libraryAppearance" in JSON.parse(serializeChartDocument({spec,appearance:defaultChartAppearance}))));
  }
  assert.throws(()=>readChartSpec(JSON.stringify({...interval, rows:[{...interval.rows[0],high:-1}]})),/低值 ≤ 均值 ≤ 高值/);
});
