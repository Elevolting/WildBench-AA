import assert from "node:assert/strict";
import {test} from "node:test";
import {isValidElement,type ReactNode} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import type {ChartMeasure,ChartSpec} from "../src/shared/charts/chart-spec";
import {ChartMeasureFields} from "../src/app/builder/chart-library/chart-measure-fields";
import {chartExamples} from "../src/app/builder/chart-library/examples";

type Edit={title:string;axis:ChartMeasure;onChange:(axis:ChartMeasure)=>void};
function controls(n:ReactNode):Edit[]{
  if(Array.isArray(n))return n.flatMap(controls);
  if(!isValidElement<Partial<Edit>&{children?:ReactNode}>(n))return [];
  const {axis,title,onChange}=n.props;
  return axis&&title&&onChange?[{title,axis,onChange}]:controls(n.props.children);
}
function fixture(kind:ChartSpec["kind"]){const item=chartExamples.find(x=>x.spec.kind===kind);assert.ok(item);return item.spec;}
function surface(initial:ChartSpec){
  let current=initial;
  const fields=ChartMeasureFields({draft:initial,setDraft:update=>{current=typeof update==="function"?update(current):update;}});
  return {markup:renderToStaticMarkup(fields),edit:controls(fields),read:()=>current,replace:(next:ChartSpec)=>{current=next;}};
}
test("axis edits preserve chart rows, independent native fields, paired reverse semantics and specialized controls",()=>{
  const a=fixture("area-bubble"),band=fixture("band-line"),p=fixture("paired");
  if(a.kind!=="area-bubble"||band.kind!=="band-line"||p.kind!=="paired")throw Error("fixture kind");
  const original=JSON.stringify([a,band,p]),av=surface(a);
  assert.deepEqual(av.edit.map(x=>x.title),["X 轴配置","Y 轴配置","面积编码"]);
  const area=/<legend>面积编码<\/legend>([\s\S]*?)<\/fieldset>/.exec(av.markup)?.[1];
  assert.ok(area);assert.doesNotMatch(area,/反转坐标轴|value="date"|value="log"/);
  av.edit[0].onChange({...a.x,unit:"s"});av.edit[1].onChange({...a.y,reversed:!a.y.reversed});
  assert.deepEqual(av.read(),{...a,x:{...a.x,unit:"s"},y:{...a.y,reversed:!a.y.reversed}});
  const result=av.read();if(result.kind!=="area-bubble")throw Error("incorrect apply");assert.equal(result.rows,a.rows);
  av.replace(band);av.edit[0].onChange({...a.x,unit:"ms"});assert.equal(av.read(),band);

  const bv=surface({...band,x:{...band.x,format:"date",unit:"s"}}),text=bv.markup.split("<legend>中值与上下界共用纵轴</legend>");
  assert.equal(text.length,2);assert.match(text[0],/value="date"/);assert.match(text[0],/UTC 毫秒时间戳/);assert.doesNotMatch(text[1],/value="date"|value="log"/);
  bv.edit[1].onChange({...band.measure,better:"lower"});const b=bv.read();
  if(b.kind!=="band-line")throw Error("incorrect band");assert.equal(b.rows,band.rows);assert.equal(b.x.format,"date");assert.equal(b.x.unit,"s");
  const pv=surface(p),other=!p.measures[0].reversed;
  pv.edit[0].onChange({...p.measures[0],reversed:other});const updated=pv.read();
  if(updated.kind!=="paired")throw Error("incorrect pair");assert.ok(updated.measures.every(m=>m.reversed===other));assert.equal(updated.rows,p.rows);
  assert.match(surface(fixture("ternary")).markup,/id="chart-ternary-unit"/);
  assert.match(surface(fixture("benchmark-editions")).markup,/id="benchmark-add-metric-pair"/);
  assert.equal(JSON.stringify([a,band,p]),original);
});
