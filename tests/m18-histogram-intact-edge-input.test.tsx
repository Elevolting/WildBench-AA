import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {HistogramEdgeField, parseHistogramEdgeText} from "../src/app/builder/chart-library/histogram-edge-field";
import {histogramCounts} from "../src/shared/charts/histogram";
import {formatExactValue} from "../src/shared/charts/chart-spec";

test("ordinary boundary input never hands a silently cropped, still-valid prefix to the chart", () => {
  const markup=renderToStaticMarkup(<HistogramEdgeField edges={[0,64]} change={()=>{throw Error("unexpected edit");}}/>);
  const input=markup.match(/<input\b[^>]*>/)?.[0];
  assert.ok(input);assert.doesNotMatch(input,/\bmaxlength\s*=/i);
  const expected=Array.from({length:65},(_,i)=>i);
  const text=expected.map(i=>i.toFixed(28)).join(", ");
  assert.equal(text.length,2133);assert.deepEqual(parseHistogramEdgeText(text),expected);
  const values=[0,55,62,63,64,null];
  const full=histogramCounts(parseHistogramEdgeText(text),values);
  const oldPrefix=histogramCounts(parseHistogramEdgeText(text.slice(0,1800)),values);
  assert.deepEqual([full.bins.length,full.bins.at(-1)?.high,full.above,full.missing],[64,64,0,1]);
  assert.deepEqual([oldPrefix.bins.length,oldPrefix.bins.at(-1)?.high,oldPrefix.above],[54,54,4]);
  assert.equal(full.bins.at(-1)?.closedRight,true);
});

test("exact-tiny negative boundaries do not acquire an unintended zero final edge; whole-input length is checked first", () => {
  const expected=Array.from({length:24},(_,i)=>-(24-i)*1e-100);
  const text=expected.map(v=>formatExactValue(v,"number")).join(", ");
  assert.ok(text.length>1800);assert.deepEqual(parseHistogramEdgeText(text),expected);
  assert.equal(parseHistogramEdgeText(text.slice(0,1800)).at(-1),0);
  assert.equal(histogramCounts(parseHistogramEdgeText(text),[0,-1e-100,null]).above,1);
  const at="−１ｅ-２，０；１".padEnd(120_000," ");
  assert.deepEqual(parseHistogramEdgeText(at),[-.01,0,1]);
  assert.throws(()=>parseHistogramEdgeText(at+" "),/超过 120000 字符，未应用/);
  for(const bad of ["1e-400,1","1,1","1,0","0,,1",Array.from({length:66},(_,i)=>i).join(",")]){
    assert.throws(()=>parseHistogramEdgeText(bad));
  }
});
