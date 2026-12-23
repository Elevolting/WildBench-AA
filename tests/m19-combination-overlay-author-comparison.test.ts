import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MatrixOverlayGainView } from "../src/app/builder/studio-overlay-views";
import { useMatrixVisuals } from "../src/app/builder/studio/_matrix/studio-matrix-visuals";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { fixture } from "./m19-combination-gain-fixture";

const defaultValues: (number|null)[][] = [[7,9],[0,0],[42,null],[15,123]];

function paper(units: (string | undefined)[], format: "number" | "usd" | "percent", typed = true,
  values = defaultValues, sort: "upper" | "gain" = "upper") {
  const presentation = { ...defaultMatrixPresentation("overlay-gain"), overlaySort:sort };
  const seed = readMatrixFile(JSON.stringify({ kind: "matrix", title: "合成作者对照", description: "测试", source: "合成", referenceUrl: "#",
    measures: ["基础", "增强"].map((s,i) => ({ label: "任务表现（"+s+"）", format, unit: units[i],
      better: "higher", scale: "linear", reversed: false, comparisonGroup: "任务表现" })),
    rows: values.map((values,i) => ({ name: "同名", provider: "合成", group: "组", values,
      ...(typed ? { participant: [fixture.entrants.HA,fixture.entrants.HB,fixture.entrants.A,fixture.entrants.JA][i%4] } : {}) })) }));
  const draft = readMatrixFile(serializeMatrixFile({ ...seed, weights: [50,50], rowIds:values.map((_,i)=>"r"+i), columnIds:["c1","c2"],
    artwork:{ logos:[],entries:[] }, presentation,
    appearance: { ...seed.appearance, participation: values===defaultValues ? { 0:[0,1,2,3], 1:[0,1,2] } : {} } }));
  const raw = serializeMatrixFile(draft);
  let issue: string | null = null;
  function Preview() {
    const v = useMatrixVisuals(draft,presentation,{});
    issue = v.chartIssue;
    return createElement(MatrixOverlayGainView,{ ...v.comparisonProps, pair:v.gainPair, rowLabels:v.previewLabels,
      combinationRoster:v.publication.combinationRoster, options:presentation, onPairChange:()=>{}, onOptionsChange:()=>{} });
  }
  const html = renderToStaticMarkup(createElement(Preview));
  assert.equal(serializeMatrixFile(draft),raw);
  assert.deepEqual(draft.spec.rows.map(r=>r.values),values);
  return {html,issue};
}

test("普通组合两列未登记或登记不同时不算差；旧无组合列图不改", () => {
  for (const units of [[],["分",undefined],["ms","s"],["USD/task","USD/1M tokens"]]) {
    const {html,issue} = paper(units,"number");
    assert.match(String(issue),/须明确登记同一完整单位/);
    assert.match(html,/id="studio-overlay-incompatible"/);
    assert.doesNotMatch(html,/studio-overlay-base-bar|>\+2</);
  }
  const old = paper([],"number",false);
  assert.equal(old.issue,null); assert.match(old.html,/增强） 增益对比/); assert.match(old.html,/>\+2</);
  assert.doesNotMatch(old.html,/不是单项与组合的实测增益/);
});

test("同单位只呈作者登记差，按登记单位印原值、保真零、不借缺测或未参格", () => {
  const {html,issue} = paper(["EUR/task","EUR/task"],"usd");
  assert.equal(issue,null); assert.match(html,/作者登记值差值对照/); assert.match(html,/不是单项与组合的实测增益/);
  assert.match(html,/7 EUR\/task → 9 EUR\/task/); assert.match(html,/>\+2 EUR\/task</);
  assert.match(html,/0 EUR\/task → 0 EUR\/task/);
  assert.equal((html.match(/studio-overlay-base-bar/g)??[]).length,2);
  assert.match(html,/route/); assert.match(html,/generate/);
  assert.doesNotMatch(html,/\$[0-9]|123 EUR|42 EUR|local-A|实验-甲/);
  const pct = paper(["%","%"],"percent");
  assert.match(pct.html,/7 % → 9 %/); assert.match(pct.html,/>\+2 个百分点</);
});

test("作者登记差按原十进制精确相减；同差稳定、负差与真实极小差不吞零", () => {
  const {html} = paper(["分","分"],"number",true,[[0.2,0.3],[0.7,0.8],[5e-324,1e-323],[9,9],[0.3,0.2]],"gain");
  const titles = [...html.matchAll(/<title>([^<]*作者登记差值 Δ [^<]+)<\/title>/g)].map(m=>m[1]);
  assert.equal(titles.length,5);
  assert.match(titles[0],/0\.2 分 .*0\.3 分 · 作者登记差值 Δ \+0\.1 分$/);
  assert.match(titles[1],/0\.7 分 .*0\.8 分 · 作者登记差值 Δ \+0\.1 分$/);
  assert.match(titles[2],/作者登记差值 Δ \+5e-324 分$/);
  assert.match(titles[3],/作者登记差值 Δ 0 分$/);
  assert.match(titles[4],/作者登记差值 Δ -0\.1 分$/);
  assert.doesNotMatch(html,/0\.09999999999999998|0\.10000000000000009/);
});

test("密集长金额不在相邻柱上叠字；短编号及同序完整可换行金额，不按长串撑宽整张纸", () => {
  for (const n of [6,200]) {
    const {html} = paper(["USD/1M tokens","USD/1M tokens"],"usd",true,
      Array.from({length:n},(_,i)=>[123456.75+i,234567.875+i]));
    const plot = html.slice(html.indexOf('<svg role="img"'),html.indexOf('柱上编号对应以下'));
    const outlined = [...plot.matchAll(/<text [^>]+>#(\d+)<\/text>/g)].map(m=>+m[1]);
    assert.deepEqual(outlined,Array.from({length:n},(_,i)=>i+1));
    assert.doesNotMatch(plot,/<text [^>]+>[^<]*USD\/1M tokens[^<]*<\/text>/);
    assert.match(html,/overflow-x:auto/); assert.match(html,/overflow-wrap:anywhere/);
    const width=Number(/viewBox="0 0 ([\d.]+) /.exec(plot)?.[1]);
    assert.ok(width>0 && width<Math.max(1000,n*144+2000));
    const key=html.slice(html.indexOf('<ol aria-label="按柱上编号'));
    assert.equal((key.match(/<li>/g)??[]).length,n);
    assert.match(key,/123,456\.75 USD\/1M tokens → 234,567\.875 USD\/1M tokens；作者登记差值 \+111111\.125 USD\/1M tokens/);
  }
});
