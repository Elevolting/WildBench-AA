import {test} from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {SWE_BENCH_RUN_CARDS,readSubmissionReference,searchSubmissionReferences} from "../src/shared/catalog/agent-benchmark-results";
import {ParticipantSubmissionReference,SubmissionFacts} from "../src/app/builder/studio/participant-submission-reference";
import {compareSubmissionScope,type SubmissionReference,type SubmissionAssay,type SubmissionDeclaration,type SubmissionIntent} from "../src/shared/participant-submission-scope";
import {readBenchmarkParticipant,type BenchmarkMember} from "../src/shared/benchmark-participant";

const rootId="swe-run:verified:20260217_mini-v2.0.0_claude-4-5-opus-high";
const syntheticMember=(kind:BenchmarkMember["kind"],name:string,role:string):BenchmarkMember=>({kind,name,role,provider:"合成"+name,
  catalogId:"synthetic-"+name,version:"v2",endpoint:"synthetic-"+name+"-endpoint",effort:"high",serviceTier:"standard",configuration:"synthetic-"+name+"-cfg"});
const H=syntheticMember("harness","H","执行"), A=syntheticMember("model","A","生成");
const recipe=readBenchmarkParticipant({schema:1,id:"synthetic-entrant",displayName:"同名",mode:"sequence",members:[H,A]});
const assay:SubmissionAssay={dataset:"SWE-bench",datasetVersion:"fixture-1",split:"synthetic-split",task:"合成解题",
  sampleCount:5,sampleRef:"fixture-five",metric:"resolved",unit:"%",better:"higher",aggregation:"全样本已解决率",runConfiguration:"attempts:1"};
const run:SubmissionReference={id:"synthetic-submission",split:assay.split,splitLabel:"合成分区",splitSize:10,title:"合成提交",date:"2026-12-01",resolved:0,
  agent:H.name,agentOrg:H.provider,model:A.name,modelOrg:A.provider,effort:A.effort,configuration:assay.runConfiguration,
  checked:false,sourceUrl:"https://example.org/synthetic-only"};
const facts:SubmissionDeclaration={runId:run.id,sourceUrl:run.sourceUrl,date:run.date,resolved:run.resolved,entrant:recipe,assay};
const intent:SubmissionIntent={runId:run.id,entrant:recipe,assay};

test("the existing individual submissions are selectable by exact ID; project and model results are not entrant measurements",()=>{
  const all=searchSubmissionReferences("");assert.equal(all.total,SWE_BENCH_RUN_CARDS.length);assert.ok(all.total>100&&all.choices.length===30);
  assert.equal(new Set(SWE_BENCH_RUN_CARDS.map(c=>c.id)).size,SWE_BENCH_RUN_CARDS.length);
  const byTitle=new Map<string,string[]>();
  for (const c of SWE_BENCH_RUN_CARDS) {
    const record=readSubmissionReference(c.id)!;assert.equal(record.id,c.id);
    assert.equal(searchSubmissionReferences(c.id).total,1);assert.equal(searchSubmissionReferences(c.id).choices[0].id,c.id);
    assert.equal(compareSubmissionScope(record,{...intent,runId:c.id}),"reference-only");
    const ids=byTitle.get(record.title)??[];ids.push(c.id);byTitle.set(record.title,ids);
  }
  const duplicates=[...byTitle.values()].find(ids=>ids.length>=2)!;assert.notEqual(duplicates[0],duplicates[1]);
  assert.notDeepEqual(readSubmissionReference(duplicates[0]),readSubmissionReference(duplicates[1]));
  assert.equal(readSubmissionReference(readSubmissionReference(duplicates[0])!.title),undefined);
  for(const id of ["","swe-agent:swe-agent","model:unrelated","swe-run:unknown"])assert.equal(readSubmissionReference(id),undefined);
  assert.equal(readSubmissionReference(run.id),undefined); // the synthetic complete record never entered the user's catalog
  const ref=readSubmissionReference(rootId)!;assert.deepEqual([ref.split,ref.resolved,ref.effort,ref.configuration,ref.checked],["bash-only",76.8,"high","System: Attempts - 1",false]);
  const view=renderToStaticMarkup(createElement(SubmissionFacts,{record:ref}));for(const s of [rootId,"76.8%","2026-02-17","mini-SWE-agent","Claude 4.5 Opus","high","System: Attempts - 1","分区标称 500 题","不能据此绑定成绩",ref.sourceUrl])assert.ok(view.includes(s),s);
  assert.doesNotMatch(view,/<form|<button|type="submit"|value="76.8"/);assert.match(renderToStaticMarkup(createElement(ParticipantSubmissionReference,{prefix:"scope"})),/不填写成绩/);
});

test("only two independently complete synthetic declarations align; exact joined run score 0 is not missing or automatically adopted",()=>{
  const original=JSON.stringify({run,facts,intent});
  assert.equal(compareSubmissionScope(run,intent,facts),"matches-declaration");assert.match(renderToStaticMarkup(createElement(SubmissionFacts,{record:run})),/>0%<\/strong>/);
  assert.equal(compareSubmissionScope(run,{...intent,entrant:{...recipe,id:"independent-object",displayName:"另一个本地别名"}},facts),"matches-declaration");
  for(const change of [{runId:"another"},{sourceUrl:"https://example.org/other"},{date:"2026-12-02"},{resolved:1}])
    assert.equal(compareSubmissionScope(run,intent,{...facts,...change}),"different-submission");
  for(const change of [{datasetVersion:"v-other"},{split:"another"},{task:"另一任务"},{sampleCount:10},{sampleRef:"other-five"},{aggregation:"均值"},{runConfiguration:"attempts:2"}])
    assert.equal(compareSubmissionScope(run,{...intent,assay:{...assay,...change}},facts),"different-assay");
  for(const p of [{...recipe,members:[A,H]},{...recipe,mode:"parallel" as const},{...recipe,members:[H,{...A,role:"复核"}]},
    ...(["catalogId","version","endpoint","effort","serviceTier","configuration"] as const).map(key=>({...recipe,members:[H,{...A,[key]:"other"}]}))])
    assert.equal(compareSubmissionScope(run,{...intent,entrant:p},facts),"different-recipe");
  for(const missing of [{...assay,datasetVersion:""},{...assay,sampleCount:0},{...assay,sampleRef:"未披露"}])
    assert.equal(compareSubmissionScope(run,intent,{...facts,assay:missing}),"incomplete");
  for(const missing of [{agentOrg:null},{modelOrg:null},{effort:null},{model:"Multiple"},{model:"Undisclosed"}])
    assert.equal(compareSubmissionScope({...run,...missing},intent,facts),"incomplete");
  assert.equal(compareSubmissionScope(run,intent,{...facts,entrant:{...recipe,members:[H,{...A,endpoint:null}]}}),"incomplete");
  assert.equal(compareSubmissionScope(run,{...intent,runId:"other"},facts),"different-submission");
  for(const invalid of [{date:"2025-02-29"},{sourceUrl:""},{sourceUrl:"http://example.org/a"},{splitSize:0}])
    assert.equal(compareSubmissionScope({...run,...invalid},intent,{...facts,...invalid}),"incomplete");
  assert.equal(JSON.stringify({run,facts,intent}),original);
});
