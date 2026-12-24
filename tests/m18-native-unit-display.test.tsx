import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { nativeDisplayFormat, nativeAxisSummary, nativeFormatNotice, nativeExactValue, nativeQuantity } from "../src/shared/charts/native-unit-display";
import { isNativeObservationSpec } from "../src/shared/charts/native-observation-order";
import { nativeEditorColumns } from "../src/shared/charts/native-observation-edit";
import { blankFromNativeChartTemplate, createNativeChartTemplate } from "../src/shared/charts/native-chart-template";
import { projectNativeVisiblePublication } from "../src/shared/charts/native-visible-publication";
import { histogramNativeScene, histogramNativeSvg } from "../src/shared/charts/histogram-native-svg";
import { nativeObservationScene } from "../src/shared/charts/native-observation-svg";
import { nativeVectorPrintPages } from "../src/shared/charts/native-vector-pagination";
import { histogramExample } from "../src/app/builder/chart-library/histogram-example";
import { bulletExample } from "../src/app/builder/chart-library/bullet-example";
import { areaBubbleExample } from "../src/app/builder/chart-library/area-bubble-example";
import { bandLineExample } from "../src/app/builder/chart-library/band-line-example";
import { HistogramView } from "../src/app/builder/chart-library/histogram-view";
import { BulletView } from "../src/app/builder/chart-library/bullet-view";
import { AreaBubbleView } from "../src/app/builder/chart-library/area-bubble-view";
import { BandLineView } from "../src/app/builder/chart-library/band-line-view";

test("registered numerator controls display only: keep exact currency denominator, percentages, zero and null",()=>{
  for(const unit of ["USD","USD/task","USD / 1M Tokens","美元/任务","US$/task","ＵＳＤ／任务"]) {
    const axis={format:"usd" as const,unit,label:"成本"};
    assert.equal(nativeDisplayFormat(axis),"usd");assert.equal(nativeFormatNotice(axis),"");
    assert.equal(nativeExactValue(2,axis),"$2");assert.equal(nativeQuantity(2,axis),"2 "+unit);
    assert.ok(nativeAxisSummary(axis).includes(unit));
  }
  for(const unit of ["%","％","百分比","%/s","percent"]) assert.equal(nativeDisplayFormat({format:"percent",unit}),"percent");
  for(const [format,unit] of [["usd","EUR/task"],["usd","USDx/task"],["usd","task/USD"],["usd","USD/"],
    ["usd","$"],["usd","CNY/1M Tokens"],["percent","s"],["percent","百分比点"],["percent","bps"],
    ["percent","‰"],["percent","USD/task"],["percent","%//s"]] as const) {
    assert.equal(nativeDisplayFormat({format,unit}),"number");
    assert.equal(nativeExactValue(2.000000000000001,{format,unit}),"2.000000000000001");
    assert.equal(nativeExactValue(0,{format,unit}),"0");assert.equal(nativeExactValue(null,{format,unit}),"缺测");
    assert.ok(nativeFormatNotice({format,unit}).includes("不换算"));assert.equal(nativeQuantity(2,{format,unit}),"2 "+unit);
  }
  assert.equal(nativeExactValue(2,{format:"percent"}),"2%");
  assert.equal(nativeExactValue(0,{format:"usd"}),"$0");
  assert.equal(nativeDisplayFormat({format:"date",unit:"UTC"}),"date");
  assert.equal(nativeAxisSummary({label:"成本（EUR）",format:"usd"}),"成本（EUR）"); // no inferred registration
});

