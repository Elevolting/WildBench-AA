import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidElement, type ChangeEvent, type InputHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BulletBandFields } from "../src/app/builder/chart-library/bullet-band-fields";
import { NumericTextInput } from "../src/app/builder/chart-library/chart-edit-inputs";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import type { BulletBand } from "../src/shared/charts/bullet";
import { nativeEditorColumns } from "../src/shared/charts/native-observation-edit";

type Field=Parameters<typeof NumericTextInput>[0];
function fields(n:ReactNode):Field[] {
  if(Array.isArray(n))return n.flatMap(fields);
  if(!isValidElement<Field & {children?:ReactNode}>(n))return [];
  return n.type===NumericTextInput?[n.props]:fields(n.props.children);
}
// Use the real input's change handler, not a second copy of the number parser.
// An invalid result must leave the previous draft edges intact.
function enter(props:Field,raw:string) {
  let edit:(event:ChangeEvent<HTMLInputElement>)=>void=()=>{throw new Error("input was not rendered");};
  function Capture(){
    const field=NumericTextInput(props) as ReactElement<InputHTMLAttributes<HTMLInputElement>>;
    assert.ok(field.props.onChange);edit=field.props.onChange;return field;
  }
  renderToStaticMarkup(<Capture/>);
  let message="";
  const target={value:raw,setCustomValidity:(text:string)=>{message=text;}};
  edit({target,currentTarget:target} as unknown as ChangeEvent<HTMLInputElement>);
  return message;
}
function run(unit:string|undefined,typed:string,label:string) {
  const doc=readChartDocument(JSON.stringify({kind:"bullet",title:"验收",description:"合成输入",source:"合成",referenceUrl:"#",
    measure:{label:"测量",format:"percent",scale:"linear",better:"lower",reversed:false,unit},
    bands:[{low:0,high:5,label:"一"},{low:5,high:10,label:"二"}],
    rows:[{id:"s1",name:"同名",provider:"甲",actual:0,target:null},{id:"s2",name:"同名",provider:"乙",actual:2,target:4}]}));
  const s=doc.spec;if(s.kind!=="bullet")throw new Error("bullet fixture");
  const before=serializeChartDocument(doc),changes:BulletBand[][]=[];
  const field=fields(BulletBandFields({bands:s.bands,measure:s.measure,change:b=>changes.push(b)})).find(f=>f.label===label);
  assert.ok(field);assert.equal(field.format,nativeEditorColumns(s)[0].format);
  const message=enter(field,typed),bands=changes.at(-1)??s.bands;
  const saved=serializeChartDocument({...doc,spec:{...s,bands}});
  const again=readChartDocument(saved).spec;if(again.kind!=="bullet")throw new Error("expected a bullet");
  assert.deepEqual(again.rows,s.rows);assert.deepEqual(again.measure,s.measure);
  return {message,emits:changes.length,unchanged:before===saved,edges:again.bands.map(b=>[b.low,b.high])};
}
test("a seconds axis rejects percent-marked bullet boundaries just like its row values; the two adjacent ranges do not change",()=>{
  for(const label of ["背景首个下界","第 1 区段上界","第 2 区段上界"])for(const raw of ["2%","２％"]){
    const r=run("s",raw,label);
    assert.notEqual(r.message,"");assert.equal(r.emits,0);assert.equal(r.unchanged,true);
    assert.deepEqual(r.edges,[[0,5],[5,10]]);
  }
  assert.deepEqual(run("s","２","第 1 区段上界"),{message:"",emits:1,unchanged:false,edges:[[0,2],[2,10]]});
});
test("compatible and unregistered percentage axes still accept percentages without dividing them by 100",()=>{
  for(const unit of ["%","％","百分比",undefined]){
    assert.deepEqual(run(unit,"２％","背景首个下界"),{message:"",emits:1,unchanged:false,edges:[[2,5],[5,10]]});
    assert.deepEqual(run(unit,"2%","第 1 区段上界"),{message:"",emits:1,unchanged:false,edges:[[0,2],[2,10]]});
  }
});
