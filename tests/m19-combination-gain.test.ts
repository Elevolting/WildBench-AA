import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {fixture} from "./m19-combination-gain-fixture";
import {benchmarkParticipantKey,readBenchmarkParticipant} from "../src/shared/benchmark-participant";
import {gainBetween,readGainClaim,type GainClaim,type GainOption} from "../src/shared/participant-gain";
import {gainOptions,rankGainInput,matrixGainInput} from "../src/shared/participant-gain-source";
import {readGainSheet,writeGainSheet} from "../src/shared/participant-gain-file";
import {fixedRankingSource,fixedMatrixSource} from "../src/shared/participant-fixed-source";
import type {FixedSource,FixedMetric,FixedReading} from "../src/shared/participant-fixed-side";
import {readDataset} from "../src/shared/ranking";
import {readMatrixFile} from "../src/shared/matrix-document";
import {GainFigure} from "../src/app/builder/studio/participant-gain-figure";
const hash=async(text:string)=>createHash("sha256").update(text).digest("hex");
const pin={library:"local-synthetic",id:"test-work",kind:"matrix" as const,version:4};
type Run=typeof fixture.runs[number];
async function measured(){
  const runs=fixture.runs,roster=runs.map(r=>({rowId:r.run,name:"同名",participant:readBenchmarkParticipant(fixture.entrants[r.entry])}));
  const readings:FixedReading[]=runs.map(r=>({sourceRowId:r.run,runId:r.run,columnId:r.assay,participantId:r.participantId,recipe:r.recipe,state:r.state==="measured"?"registered":r.state,value:r.value,origin:"合成记录"}));
  const metrics:FixedMetric[]=Object.entries(fixture.assays).map(([id,x])=>({id,label:x.metric,unit:x.unit,better:x.better}));
  const source:FixedSource={title:"合成原记录",pin,roster,readings,metrics};
  const options=await gainOptions({source,originals:new Map()},hash),by=new Map(options.map(o=>[o.record.run,o]));
  const run=(id:string)=>runs.find(r=>r.run===id)!;
  const claim=(o:GainOption,r:Run):GainClaim=>readGainClaim({level:"author",record:{...o.record,value:r.value??0},
    assay:{...fixture.assays[r.assay],quantity:"coverage" in r?"cost":"window" in r?"time":"score"},
    measurementRef:r.source.id,scope:"coverage" in r?(r.coverage==="all-actual-calls"?"all-actual-calls":"partial"):"window" in r?(r.window==="end-to-end"?"end-to-end":"partial"):"result"});
  return {options,by,run,claim};
}
test("11 synthetic configurations, 26 named original runs, all 8 comparable observed differences and 15 withheld cases",async()=>{
  const {options,by,run,claim}=await measured();assert.equal(Object.keys(fixture.entrants).length,11);assert.equal(options.length,26);
  for(const x of fixture.gold.gains){const a=by.get(x.base)!,b=by.get(x.combo)!,result=gainBetween(a,b,claim(a,run(x.base)),claim(b,run(x.combo)));
    assert.equal(result.kind,"delta",x.base+"/"+x.combo);if(result.kind!=="delta")continue;
    assert.equal(result.delta,x.delta);assert.equal(result.unit,x.unit);assert.equal(result.judgement,x.judgement);assert.equal(result.level,"author");
    if("relative" in x)assert.equal(result.relativePercent,null);}
  for(const x of fixture.gold.blocked){const a=by.get(x.base)!,b="combo" in x?by.get(x.combo):undefined;
    assert.equal(gainBetween(a,b,claim(a,run(x.base)),b?claim(b,run(b.record.run)):undefined).kind,"blocked",x.reason);}
  const a=by.get("a0")!,ha=by.get("ha17")!,left=claim(a,run("a0")),right=claim(ha,run("ha17"));
  assert.deepEqual(gainBetween(a,ha),{kind:"blocked",reason:"undeclared"});
  assert.equal(gainBetween(by.get("b22"),ha,claim(by.get("b22")!,run("b22")),right).kind,"blocked"); // unrelated solo
  for(const [field,value] of Object.entries({row:"other",column:"other",run:"other",entrant:"clone",recipe:"f".repeat(64),value:1})){
    assert.equal(gainBetween(a,ha,{...left,record:{...left.record,[field]:value}},right).kind,"blocked",field);}
  const sheet=writeGainSheet({title:"同口径实测比较",baseline:left,combination:right},options),restored=readGainSheet(sheet,options);
  assert.equal(restored.result.kind,"delta");assert.doesNotMatch(sheet,/local-A|实验-甲|同名组件/);
  assert.throws(()=>readGainSheet(sheet,options.map(o=>({...o,record:{...o.record,source:{...pin,version:5}}}))));
  assert.throws(()=>readGainSheet(sheet.replace('"level": "author"','"level": "verified"'),options));
  const out=restored.result;if(out.kind==="delta"){const html=renderToStaticMarkup(createElement(GainFigure,{title:restored.title,left:a,right:ha,result:out}));
    assert.match(html,/百分点/);assert.match(html,/基线为 0，不作除法/);assert.match(html,/未经独立测量核验/);assert.doesNotMatch(html,/private-|local-A|evidence-|local-synthetic|实验-甲/);}
});
test("saved ranking v7 and matrix citation cannot promote changed values or partial evaluation metadata to verified runs",async()=>{
  const p=readBenchmarkParticipant(fixture.entrants.A),combo=readBenchmarkParticipant(fixture.entrants.HA);
  const row={rowId:"one",name:"同名",provider:"合成",score:8,cost:null,publicApi:null,participant:p,originalMeasurement:{score:7,cost:null,source:"原记录",sourceUrl:"#",participant:p}};
  const rank=readDataset(JSON.stringify({title:"合成",metric:"得分",source:"记录",sourceUrl:"#",models:[row,{...row,rowId:"two",participant:combo,score:17,originalMeasurement:undefined}]}));
  const inp=rankGainInput(fixedRankingSource(rank,{...pin,kind:"ranking",version:7}),rank),[a,b]=await gainOptions(inp,hash);
  assert.equal(a.value,8);assert.equal(a.original,7);assert.equal(a.record.recipe,await hash(benchmarkParticipantKey(p)));
  assert.deepEqual(gainBetween(a,b),{kind:"blocked",reason:"edited"});assert.deepEqual(gainBetween({...a,value:7},b),{kind:"blocked",reason:"undeclared"});
  const m=readMatrixFile(JSON.stringify({kind:"matrix",title:"原矩阵",description:"手改证据",source:"合成",referenceUrl:"#",
    measures:[{label:"实测",unit:"分",format:"number",better:"higher",scale:"linear",reversed:false}],rows:[p,combo].map((e,i)=>({name:"同名",provider:"合成",group:"组",participant:e,values:[i?17:0]}))}));
  const draft={...m,rowIds:["r0","r1"],columnIds:["score"],publicMeasurements:[{rowId:"r0",columnId:"score",dataset:"合成",datasetVersion:"v1",sourceUrl:"https://example.invalid/synthetic",handEdited:false}]};
  const rows=await gainOptions(matrixGainInput(fixedMatrixSource(draft,pin),draft),hash);assert.deepEqual(gainBetween(rows[0],rows[1]),{kind:"blocked",reason:"undeclared"});assert.equal(rows[0].original,undefined);
  const marked={...draft,publicMeasurements:[{...draft.publicMeasurements[0],handEdited:true}]},r=await gainOptions(matrixGainInput(fixedMatrixSource(marked,pin),marked),hash);
  assert.deepEqual(gainBetween(r[0],r[1]),{kind:"blocked",reason:"edited"});
});

