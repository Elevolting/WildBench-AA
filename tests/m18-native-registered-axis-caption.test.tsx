import assert from "node:assert/strict";
import {test} from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import {nativeAxisCaption} from "../src/shared/figure-frame";
import {bandXAxisLabel} from "../src/shared/charts/band-x-display";
import {readChartDocument,serializeChartDocument} from "../src/shared/charts/chart-document";
import {createNativeChartTemplate,blankFromNativeChartTemplate} from "../src/shared/charts/native-chart-template";
import {nativeEditorColumns} from "../src/shared/charts/native-observation-edit";
import {isNativeObservationSpec} from "../src/shared/charts/native-observation-order";
import {histogramNativeScene,histogramNativeSvg} from "../src/shared/charts/histogram-native-svg";
import {nativeObservationScene} from "../src/shared/charts/native-observation-svg";
import {nativeVectorPrintPages} from "../src/shared/charts/native-vector-pagination";
import {histogramExample} from "../src/app/builder/chart-library/histogram-example";
import {bulletExample} from "../src/app/builder/chart-library/bullet-example";
import {areaBubbleExample} from "../src/app/builder/chart-library/area-bubble-example";
import {bandLineExample} from "../src/app/builder/chart-library/band-line-example";
import {HistogramView} from "../src/app/builder/chart-library/histogram-view";
import {BulletView} from "../src/app/builder/chart-library/bullet-view";
import {AreaBubbleView} from "../src/app/builder/chart-library/area-bubble-view";
import {BandLineView} from "../src/app/builder/chart-library/band-line-view";

test("native axis captions distinguish authored qualifiers from registered units, without guessing",()=>{
  for(const [label,unit,expected] of [
    ["耗时（ms）","ms","耗时（ms）"],["耗时 (ms)","ms","耗时 (ms)"],
    ["耗时（ms）","s","耗时（ms） · 登记单位：s"],["耗时（MS）","ms","耗时（MS） · 登记单位：ms"],
    ["耗时（阶段一）","s","耗时（阶段一） · 登记单位：s"],["耗时","s","耗时（s）"],
    ["耗时（ms）",undefined,"耗时（ms）"],["幅度（μs）","µs","幅度（μs）"],
  ] as const) assert.equal(nativeAxisCaption({label,unit}),expected);
  assert.equal(bandXAxisLabel({format:"date",label:"时间（UTC）",unit:"UTC"}),"时间（UTC）");
  assert.equal(bandXAxisLabel({format:"date",label:"时间（ms）",unit:"s"}),"时间（ms） · 登记单位：s · 显示 UTC");
});

test("all four native HTML and vector/print captions name the registered unit without changing source rows or names",()=>{
  for(const example of [histogramExample,bulletExample,areaBubbleExample,bandLineExample]){
    for(const unit of ["ms","s"] as const){
      const doc=readChartDocument(JSON.stringify(example.spec)), spec=doc.spec;
      if(!isNativeObservationSpec(spec))throw Error("native sample required");
      const rows=structuredClone(spec.rows),axes=[spec.measure,...(spec.kind==="area-bubble"?[spec.x,spec.y]:spec.kind==="band-line"?[spec.x]:[])];
      for(const axis of axes){axis.label="耗时（ms）";axis.unit=unit;}
      const expected=unit==="s"?"耗时（ms） · 登记单位：s":"耗时（ms）",before=serializeChartDocument(doc);
      const html=renderToStaticMarkup(spec.kind==="histogram"?<HistogramView spec={spec}/>:spec.kind==="bullet"?<BulletView spec={spec}/>:
        spec.kind==="area-bubble"?<AreaBubbleView spec={spec}/>:<BandLineView spec={spec}/>);
      const scene=spec.kind==="histogram"?histogramNativeScene(spec):nativeObservationScene(spec);
      for(const channel of [html,histogramNativeSvg(scene,[]),nativeVectorPrintPages(scene).map(p=>histogramNativeSvg(p,[])).join("")]){
        assert.ok(channel.includes(expected),spec.kind);assert.ok(!channel.includes("耗时（ms）（"+unit+"）"));
      }
      const headers=nativeEditorColumns(spec);
      if(spec.kind==="histogram"||spec.kind==="area-bubble"||spec.kind==="band-line") assert.ok(headers[0].heading.includes(expected));
      if(spec.kind==="bullet") assert.equal(headers[0].heading,"实际值（"+unit+"）");
      const blank=blankFromNativeChartTemplate(createNativeChartTemplate(doc)).spec;
      if(!isNativeObservationSpec(blank))throw Error("native blank required");
      assert.equal(blank.measure.label,"耗时（ms）");assert.equal(blank.measure.unit,unit);assert.deepEqual(blank.rows,[]);
      assert.equal(serializeChartDocument(doc),before);assert.deepEqual(spec.rows,rows);
    }
  }
});
