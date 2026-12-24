import test from "node:test";
import assert from "node:assert/strict";
import { figurePresets, readFigureStyle, type FigureStyle } from "../src/shared/figure-style";
import { framePresets } from "../src/shared/figure-frame";
import { readChartDocument, serializeChartDocument, type ChartAppearance } from "../src/shared/charts/chart-document";
import { nativeObservationScene } from "../src/shared/charts/native-observation-svg";
import { histogramNativeSvg } from "../src/shared/charts/histogram-native-svg";
import { nativeVectorPrintPages } from "../src/shared/charts/native-vector-pagination";
import { nativeVectorPaper } from "../src/app/builder/chart-library/chart-surface";

const aa: ChartAppearance = { theme:"aa", paletteMode:"provider", labelPosition:"auto" };
const original = figurePresets[0].style;
const m = {label:"耗时",unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false};
function sample(kind:"area-bubble"|"band-line", style: FigureStyle) {
  const row = {id:"synthetic-row-1",name:"甲",provider:"合成"};
  return readChartDocument(JSON.stringify({title:"合成色差",description:"作者说明",source:"合成出处",referenceUrl:"#",
    ...(kind==="area-bubble" ? {kind,x:m,y:m,measure:m,rows:[{...row,x:0,y:2,area:4}]}
      : {kind,x:m,measure:m,rows:[{...row,x:0,low:0,value:2,high:4}]}),
    libraryAppearance:{...aa,figureStyle:style}}));
}

test("opaque native SVG and print pages resolve invisible ink on the actual paper without changing authored values",()=>{
  for(const [background,text,expected] of [
    ["#ffffff","#ffffff","#000000"], ["#151515","#151515","#ffffff"], ["#151515","#70ebac","#70ebac"],
  ]){
    for(const kind of ["area-bubble","band-line"] as const){
      const doc=sample(kind,{...original,background,text,accent:"#b98037"});
      const before=serializeChartDocument(doc);assert.ok(doc.spec.kind==="area-bubble"||doc.spec.kind==="band-line");
      const p=nativeVectorPaper(doc.appearance,kind);assert.deepEqual([p.paper,p.text,p.accent],[background,expected,"#b98037"]);
      const scene=nativeObservationScene(doc.spec,p);
      for(const svg of [histogramNativeSvg(scene,[]),...nativeVectorPrintPages(scene).map(page=>histogramNativeSvg(page,[]))]){
        assert.match(svg,new RegExp('<rect width="\\d+" height="\\d+" fill="'+background+'"'));
        assert.ok(svg.includes("data-coordinate-tick="));
        const labels=[...svg.matchAll(/<text\b[^>]*>/g)].map(match=>match[0]);assert.ok(labels.length>10);
        assert.ok(labels.every(el=>el.includes('fill="'+expected+'"')));
      }
      assert.equal(serializeChartDocument(doc),before);
      assert.deepEqual([doc.appearance.figureStyle?.background,doc.appearance.figureStyle?.text],[background,text]);
    }
  }
});

test("native paper resolves only applied swatches and actual frame surface; defaults and visibility stay intact",()=>{
  for(const [theme,paper,ink] of [
    ["aa","#ffffff","#111318"],["academic","#ffffff","#111318"],["dark","#0f172a","#f8fafc"],["warm","#faf7f2","#1c1917"],
  ] as const){
    const p=nativeVectorPaper({...aa,theme},"histogram");assert.deepEqual([p.paper,p.text],[paper,ink]);
  }
  // Deliberately invalid hidden color: a defensive helper case, not a loadable work.
  const s:FigureStyle={...original,background:"#ffffff",text:"#70ebac",applied:["background"],
    frame:{...framePresets[1].frame,background:"#000000",source:"hidden"}};
  const frozen=JSON.stringify(s),p=nativeVectorPaper({...aa,figureStyle:s},"bullet");
  assert.deepEqual([p.paper,p.text,p.showSource,p.accent],["#000000","#ffffff",false,"#7c3aed"]);
  assert.throws(() => readFigureStyle(s), /未指定字段/);
  const canonical = readFigureStyle({ ...s, text: original.text }); assert.deepEqual(nativeVectorPaper({ ...aa, figureStyle: canonical }, "bullet"), p);
  const q = nativeVectorPaper({ ...aa, figureStyle: readFigureStyle({ ...canonical, applied: ["background", "text"], text: "#70ebac" }) }, "bullet");
  assert.deepEqual([q.paper,q.text],["#000000","#70ebac"]);assert.equal(JSON.stringify(s),frozen);
});
