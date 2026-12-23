import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChartAppearance } from "../src/shared/charts/chart-document";
import { defaultChartAppearance } from "../src/shared/charts/chart-document";
import type { ChartMeasure, ChartSpec } from "../src/shared/charts/chart-spec";
import { planGalleryVisualEdit as plan } from "../src/app/builder/chart-library/gallery-visual-edit-plan";

const info = { title: "合成", description: "不同图型的编辑确认", source: "合成", referenceUrl: "#" };
const axis: ChartMeasure = { label: "耗时", unit: "ms", format: "number", scale: "linear", reversed: false, better: "lower" };
const warning = "正在更改登记单位。此操作不会自动换算数值；请核对表中的原值是否已对应新单位。";

test("saved editor names reset coordinates in order without changing data; blanks inherit only their chosen seed", () => {
  const spec:ChartSpec = { ...info, kind:"scatter", x:axis, y:{...axis,unit:"分"},
    points:[{name:"同名",provider:"合成",series:"指标",x:0,y:-2}] };
  const appearance:ChartAppearance = { ...defaultChartAppearance, theme:"dark", xTickDecimals:0, yTickDecimals:2,
    annotations:[{id:"note",kind:"note",text:"位置",anchor:{x:0,y:-2}}] };
  const next = { ...spec, x:{...spec.x,unit:"s"}, y:{...spec.y,unit:"点"} };
  const before=JSON.stringify({spec,appearance,next});
  const planned=plan({spec,appearance},next);
  assert.equal(planned.confirmation, [warning,"会恢复自动横纵轴显示。","会移除与旧坐标绑定的标注。","应用本次修改？"].join("\n\n"));
  assert.deepEqual(planned.appearance,{...defaultChartAppearance,theme:"dark",showRegisteredAxisUnits:true});
  const seed:ChartAppearance = { ...defaultChartAppearance,theme:"warm" };
  assert.deepEqual(plan({spec,appearance},next,seed),{appearance:{...seed,showRegisteredAxisUnits:true},confirmation:null});
  assert.equal(JSON.stringify({spec,appearance,next}),before);assert.equal(seed.showRegisteredAxisUnits,undefined);
});

test("native axes always label units; changing one field never rewrites 0, null, IDs or author order", () => {
  const spec:ChartSpec={...info,kind:"area-bubble",x:axis,y:{...axis,unit:"分"},measure:{...axis,unit:"项"},
    rows:[{id:"a",name:"同名",provider:"合成",x:0,y:0,area:null},{id:"b",name:"同名",provider:"合成",x:0,y:null,area:0}]};
  const source={spec,appearance:defaultChartAppearance},raw=JSON.stringify(source);
  for(const key of ["x","y","measure"] as const){
    const next:ChartSpec={...spec,[key]:{...spec[key],unit:"新单位"}};
    assert.deepEqual(plan(source,next),{appearance:defaultChartAppearance,confirmation:warning+"\n\n应用本次修改？"});
    assert.deepEqual(plan(source,next,defaultChartAppearance),{appearance:defaultChartAppearance,confirmation:null});
    assert.equal(next.rows,spec.rows);
  }
  assert.equal(JSON.stringify(source),raw);
});

test("a shared stacked total can enable registered units without an unrelated warning", () => {
  const spec:ChartSpec={...info,kind:"stack",measures:[{...axis,label:"甲"},{...axis,label:"乙"}],
    rows:[{name:"同名",provider:"合成",group:"合成",values:[0,null],publicApi:null}]};
  const source={spec,appearance:defaultChartAppearance};
  const next={...spec,measures:spec.measures.map(m=>({...m,componentOf:"共同总量"}))};
  assert.equal(plan(source,spec).appearance.showRegisteredAxisUnits,undefined);
  assert.deepEqual(plan(source,next),{appearance:{...defaultChartAppearance,showRegisteredAxisUnits:true},confirmation:null});
});
