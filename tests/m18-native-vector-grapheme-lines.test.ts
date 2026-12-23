import assert from "node:assert/strict";
import { test } from "node:test";
import type { BandLineChartSpec, HistogramChartSpec } from "../src/shared/charts/chart-spec";
import { histogramNativeScene, histogramNativeSvg } from "../src/shared/charts/histogram-native-svg";
import { nativeObservationScene } from "../src/shared/charts/native-observation-svg";
import { nativeVectorPrintPages } from "../src/shared/charts/native-vector-pagination";
import { nativeVectorTextLines } from "../src/shared/charts/native-vector-text";

test("native vector wrap budgets code points, preserves hard/empty lines and never separates an authored grapheme", () => {
  for (const cluster of ["e\u0301", "🇨🇳", "👩‍👩‍👧‍👦", "👍🏽", "葛\u{e0100}"]) {
    const title = "甲甲甲" + cluster + "乙";
    const lines = nativeVectorTextLines(title, 4);
    assert.ok(lines.some(s => s.includes(cluster)));
    assert.equal(lines.join(""), title);
    assert.ok(lines.every(s => s.length > 0));
    if (Array.from(cluster).length > 4) assert.deepEqual(lines, ["甲甲甲", cluster, "乙"]);
  }
  for (const seg of [null, new Intl.Segmenter(undefined, { granularity: "grapheme" })]) {
    assert.deepEqual(nativeVectorTextLines("甲12345\r\n\r乙\n", 3, seg), ["甲12","345","","乙",""]);
    assert.deepEqual(nativeVectorTextLines("", 3, seg), [""]);
    assert.deepEqual(nativeVectorTextLines("e\u0301", 2, seg), ["e\u0301"]);
  }
  assert.throws(() => nativeVectorTextLines("e\u0301e\u0301", 1, null), /无法保证组合文字/);
});

test("histogram and band SVG, print atoms and the font corpus contain the complete original decomposed accent", () => {
  const axis = { label:"测量", unit:"ms", format:"number", scale:"linear", better:"lower", reversed:false } as const;
  const common = { description:"合成", source:"合成", referenceUrl:"#", measure:axis };
  const h:HistogramChartSpec={...common,kind:"histogram",title:"例".repeat(29)+"e\u0301乙",
    edges:Array.from({length:65},(_,i)=>i),rows:[{id:"r",provider:"合成",name:"甲",value:0}]};
  const b:BandLineChartSpec={...common,kind:"band-line",title:"例".repeat(24)+"e\u0301乙",x:axis,
    rows:Array.from({length:35},(_,i)=>({id:"r"+i,provider:"合成",name:"甲",x:i,low:i-1,value:i,high:i+1}))};
  for (const [source,scene] of [[h,histogramNativeScene(h)],[b,nativeObservationScene(b)]] as const) {
    const pages=nativeVectorPrintPages(scene);
    assert.ok(pages.length>1); assert.ok(scene.text.includes("e\u0301乙"));
    const title = (svg: string) => [...svg.matchAll(/<text\b[^>]*font-size="32"[^>]*>([^<]*)<\/text>/g)].map(m=>m[1]);
    const whole=title(histogramNativeSvg(scene,[]));
    assert.equal(whole.join(""),source.title); assert.ok(whole.includes("e\u0301乙"));
    assert.deepEqual(pages.flatMap(page=>title(histogramNativeSvg(page,[]))),whole);
  }
});