const text=(s:string)=>s.replace(/<[^>]*>/gu,"").replace(/\s/gu,"");
test("four real views, native SVG and printable-vector pages agree; template, snapshot and editable JSON remain faithful",()=>{
  for(const example of [histogramExample,bulletExample,areaBubbleExample,bandLineExample]){
    for(const [format,unit,affix,mismatch] of [["usd","EUR/task","$2",true],["percent","s","2%",true],["usd","USD/task","$2",false],["percent","%","2%",false]] as const){
      const first=readChartDocument(JSON.stringify(example.spec)),s=first.spec;
      if(!isNativeObservationSpec(s))throw Error("native required");
      Object.assign(s.measure,{format,unit,label:"登记量"});
      if(s.kind==="histogram")s.edges=[0,2,5];
      else if(s.kind==="bullet"){s.rows[0].actual=2;s.rows[1].actual=0;s.rows[1].target=null;}
      else if(s.kind==="area-bubble")s.rows[0].area=2;
      else Object.assign(s.rows[0],{value:2,low:0,high:5});
      const original=serializeChartDocument(first),doc=readChartDocument(original),spec=doc.spec;
      if(!isNativeObservationSpec(spec))throw Error("native required");
      const html=renderToStaticMarkup(spec.kind==="histogram"?<HistogramView spec={spec}/>:spec.kind==="bullet"?<BulletView spec={spec}/>:
        spec.kind==="area-bubble"?<AreaBubbleView spec={spec}/>:<BandLineView spec={spec}/>);
      const scene=spec.kind==="histogram"?histogramNativeScene(spec):nativeObservationScene(spec);
      for(const channel of [html,histogramNativeSvg(scene,[]),nativeVectorPrintPages(scene).map(p=>histogramNativeSvg(p,[])).join("")]){
        const words=text(channel);assert.ok(words.includes("登记量（"+unit+"）"),spec.kind);
        assert.equal(words.includes("显示原数，不换算"),mismatch,spec.kind);
        assert.equal(words.includes(affix),!mismatch,spec.kind); // no numeric conversion or extra currency sign
      }
      const col=nativeEditorColumns(spec).find(c=>spec.kind==="area-bubble"?c.key==="area":spec.kind==="band-line"?c.key==="value":true);
      assert.equal(col?.format,mismatch?"number":format); // "2%" cannot be silently entered as two seconds
      const blank=blankFromNativeChartTemplate(createNativeChartTemplate(doc)).spec;
      if(!isNativeObservationSpec(blank))throw Error("native required");
      const projection=projectNativeVisiblePublication(doc);
      assert.equal(blank.measure.format,format);assert.equal(blank.measure.unit,unit);assert.equal(blank.rows.length,0);
      assert.equal(projection.chart.measure.format,format);assert.equal(projection.chart.measure.unit,unit);
      assert.equal(serializeChartDocument(doc),original);
    }
  }
});
test("scalar band X and both independent bubble axes pass their own registered unit, not their neighbour's",()=>{
  const b=readChartDocument(JSON.stringify(bandLineExample.spec)).spec;
  if(b.kind!=="band-line")throw Error("band expected");
  Object.assign(b.x,{format:"usd",unit:"EUR/s",label:"X配置"});b.rows.forEach((r,i)=>r.x=i);
  for(const out of [renderToStaticMarkup(<BandLineView spec={b}/>),nativeObservationScene(b).markup]){
    assert.ok(text(out).includes("X配置（EUR/s）"));assert.ok(!text(out).includes("$2"));
  }
  const a=readChartDocument(JSON.stringify(areaBubbleExample.spec)).spec;
  if(a.kind!=="area-bubble")throw Error("bubble expected");
  Object.assign(a.x,{format:"percent",unit:"s",label:"X耗时"});Object.assign(a.y,{format:"usd",unit:"USD/次",label:"Y费用"});
  const row=a.rows[0];row.x=2;row.y=7;row.area=4;
  for(const out of [renderToStaticMarkup(<AreaBubbleView spec={a}/>),nativeObservationScene(a).markup]){
    const w=text(out);assert.ok(w.includes("X耗时（s）"));assert.ok(w.includes("Y费用（USD/次）"));
    assert.ok(!w.includes("2%"));assert.ok(w.includes("$7"));
  }
});

test("a native date axis does not reinterpret a registered seconds unit as seconds or hide the millisecond timestamp rule",()=>{
  for(const unit of ["UTC","ms","毫秒",undefined]) assert.equal(nativeFormatNotice({format:"date",unit}),"");
  const original=readChartDocument(JSON.stringify(bandLineExample.spec));
  const s=original.spec;if(s.kind!=="band-line")throw Error("band expected");
  Object.assign(s.x,{format:"date",label:"事件时间",unit:"s"});
  s.rows.forEach((r,i)=>r.x=1700000000+i);
  const wire=serializeChartDocument(readChartDocument(serializeChartDocument(original))),doc=readChartDocument(wire);
  if(doc.spec.kind!=="band-line")throw Error("band expected");
  assert.equal(nativeDisplayFormat(doc.spec.x),"date");
  assert.equal(doc.spec.rows[0].x,1700000000);
  assert.equal(nativeExactValue(doc.spec.rows[0].x,doc.spec.x),"1970-01-20T16:13:20.000Z");
  assert.equal(nativeExactValue(.5,doc.spec.x),"0.5 ms UTC");
  for(const out of [renderToStaticMarkup(<BandLineView spec={doc.spec}/>),nativeObservationScene(doc.spec).markup,
    nativeVectorPrintPages(nativeObservationScene(doc.spec)).map(page=>histogramNativeSvg(page,[])).join("")]){
    const words=text(out);assert.ok(words.includes("事件时间（s）"));assert.ok(words.includes("UTC毫秒时间戳显示"));assert.ok(words.includes("登记单位未核实，不换算"));
  }
  assert.equal(serializeChartDocument(doc),wire);
});