test("per-endpoint recorded dataset/version/task/count/sampleRef and matrix citation override no declared dimensions; missing fields never prove an assay",async()=>{
  const p=readBenchmarkParticipant(fixture.entrants.A),q=readBenchmarkParticipant(fixture.entrants.HA);
  const original=(score:number,e:typeof p,count:number,pool:string)=>({score,cost:null,source:"原记录",sourceUrl:"#",participant:e,
    evaluation:{dataset:"合成基准",datasetVersion:"1",task:"识别",date:"2026-01-01",sampleCount:count,sampleRef:pool,modelVersion:"1"}});
  const rank=readDataset(JSON.stringify({title:"合成",metric:"得分",source:"原记录",sourceUrl:"#",models:[p,q].map((x,i)=>({rowId:"r"+i,score:i?9:7,name:"同名",provider:"合成",cost:null,publicApi:null,participant:x,originalMeasurement:original(i?9:7,x,i?400:40,i?"pool-B":"pool-A")}))}));
  const rows=await gainOptions(rankGainInput(fixedRankingSource(rank,{...pin,kind:"ranking"}),rank),hash),[l,r]=rows;
  const statement=(o:GainOption):GainClaim=>readGainClaim({level:"author",record:{...o.record,value:o.value},measurementRef:"合成原行 "+o.record.row,scope:"result",
    assay:{benchmark:"合成基准",version:"1",split:"完整",taskSet:"识别",samples:"pool-A",sampleCount:40,metric:"得分",unit:"分",better:"higher",aggregation:"相同逐题平均",protocol:"合成协议",quantity:"score"}});
  const a=statement(l),b=statement(r);assert.equal(gainBetween(l,r,a,b).kind,"blocked");
  const saved=writeGainSheet({title:"待核",baseline:a,combination:b},rows);assert.equal(readGainSheet(saved,rows).result.kind,"blocked");
  for(const [k,extra] of Object.entries({benchmark:"别的",version:"2",taskSet:"其他",sampleCount:400,samples:"pool-B"})){
    const rhs={...r,existingAssay:l.existingAssay};const out=gainBetween(l,rhs,{...a,assay:{...a.assay,[k]:extra}},b);
    assert.deepEqual(out,{kind:"blocked",reason:"original:"+k});}
  const both=gainBetween(l,{...r,existingAssay:l.existingAssay},a,b);assert.equal(both.kind,"delta");if(both.kind==="delta")assert.equal(both.level,"author");
});

test("known source label or explicit author display suffix can veto an incompatible unit, never independently establish one",async()=>{
  const {by,run,claim}=await measured(),a=by.get("a-time")!,b=by.get("ha-time")!;
  for(const label of ["耗时（ms）","耗时"]){const l={...a,metric:label,unit:"",displaySuffix:" ms"},r={...b,metric:label,unit:"",displaySuffix:" ms"},
    x=claim(l,run("a-time")),y=claim(r,run("ha-time"));
    const left={...x,assay:{...x.assay,metric:label,unit:"s"}},right={...y,assay:{...y.assay,metric:label,unit:"s"}};
    assert.deepEqual(gainBetween(l,r,left,right),{kind:"blocked",reason:"unit"});
    const declared=gainBetween(l,r,{...left,assay:{...left.assay,unit:"ms"}},{...right,assay:{...right.assay,unit:"ms"}});
    assert.equal(declared.kind,"delta");if(declared.kind==="delta")assert.equal(declared.level,"author");
  }
});
