import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NativeTemplatePaintDetails } from "../src/app/builder/chart-library/native-template-paint-details";
import { channelNames } from "../src/app/builder/figure-presets";
import { figurePresets, readFigureStyle, withFigureFrame } from "../src/shared/figure-style";
import { framePresets } from "../src/shared/figure-frame";

const classic = figurePresets[0].style;
const render = (style?: typeof classic) => renderToStaticMarkup(<NativeTemplatePaintDetails style={style} />);

test("sparse templates disclose exactly the authored channel and distinguish real accent colors", () => {
  const colors = ["#166534", "#993366"];
  const html = colors.map(accent => render(readFigureStyle({ ...classic, accent, applied: ["accent"] })));
  assert.notEqual(html[0], html[1]);
  for (const [i, view] of html.entries()) {
    assert.ok(view.includes("将带入的整图外观（1 项）") && view.includes("<dt>强调色</dt>"));
    assert.ok(view.includes("<code>" + colors[i] + "</code>") && view.includes("background-color:" + colors[i]));
    assert.ok(!view.includes(colors[1-i]) && !view.includes("<dt>文字色</dt>") && !view.includes(classic.background));
  }
  assert.equal(render(), "");

});

test("full and partial disclosures retain palette order, zeros and human labels without exposing source overrides", () => {
  const palette = ["#123456", "#ABCDEF", "#123456"];
  const style = readFigureStyle({ ...classic, palette, radius: 0, font: "editorial", labelPosition: "inside", legend: "hidden",
    rowColors: [{ id: "private-row-canary", color: "#112233" }], series: [{ id: "private-series-canary", color: "#445566" }] });
  const view = render(style);
  assert.equal((view.match(/<dt>/g) ?? []).length, Object.keys(channelNames).length);
  for (const label of Object.values(channelNames)) assert.ok(view.includes("<dt>" + label + "</dt>"));
  assert.deepEqual([...view.slice(view.indexOf("<ol"), view.indexOf("</ol>")).matchAll(/<code>(#[\da-f]+)<\/code>/gi)]
    .map(m => m[1]), palette);
  assert.ok(view.includes("0 px") && view.includes("编辑衬线") && view.includes("内部") && view.includes("隐藏"));
  assert.doesNotMatch(view, /private-|#112233|#445566|<input|<button/i);
  const limited = render(readFigureStyle({ ...classic, fontWeight: 600, applied: ["fontWeight"] }));
  assert.equal((limited.match(/<dt>/g) ?? []).length, 1); assert.match(limited, /<dt>字重<\/dt><dd>600<\/dd>/);
  assert.ok(!limited.includes("<code>"));
});

test("frames without a global paint disclose only actual paper dimensions, including zero", () => {
  const frame = framePresets[0].frame;
  const first = render(withFigureFrame(undefined, { ...frame, padding: 23 }));
  const second = render(withFigureFrame(undefined, { ...frame, padding: 28 }));
  assert.ok(first.includes("将带入的外框尺寸") && first.includes("<dt>内边距</dt><dd>23 px"));
  assert.ok(second.includes("<dt>内边距</dt><dd>28 px") && first !== second);
  assert.match(first, /<dt>绘图区最小高度<\/dt><dd>0 px（随内容）<\/dd>/);
  assert.ok(!first.includes("<code>") && !first.includes("<dt>外框圆角</dt><dd>undefined"));
  assert.ok(!first.includes("<dt>画幅内容宽度</dt>") && !first.includes("<dt>背景</dt>"));
  assert.equal(render(withFigureFrame(undefined, { ...frame, tableOnly: true })), "");
});
