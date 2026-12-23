import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkStore } from "../src/backend/work-library/store";
import { parseSnapshot } from "../src/shared/work-library";
import { readBenchmarkParticipant, type BenchmarkParticipant } from "../src/shared/benchmark-participant";
import { participantCaption, participantLabelScope, participantSearch } from "../src/shared/participant-display";
import { readDataset, type RankingDataset } from "../src/shared/ranking";
import { appendRankingParticipant } from "../src/shared/participant-add";
import { readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { rankingFilter, rankingLabelFor } from "../src/app/builder/_leaderboards/ranking-filters-data";
import { chartLabelsFor, chartLabelsForObservations } from "../src/app/builder/_leaderboards/ranking-chart-labels";
import { resolveRankingPair } from "../src/app/builder/_leaderboards/ranking-pair";
import { toEditableRows, parseEditableRows } from "../src/app/builder/_overview/editable-ranking-rows";
import { overviewData } from "../src/app/builder/_overview/ranking-overview-data";
import { CompareView } from "../src/app/builder/compare-view";
import { matrixRowLabels } from "../src/app/builder/matrix-row-labels";
import { mergeMatrixRow } from "../src/app/builder/studio/_matrix/matrix-edits";
import { useMatrixVisuals } from "../src/app/builder/studio/_matrix/studio-matrix-visuals";
import { MatrixTablePreview } from "../src/app/builder/studio/_matrix/studio-matrix-table-preview";
import { publishedMatrixMarkdown } from "../src/app/builder/studio/_matrix/matrix-publication";
import { rankingToMarkdown } from "../src/app/builder/markdown-export";

const ids=["row-hx","row-hy","row-hz","row-private-twin"];
const values=[0,2.125,1,3];
const colors=["#551188","#118855","#665522","#1177aa"];
const members=(h:string,a:string,level:string,endpoint:string,flip=false):BenchmarkParticipant=>{
  const member=(name:string,kind:"harness"|"model",role:string)=>({kind,catalogId:"CAT-PRIVATE-"+name,name,provider:"合成厂",role,
    version:"v1",effort:kind==="model"?level:null,endpoint,serviceTier:null,configuration:"SETTING-PRIVATE"});
  const h1=member(h,"harness","执行"),m1=member(a,"model","生成");
  return readBenchmarkParticipant({id:"ENTRY-PRIVATE-"+endpoint,displayName:"同名",schema:1,mode:"sequence",members:flip?[m1,h1]:[h1,m1]});
};
const recipes=[members("框架甲","模型甲","max","SERVER-PRIVATE-1"),members("框架乙","模型甲","low","SERVER-PRIVATE-2"),members("框架甲","模型乙","max","SERVER-PRIVATE-3",true),members("框架乙","模型甲","low","SERVER-PRIVATE-4")];
function fixtures(){
  const stub=readDataset(JSON.stringify({title:"合成榜",metric:"分",source:"合成",sourceUrl:"#",models:[{name:"初",provider:"合成厂",score:0,publicApi:null,cost:null}]}));
  let board:RankingDataset={...stub,models:[]};
  for(const [i,participant] of recipes.entries())board=appendRankingParticipant(board,{rowId:ids[i],participant,score:values[i],enrolled:[]});
  board=readDataset(JSON.stringify({...board,models:board.models.map((r,i)=>({...r,customColor:colors[i]}))}));
  const measures=[{label:"质量",format:"number",better:"higher",scale:"linear",reversed:false},{label:"耗时",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:false}];
  const m=readMatrixFile(JSON.stringify({title:"同稿合成矩阵",description:"测试",source:"合成",referenceUrl:"#",kind:"matrix",measures,rows:recipes.map((participant,i)=>({
    name:"同名",provider:"合成厂",group:"测试",participant,values:[values[i],i===1?0:null]
  }))}));
  const matrix:MatrixDraft={...m,columnIds:["score","latency"],rowIds:[...ids],weights:[100,0],sortByWeighted:false,
    appearance:{...m.appearance,participation:{1:[1,2]},cellDisplay:ids.map((row,i)=>({row,column:"score",decimals:[0,3,2,1][i],color:colors[i]}))},
    presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]}};
  return {board,matrix:readMatrixFile(serializeMatrixFile(matrix))};
}
const noPrivate=(text:string)=>assert.doesNotMatch(text,/SERVER-PRIVATE|ENTRY-PRIVATE|CAT-PRIVATE|SETTING-PRIVATE/);
const table=(d:MatrixDraft)=>{
  function Paper(){return createElement(MatrixTablePreview,{visuals:useMatrixVisuals(d,d.presentation!,{}),sample:true});}
  return renderToStaticMarkup(createElement(Paper));
};
function rowHtml(html:string,id:string){
  const row=html.match(new RegExp('<tr[^>]*data-matrix-output-row="'+id+'"[^>]*>[\\s\\S]*?</tr>'));
  assert.ok(row,id);return row[0];
}
test("safe public recipe labels, role/tier search and PK preserve current keys, including private-only twins",()=>{
  const {board,matrix}=fixtures(),scoped=participantLabelScope(board.models),name=rankingLabelFor(board.models);
  const faces=scoped.map(name);assert.equal(new Set(faces).size,4);
  assert.match(faces[1],/框架乙.*执行.*→.*模型甲.*生成.*档位 low.*同名方案 1/);
  assert.match(faces[2],/模型 模型乙.*生成.*→.*Harness 框架甲.*执行/);
  assert.match(faces[3],/同名方案 2/); noPrivate(JSON.stringify(faces));
  assert.deepEqual([...participantLabelScope([...board.models].reverse())].reverse().map(participantCaption),scoped.map(participantCaption));
  assert.equal(participantCaption(participantLabelScope([scoped[3]])[0]),participantCaption(scoped[3]));
  assert.ok(scoped.every((r,i)=>JSON.stringify(r)===JSON.stringify(board.models[i])));
  const search=(q:string)=>board.models.filter(rankingFilter(board,new URLSearchParams({q}))).map(r=>r.rowId);
  assert.deepEqual(search("框架乙 low"),[ids[1],ids[3]]);assert.deepEqual(search("生成 max"),[ids[0],ids[2]]);assert.deepEqual(search("SERVER-PRIVATE"),[]);
  assert.equal(participantCaption({name:"纯项"}),undefined);assert.equal(participantSearch({name:"纯项"}),"");
  const matrixLabels=matrixRowLabels(matrix.spec.rows);assert.match(matrixLabels[1],/同名方案 1/);assert.match(matrixLabels[3],/同名方案 2/);
  assert.deepEqual(matrixLabels,[...matrixRowLabels([...matrix.spec.rows].reverse())].reverse());
  const points=chartLabelsForObservations(scoped.map((r,i)=>({...r,sourceObservation:i+1})));
  assert.ok(points[1].full.includes("原点 2")&&points[1].full.includes("框架乙"));noPrivate(JSON.stringify(points));
  const ordered=[scoped[3],scoped[1]],pair=resolveRankingPair(ordered.map(r=>r.rowId!),{left:ids[1],right:ids[3]});
  assert.deepEqual([pair.leftIndex,pair.rightIndex,pair.canCompare],[1,0,true]);
  const page=renderToStaticMarkup(createElement(CompareView,{sorted:ordered,dataset:board,customColors:{},selection:{left:1,right:0,change:()=>{throw new Error("reading must not edit");}}}));
  noPrivate(page);assert.match(page,/同名方案 1/);assert.match(page,/同名方案 2/);
  assert.equal(new Set(chartLabelsFor(ordered).map(x=>x.compact)).size,2);
  const kept=overviewData(board,scoped.map((r,i)=>({...r,hidden:i===0,selectionKey:r.rowId!,sourceIndex:i,color:colors[i]})),new URLSearchParams("q=框架乙&top=1"));
  assert.deepEqual(kept.sorted.map(r=>r.rowId),[ids[3]]);
  noPrivate(rankingToMarkdown(board,ordered));noPrivate(publishedMatrixMarkdown(matrix,matrix.presentation!));
  assert.match(publishedMatrixMarkdown(matrix,matrix.presentation!),/同名方案 2/);
});
test("same synthetic entrants: hidden-first sorted paper and saved overview roundtrip; cold reopen and single-target edit preserve peer membership/styles/values",t=>{
  const {board,matrix}=fixtures(),folder=mkdtempSync(join(tmpdir(),"m19-participant-roundtrip-"));
  const rid="synthetic-ranking",mid="synthetic-matrix",at="2026-12-23T00:00:00.000Z";
  let db=new WorkStore(folder);
  t.after(()=>{db.close();rmSync(folder,{force:true,recursive:true});});
  const saveRank=(version:number,data:RankingDataset)=>db.save({id:rid,baseVersion:version,operationId:"r-"+version,body:{id:rid,updatedAt:at,dataset:data,customColors:{}}});
  const saveMatrix=(version:number,data:MatrixDraft)=>db.save({id:mid,baseVersion:version,operationId:"m-"+version,body:{id:mid,kind:"matrix",document:serializeMatrixFile(data)}});
  const readRank=()=>parseSnapshot(JSON.parse(JSON.stringify(db.get(rid)))).body.dataset;
  const readMatrix=()=>readMatrixFile(String(db.get(mid)!.body.document));
  const cold=()=>{db.close();db=new WorkStore(folder,{create:false});};
  const savedFirstRank=saveRank(0,board).snapshot.body,savedFirstMatrix=saveMatrix(0,matrix).snapshot.body;
  const before=readRank(),first=toEditableRows(before.models,"test");
  const replaced=parseEditableRows(first,before,before.costLabel);
  assert.deepEqual(readDataset(JSON.stringify({...before,models:replaced})),before);
  const order=[0,3,1,2];
  const hiddenSorted={...before,displayOrder:"manual" as const,models:order.map(i=>i===0?{...replaced[i],hidden:true}:replaced[i])};
  const m=readMatrix(),matrixHidden={...m,sortByWeighted:true,spec:{...m.spec,rows:m.spec.rows.map((r,i)=>i? r:{...r,hidden:true})}};
  saveRank(1,hiddenSorted);saveMatrix(1,matrixHidden);cold();
  const round=readRank(),mc=readMatrix(),paint=table(mc);
  assert.deepEqual(round.models.map(r=>r.rowId),order.map(i=>ids[i]));
  for(const r of round.models){const i=ids.indexOf(r.rowId!);assert.deepEqual(r.participant,recipes[i]);assert.equal(r.score,values[i]);assert.equal(r.customColor,colors[i]);}
  assert.doesNotMatch(paint,/data-matrix-output-row="row-hx"/);assert.match(rowHtml(paint,ids[1]),/2\.125/);assert.match(rowHtml(paint,ids[1]),/#118855/);assert.doesNotMatch(rowHtml(paint,ids[1]),/#551188/);
  assert.match(rowHtml(paint,ids[3]),/3\.0/);noPrivate(paint);
  assert.deepEqual(mc.appearance.cellDisplay,matrix.appearance.cellDisplay);assert.deepEqual(mc.appearance.participation,{1:[1,2]});
  assert.deepEqual(mc.spec.rows.map(r=>r.values),[[0,null],[2.125,0],[1,null],[3,null]]);
  const shownRank={...round,models:round.models.map(r=>{if(!r.hidden)return r;const copy={...r};delete copy.hidden;return copy;})};
  const shownMatrix={...mc,spec:{...mc.spec,rows:mc.spec.rows.map(r=>{if(!r.hidden)return r;const copy={...r};delete copy.hidden;return copy;})}};
  saveRank(2,shownRank);saveMatrix(2,shownMatrix);cold();
  const reopenRank=readRank(),reopenMatrix=readMatrix(),paintAll=table(reopenMatrix);
  assert.deepEqual(reopenMatrix.rowIds,ids);assert.match(rowHtml(paintAll,ids[0]),/#551188/);
  const form=toEditableRows(reopenRank.models,"edit").map(r=>r.rowId===ids[1]?{...r,score:"8.375"}:r);
  const edited={...reopenRank,models:parseEditableRows(form,reopenRank,reopenRank.costLabel)};
  const changedMatrix={...reopenMatrix,spec:{...reopenMatrix.spec,rows:reopenMatrix.spec.rows.map((r,i)=>reopenMatrix.rowIds![i]===ids[1]?mergeMatrixRow(r,undefined,undefined,[8.375,undefined]):r)}};
  saveRank(3,edited);saveMatrix(3,changedMatrix);cold();
  const last=readRank(),ml=readMatrix();
  for(const r of last.models){const prior=reopenRank.models.find(x=>x.rowId===r.rowId)!;if(r.rowId===ids[1]){assert.equal(r.score,8.375);assert.deepEqual(r.participant,prior.participant);assert.equal(r.originalMeasurement?.score,2.125);}else assert.deepEqual(r,prior);}
  assert.deepEqual(ml.appearance,reopenMatrix.appearance);assert.deepEqual(ml.rowIds,reopenMatrix.rowIds);
  for(const [i,r] of ml.spec.rows.entries())assert.deepEqual(r,i===1?{...reopenMatrix.spec.rows[i],values:[8.375,0]}:reopenMatrix.spec.rows[i]);
  assert.deepEqual(db.history(rid).map(s=>s.version),[4,3,2,1]);assert.deepEqual(db.history(mid).map(s=>s.version),[4,3,2,1]);
  assert.deepEqual(db.history(rid)[3].body,savedFirstRank);assert.deepEqual(db.history(mid)[3].body,savedFirstMatrix);
});

test("compact-only role collisions keep their original roster labels after reorder, hiding, or a single remaining row",()=>{
  const {board}=fixtures();
  const base=board.models[0], rows=["row-red","row-green","row-blue"].map((rowId,i)=>({...base,rowId,participant:{
    ...base.participant!,id:"opaque-"+i,members:base.participant!.members.map((m,j)=>({...m,role:j===0?"执行"+i:m.role,effort:null}))}}));
  const scoped=participantLabelScope(rows),all=chartLabelsFor(scoped).map(x=>x.compact);
  assert.equal(new Set(all).size,3);assert.ok(all.every(x=>/配置 [123]$/.test(x)&&Array.from(x).length<=31));noPrivate(all.join(" "));
  assert.deepEqual(chartLabelsFor([scoped[1],scoped[0]]).map(x=>x.compact),[all[1],all[0]]);
  assert.equal(chartLabelsFor([scoped[0]])[0].compact,all[0]);assert.deepEqual(rows.map(r=>r.participant.members[0].role),["执行0","执行1","执行2"]);
});
