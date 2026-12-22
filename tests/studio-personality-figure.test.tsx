import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PersonalityRawCellEditor } from "../src/app/builder/studio/_matrix/studio-personality-protected-panel";
import { personalityStudioDownload, StudioPersonalityFigure } from "../src/app/builder/studio/_matrix/studio-personality-view";
import { makePersonalityRawMatrixWork, writePersonalityRawMatrixWork } from "../src/shared/charts/personality-raw-matrix-work";

const label = (i:number)=>i===0?"原甲":"原乙";
const axes=(elo=false)=>[0,1].map(i=>({label:label(i),better:"higher",format:"number",scale:"linear",reversed:false,...(elo?{unit:"Elo"}:{})}));
function fixture(kind:"trait-elo"|"fingerprint"|"personality-ranking"){
  const native={kind,title:"原作者题名",description:"原作者说明",source:"合成来源",referenceUrl:"#",
    measures:axes(kind==="trait-elo"),rows:[[0,null],[400,20],[70,39]].map(values=>({name:"同名",provider:"同厂",group:"原池",values})),
    ...(kind==="personality-ranking"?{weights:[-2,0]}:{})};
  return {native,head:{id:"private-synthetic-personality-chart",library:"private-personality-rendering-library",version:4,raw:JSON.stringify(native)}};
}

test("native Elo SSR pins ordered same-name ordinals and does not expose internal binding; only private JSON can retain choice",async()=>{
  const {native,head}=fixture("trait-elo");
  const document=await makePersonalityRawMatrixWork(head,{kind:"trait-elo",originalFirst:1,originalSecond:0});
  const raw=writePersonalityRawMatrixWork(document);
  const figure=renderToStaticMarkup(<StudioPersonalityFigure document={document}/>);
  assert.ok(figure.includes("Elo 左侧 A：第 2 条")&&figure.includes("右侧 B：第 1 条"));
  assert.ok(figure.includes("90.9%")&&figure.includes("原乙：缺测"));
  assert.ok(figure.includes("原作者说明"));
  assert.ok(!figure.includes("personality-elo-first")&&!figure.includes("personality-elo-second"));
  for(const secret of [head.id,head.library,document.draft.rowIds![0],document.draft.columnIds![0]]) assert.ok(!figure.includes(secret));
  const privateFile=personalityStudioDownload(raw,7,"private"),plain=personalityStudioDownload(raw,7,"public");
  assert.equal(privateFile.text,raw);
  assert.ok(privateFile.fileName.endsWith("v7-private-raw.json"));
  assert.ok(plain.fileName.endsWith("v7-native-chart.json"));
  assert.deepEqual(JSON.parse(plain.text).rows.map((row:{values:number[]})=>row.values),native.rows.map(row=>row.values));
  assert.ok(!plain.text.includes("firstRowId")&&!plain.text.includes("secondRowId")&&!plain.text.includes("90.9%"));
  const editor=renderToStaticMarkup(<PersonalityRawCellEditor wire={raw} busy={false} onDirty={()=>{}}
    onSave={async()=>{}} onClose={()=>{}}/>);
  assert.ok(editor.includes("第 2 条")&&editor.includes("Elo 左侧 A")&&editor.includes("Elo 右侧 B"));
  assert.ok(editor.includes("原值 400")&&!editor.includes("90.9%"));
});

test("native fingerprint freezes explicit original ordinal; ranking weights are visible only as read-only original values",async()=>{
  const f=fixture("fingerprint");
  const snapshot=await makePersonalityRawMatrixWork(f.head,{kind:"fingerprint",originalIndex:1});
  const fig=renderToStaticMarkup(<StudioPersonalityFigure document={snapshot}/>);
  assert.ok(fig.includes("指纹模型：第 2 条")&&fig.includes("+1.40 σ"));
  assert.ok(!fig.includes("personality-fingerprint-model"));
  const r=fixture("personality-ranking");
  const ranked=await makePersonalityRawMatrixWork(r.head,{kind:"pool"}),raw=writePersonalityRawMatrixWork(ranked);
  assert.ok(!renderToStaticMarkup(<StudioPersonalityFigure document={ranked}/>).includes("personality-weights-reset"));
  assert.ok(renderToStaticMarkup(<PersonalityRawCellEditor wire={raw} busy={false} onDirty={()=>{}}
    onSave={async()=>{}} onClose={()=>{}}/>).includes("原权重 -2"));
  assert.deepEqual(JSON.parse(personalityStudioDownload(raw,1,"public").text).weights,[-2,0]);
});
