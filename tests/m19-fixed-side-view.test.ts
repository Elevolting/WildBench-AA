import test from "node:test";
import assert from "node:assert/strict";
import {benchmarkParticipantKey,type BenchmarkMember,type BenchmarkParticipant} from "../src/shared/benchmark-participant";
import {fixedSideRows,writeFixedChoice,readFixedChoice,type FixedSource,type FixedSelection} from "../src/shared/participant-fixed-side";
import {fixedRankingSource,fixedMatrixSource} from "../src/shared/participant-fixed-source";
import {readMatrixFile} from "../src/shared/matrix-document";
import {readDataset} from "../src/shared/ranking";
const member=(kind:"harness"|"model",catalogId:string,role:string,effort:string|null=null):BenchmarkMember=>
  ({kind,catalogId,role,name:"同名组件",provider:"合成",version:"v1",endpoint:"private-"+catalogId,effort,serviceTier:null,configuration:"private-setting"});
const h=member("harness","H","route"),a=member("model","A","generate","max"),b=member("model","B","generate","max");
function entry(id:string,m:BenchmarkMember[],mode:BenchmarkParticipant["mode"]="router"):BenchmarkParticipant {return {schema:1,id,mode,members:m,displayName:"同名组合"};}
const ha=entry("ha",[h,a]),hb=entry("hb",[h,b]),lo=entry("lo",[h,{...a,effort:"low"}]),ja=entry("ja",[{...h,catalogId:"J"},a]);
const copy=entry("clone",[h,{...a,name:"改名"}]),ab=entry("ab",[a,{...b,role:"review"}],"sequence"),ba=entry("ba",[b,{...a,role:"review"}],"sequence");
function fixture():FixedSource{
  const roster=[ha,hb,lo,ja,copy,ab,ba].map(p=>({rowId:"row-"+p.id,name:"同名",participant:p}));
  return {pin:{library:"synthetic",id:"work-s",kind:"matrix",version:7},title:"合成",metrics:[{id:"p",label:"指标",unit:"%",better:"higher"}],roster,
    readings:[[ha,"ha17",17,"registered"],[ha,"ha15",15,"registered"],[hb,"hb0",0,"registered"],[lo,"lo-null",null,"missing"],[ja,"ja-ne",18,"not-entered"]].map(x=>{
      const [p,run,value,state]=x as [BenchmarkParticipant,string,number|null,"registered"|"missing"|"not-entered"];
      return {sourceRowId:"row-"+p.id,runId:run,columnId:"p",participantId:p.id,recipe:benchmarkParticipantKey(p),state,value,origin:"合成原行"};
    })};
}
const choice:FixedSelection={anchorRowId:"row-ha",slot:0,columnId:"p",picks:[]};
test("same full role, kind, mode and fixed ordered position only; repeats require explicit records, never borrow a clone's run",()=>{
  const src=fixture(),before=JSON.stringify(src);
  const rows=fixedSideRows(src,choice);
  assert.deepEqual(rows.map(r=>[r.entrant.participant.id,r.state,r.value]),[["ha","choose-run",null],["hb","registered",0],["lo","missing",null],["clone","no-source",null]]);
  assert.deepEqual(fixedSideRows(src,{...choice,slot:1}).map(r=>[r.entrant.participant.id,r.state]),[["ha","choose-run"],["ja","not-entered"],["clone","no-source"]]);
  for(const id of ["ab","ba"])assert.deepEqual(fixedSideRows(src,{...choice,anchorRowId:"row-"+id}).map(r=>r.entrant.participant.id),[id]);
  const pick={...choice,picks:[{participantId:"ha",sourceRowId:"row-ha",runId:"ha15"}]};
  const wire=writeFixedChoice(src,pick);assert.doesNotMatch(wire,/private-|17|同名/);assert.deepEqual(readFixedChoice(src,wire),pick);
  assert.equal(fixedSideRows(src,readFixedChoice(src,wire))[0].value,15);
  assert.throws(()=>readFixedChoice({...src,pin:{...src.pin,version:8}},wire));assert.throws(()=>readFixedChoice({...src,pin:{...src.pin,library:"synthetic-b"}},wire));
  assert.throws(()=>fixedSideRows(src,{...choice,picks:[{participantId:"clone",sourceRowId:"row-ha",runId:"ha15"}]}));assert.equal(JSON.stringify(src),before);
  const stale={...src,readings:[{...src.readings[0],recipe:"different"}]};assert.equal(fixedSideRows(stale,choice)[0].state,"unbound");
});
test("ordinary saved ranking and matrix adapters preserve original zero, missing, nonparticipant roster and hidden source, with no implicit pure-model measurement",()=>{
  const r={name:"同名",provider:"合成",rowId:"row",score:0,cost:null,publicApi:null,participant:ha};
  const rank=readDataset(JSON.stringify({title:"合成",metric:"得分",source:"合成",sourceUrl:"#",models:[r,{...r,rowId:"hidden",hidden:true},{...r,rowId:"legacy",participant:undefined}]}));
  const a=fixedRankingSource(rank,{...fixture().pin,kind:"ranking"});assert.equal(a.roster.length,1);assert.equal(a.readings[0].value,0);
  assert.equal(fixedRankingSource({...rank,models:[{...r,originalMeasurement:{score:0,cost:null,source:"旧单项",sourceUrl:"#"}}]},a.pin).readings[0].state,"unbound");
  const m=readMatrixFile(JSON.stringify({kind:"matrix",title:"源",description:"测试",source:"合成",referenceUrl:"#",
    measures:[{label:"原指标",format:"number",unit:"ms",better:"lower",scale:"linear",reversed:false}],
    rows:[{name:"同名",provider:"合成",group:"组",values:[0],participant:ha},{name:"同名",provider:"合成",group:"组",values:[null],participant:hb},{name:"同名",provider:"合成",group:"组",values:[17],participant:lo}]}));
  const draft={...m,rowIds:["r1","r2","r3"],columnIds:["p"],appearance:{...m.appearance,participation:{0:[0,1]}}};
  const x=fixedMatrixSource(draft,fixture().pin),before=JSON.stringify(draft);
  const rows=fixedSideRows(x,{anchorRowId:"r1",slot:0,columnId:"p",picks:[]});assert.deepEqual(rows.map(q=>[q.state,q.value]),[["registered",0],["missing",null],["not-entered",null]]);
  assert.equal(rows[2].selected?.value,17);assert.equal(x.metrics[0].unit,"ms");assert.equal(JSON.stringify(draft),before);
});
test("source roster labels survive hiding the first private-only twin; ranking display suffix is not an assay unit",()=>{
  const roster=[1,2,3].map(i=>({...ha,id:"twin-"+i,members:[{...h,endpoint:"private-"+i},a]}));
  const models=roster.map((p,i)=>({rowId:"r-"+i,name:"同名",provider:"合成",publicApi:null,cost:null,score:0,participant:p,hidden:i===0}));
  const rank=readDataset(JSON.stringify({title:"合成",metric:"耗时",source:"合成",sourceUrl:"#",models,studioPreview:{view:"index",scoreSuffix:" ms"}}));
  const fix={...fixture().pin,kind:"ranking" as const},source=fixedRankingSource(rank,fix);
  assert.equal(source.metrics[0].unit,"");assert.equal(source.metrics[0].displaySuffix," ms");
  const picked=fixedSideRows(source,{anchorRowId:"r-1",slot:1,columnId:"score",picks:[]});
  assert.deepEqual(picked.map(r=>r.entrant.rowId),["r-1","r-2"]);assert.match(picked[0].caption,/同名方案 2/);assert.match(picked[1].caption,/同名方案 3/);
  assert.equal(picked[0].value,0);assert.doesNotMatch(picked[0].caption,/private-/);
  const matrix=readMatrixFile(JSON.stringify({kind:"matrix",title:"对照",description:"测试",source:"合成",referenceUrl:"#",
    measures:[{label:"原指标",format:"percent",unit:"%",better:"higher",scale:"linear",reversed:false}],rows:models.map(r=>({...r,group:"组",values:[r.score]}))}));
  const m=fixedMatrixSource({...matrix,rowIds:models.map(r=>r.rowId),columnIds:["col"]},fixture().pin);
  assert.match(fixedSideRows(m,{anchorRowId:"r-1",slot:1,columnId:"col",picks:[]})[0].caption,/同名方案 2/);
});
