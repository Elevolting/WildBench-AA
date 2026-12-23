import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ChartPaper, ChartView, chartDrawing } from "../src/app/builder/chart-library/chart-library-artwork";
import { verifiedLocalChartPng } from "../src/app/builder/studio/local-chart-batch-read";
import { supportsLocalChartBatchKind } from "../src/shared/local-chart-batch";
import { isNativeObservationSpec } from "../src/shared/charts/native-observation-order";
import { readChartDocument } from "../src/shared/charts/chart-document";

const title="合成旧版 · Spearman",library="old-chart-lab",id="correlation-draft";
const pinned={kind:"chart" as const,id,title,version:1};
const axis={format:"number",scale:"linear",better:"higher",reversed:false} as const;
const values=[[0,8,null,1],[0,8,10,null],[2,4,10,0],[3,1,10,null],[null,0,null,null],[99,99,99,99],[-88,-88,-88,-88]];
const raw={kind:"rank-correlation",title,description:"各指标只用共同样本；来源与数值未修改。",source:"合成出处",referenceUrl:"#",valuesEdited:true,
  measures:[{...axis,label:"质量（分）",unit:"分"},{...axis,label:"耗时（ms）",unit:"ms",better:"lower"},
    {...axis,label:"恒值"},{...axis,label:"稀疏"}],
  rows:values.map((v,i)=>({name:i<2?"同名":i===5?"HIDDEN_CANARY":"合成"+i,provider:"SYNTH_PROVIDER",group:"G",values:v,
    ...(i===5?{hidden:true}:{})})),selection:[3,1,5,0,4,2],
  libraryAppearance:{theme:"warm",paletteMode:"provider",labelPosition:"auto"}};
const rawText=JSON.stringify(raw);
const noop=()=>{};
function art(doc:ReturnType<typeof readChartDocument>,place:"sample"|"gallery") {
  const {spec,appearance}=doc,draw=chartDrawing(spec,appearance);
  return renderToStaticMarkup(<ChartPaper spec={spec} drawing={draw} frame={appearance.figureStyle?.frame} place={place} referenceWidth={1024} locked>
    <ChartView spec={spec} library={{settings:{...appearance,figureStyle:draw.projected},update:noop}}
      dark={draw.dark} paletteMode={appearance.paletteMode} labelPosition={draw.position}
      selectionVisible={place==="gallery"} onSelect={noop} onWeightsChange={noop}/>
  </ChartPaper>);
}
function table(markup:string) {
  const start=markup.indexOf('<table',markup.indexOf('data-testid="library-correlation"'));
  assert.ok(start>=0);return markup.slice(start,markup.indexOf("</table>",start)+8);
}
test("batch rank-correlation is an explicit local PNG allowance; ordinary saved selection, ties, direction, 0 and null reproduce the gallery table",async()=>{
  const req:string[]=[];const expected=readChartDocument(rawText);
  assert.equal(supportsLocalChartBatchKind(expected.spec.kind),true);assert.equal(isNativeObservationSpec(expected.spec),false);
  const png=new Blob([new Uint8Array(24)],{type:"image/png"});let called=0;
  const actual=await verifiedLocalChartPng(library,pinned,()=>true,async doc=>{
    called++;assert.deepEqual(doc,expected);const one=art(doc,"gallery"),batch=art(doc,"sample");
    assert.equal(table(batch),table(one));const t=table(batch);
    const cells=[...t.matchAll(/<tr data-testid="correlation-(\d)-(\d)">([\s\S]*?)<\/tr>/g)]
      .map(m=>[m[1]+m[2],m[3].replace(/<[^>]+>/g,"")]);
    assert.deepEqual(cells.map(x=>x[0]),["01","02","03","12","13","23"]);
    for(const [i,pat] of [/\+1\.004 \/ 5/,/指标无变异3 \/ 5/,/不足 3 项2 \/ 5/,/指标无变异3 \/ 5/,/不足 3 项2 \/ 5/,/不足 3 项1 \/ 5/].entries()) assert.match(cells[i][1],pat);
    assert.ok(t.includes("质量（分）")&&t.includes("耗时（ms）")&&!t.includes("SYNTH_PROVIDER")&&!t.includes("HIDDEN_CANARY"));
    assert.ok(batch.includes("合成出处")&&batch.includes("数据已编辑")&&batch.includes('data-theme="warm"'));
    assert.ok(one.includes('data-export-exclude="true"')&&!batch.includes('id="library-model-selection"'));
    return png;
  },{library:()=>library,verify:async head=>{assert.deepEqual(head,{library,kind:"chart",id,version:1});req.push("head");},
    read:async key=>{assert.equal(key,id);req.push("body");return {id,version:1,body:{id,kind:"chart",document:rawText}};}});
  assert.equal(called,1);assert.equal(actual,png);assert.deepEqual(req,["head","body","head"]);assert.equal(JSON.stringify(raw),rawText);
});
test("protected envelope, unsupported ordinary category and legacy column never render as Spearman",async()=>{
  assert.equal(supportsLocalChartBatchKind("category"),false);assert.equal(supportsLocalChartBatchKind("column"),false);
  for(const [text,code] of [[JSON.stringify({type:"wildbench-protected-paired",...raw}),"protected"],
    [JSON.stringify({...raw,kind:"category",measures:raw.measures.slice(0,1),rows:raw.rows.map(r=>({...r,values:r.values.slice(0,1)}))}),"unsupported"],
    [JSON.stringify({...raw,kind:"column"}),"unsupported"]]){
    let heads=0,draws=0;await assert.rejects(verifiedLocalChartPng(library,pinned,()=>true,async()=>{draws++;throw Error("must not draw");},
      {library:()=>library,verify:async()=>{heads++;},read:async()=>({id,version:1,body:{id,kind:"chart",document:text}})}),
      (e:unknown)=>e instanceof Error&&"code" in e&&e.code===code);
    assert.equal(heads,1);assert.equal(draws,0);
  }
});
