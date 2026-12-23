import assert from "node:assert/strict";
import { test } from "node:test";
import {
  readBenchmarkParticipant, benchmarkParticipantKey, benchmarkParticipantKind,
  type BenchmarkMember, type BenchmarkParticipant,
} from "../src/shared/benchmark-participant";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { readDataset, readLeaderboardBackup, serializeLeaderboardBackup } from "../src/shared/ranking";
import { preserveMeasurement, hasIdentityChange } from "../src/shared/score-measurement";
import { evaluationBinding } from "../src/shared/evaluation-record";
import { matchEvaluationRows } from "../src/shared/evaluation-match";
import { readMatrixFile, serializeMatrixFile, prepareMatrixWrite } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { publishRankingBoard } from "../src/shared/ranking-publication-snapshot";
import { publishMatrixDocument } from "../src/shared/matrix-publication-snapshot";

const a:BenchmarkMember={kind:"model",catalogId:"model:a",name:"同名",provider:"合成",role:"生成",
  version:"v1",endpoint:"endpoint:a",effort:"max",serviceTier:"standard",configuration:"预算=2"};
const b:BenchmarkMember={...a,catalogId:"model:b",role:"复核"};
const h:BenchmarkMember={...a,kind:"harness",catalogId:"harness:h",role:"运行",effort:null};
const entry=(id:string,mode:BenchmarkParticipant["mode"],...members:BenchmarkMember[]):BenchmarkParticipant =>
  readBenchmarkParticipant({schema:1,id,displayName:"同名",mode,members});
const ha=entry("entry-ha","sequence",h,a);
const alternate=entry(ha.id,ha.mode,h,{...a,effort:"low"});
const alias={...ha, displayName:"重命名", members:ha.members.map(m=>({...m,name:"显示名",provider:"展示别名"}))};
const board={title:"合成对照",metric:"得分",source:"合成原样",sourceUrl:"#"};
const plain={rowId:"row-a",name:"同名",provider:"合成",endpoint:"endpoint:a",score:0,cost:null,publicApi:null};
const parseRows=(models:unknown[])=>readDataset(JSON.stringify({...board,models})).models;
const key=benchmarkParticipantKey;
const q={label:"得分",format:"number",scale:"linear",better:"higher",reversed:false};
const matrix={kind:"matrix",title:"合成",description:"合成",source:"合成",referenceUrl:"#",
  measures:[q,{...q,label:"时间",unit:"ms",better:"lower"}],
  rows:[{name:"同名",provider:"合成",group:"甲",values:[0,null],participant:ha},
    {name:"同名",provider:"合成",group:"甲",values:[2,0]}]};
const measurement={score:0,cost:null,source:"合成实测",sourceUrl:"https://example.org/synthetic",
  ci:1,votes:7,evaluation:{dataset:"合成",datasetVersion:"v1",task:"任务",date:"2026-12-22",
    sampleCount:7,modelVersion:"v1",reasoningEffort:"max"}};
const cite={rowId:"r-a",columnId:"score",dataset:"合成",datasetVersion:"v1",
  sourceUrl:"https://example.org/synthetic",handEdited:false};

test("explicit frozen recipe separates member kind/role/order/settings independently of labels, work, row and score",()=>{
  const cases=[entry("a","solo",a),entry("h","solo",h),ha,alternate,entry("hb","sequence",h,b),
    entry("ab","sequence",a,b),entry("ba","sequence",b,a),entry("ab-p","parallel",a,b),entry("ab-r","router",a,b)];
  assert.equal(new Set(cases.map(key)).size,cases.length);
  assert.deepEqual(cases.slice(0,3).map(benchmarkParticipantKind),["model","harness","harness-model"]);
  assert.equal(benchmarkParticipantKind(cases[5]),"model-model");
  for(const field of ["catalogId","role","version","endpoint","effort","serviceTier","configuration"] as const) {
    assert.notEqual(key(ha),key(entry(ha.id,"sequence",h,{...a,[field]:"差异"})),field);
  }
  assert.equal(key(alias),key(ha)); assert.equal(key({...ha,id:"other-instance"}),key(ha));
  const copy=readBenchmarkParticipant(ha); copy.members[0].name="只改副本"; assert.notEqual(copy.members[0].name,ha.members[0].name);
  for (const bad of [{...ha,schema:2},{...ha,stableKey:"伪造"},{...ha,mode:"solo"},{...ha,members:[h,h]},
    {...ha,members:[h,,]},{...ha,members:[h,{...a,version:undefined}]},{...ha,members:[h,{...a,configuration:{k:1}}]}]) {
    assert.throws(()=>readBenchmarkParticipant(bad));
  }
  assert.throws(()=>parseRows([{...plain,participant:ha},{...plain,rowId:"row-b",participant:alternate}]),/两套/);
  assert.deepEqual(parseRows([{...plain,participant:ha},{...plain,rowId:"row-b",participant:alias}]).map(r=>r.rowId),["row-a","row-b"]);
});

test("ordinary editable JSON preserves the entrant and stable row IDs; zero, missing and nonparticipant stay separate",()=>{
  const ds=readDataset(JSON.stringify({...board,models:[{...plain,participant:ha},{...plain,rowId:"row-b",cost:0}]}));
  const wire=serializeLeaderboardBackup(ds,{}); assert.equal(serializeLeaderboardBackup(readLeaderboardBackup(wire).dataset,{}),wire);
  assert.deepEqual(ds.models.map(r=>[r.rowId,r.score,r.cost,r.participant?.id]),[["row-a",0,null,ha.id],["row-b",0,0,undefined]]);
  assert.throws(()=>parseRows([{...plain,participant:ha,score:null}]));
  assert.equal(Object.hasOwn(parseRows([plain])[0],"participant"),false);
  const draft={...readMatrixFile(JSON.stringify(matrix)),rowIds:["r-a","r-b"],columnIds:["score","ms"],
    presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]}};
  draft.appearance={...draft.appearance,participation:{1:[1]}};
  assert.throws(()=>readChartSpec(JSON.stringify({...matrix,kind:"column"})),/不能转为此图型/);
  assert.doesNotThrow(()=>readChartSpec(JSON.stringify({...matrix,kind:"column",rows:[matrix.rows[1]]})));
  const portable=serializeMatrixFile(draft); const reopened=readMatrixFile(portable);
  assert.deepEqual(reopened.spec.rows.map(r=>[r.participant?.id,r.values]),[[ha.id,[0,null]],[undefined,[2,0]]]);
  assert.deepEqual(reopened.rowIds,draft.rowIds); assert.deepEqual(reopened.appearance.participation,{1:[1]});
  assert.equal(serializeMatrixFile(reopened),serializeMatrixFile(readMatrixFile(serializeMatrixFile(reopened))));
  assert.throws(()=>prepareMatrixWrite({...draft,publicMeasurements:[cite]}),/没有参评配置签名/);
  assert.doesNotThrow(()=>prepareMatrixWrite({...draft,publicMeasurements:[{...cite,rowId:"r-b"}]}));
});

test("old observation/CI, M11 single-row imports and public schemas cannot silently become combination measurements",()=>{
  const original=parseRows([{...plain,participant:ha,originalMeasurement:{...measurement,participant:ha}}])[0];
  assert.equal(original.ci,1); assert.equal(original.votes,7);
  const renamed=preserveMeasurement(original,{...original,name:"别名",participant:alias},board);
  assert.equal(renamed.ci,1); assert.equal(hasIdentityChange(renamed),false);
  assert.deepEqual(evaluationBinding(original),evaluationBinding(renamed));
  for(const participant of [alternate,{...ha,id:"different-instance"},entry(ha.id,"sequence",a,h)]) {
    const changed=preserveMeasurement(original,{...original,participant},board);
    assert.equal(changed.score,0); assert.equal(changed.cost,null); assert.equal(changed.ci,undefined);
    assert.equal(changed.votes,undefined); assert.equal(hasIdentityChange(changed),true);
    assert.deepEqual(changed.originalIdentity?.participant,ha);
    const reloaded=parseRows([changed])[0]; assert.deepEqual(reloaded.originalIdentity?.participant,ha);
    assert.deepEqual(evaluationBinding(reloaded),evaluationBinding(original));
    const restored=preserveMeasurement(reloaded,{...reloaded,participant:alias},board);
    assert.equal(restored.ci,1); assert.equal(hasIdentityChange(restored),false);
  }
  const noBinding=parseRows([{...plain,participant:ha,originalMeasurement:measurement}])[0];
  assert.equal(noBinding.score,0); assert.equal(noBinding.ci,undefined); assert.equal(hasIdentityChange(noBinding),true);
  assert.throws(()=>parseRows([{...plain,participant:ha,ci:1}]),/置信度/);
  const input=[{modelId:"row-a",endpoint:"endpoint:a",effort:"max"}];
  assert.equal(matchEvaluationRows(input,[original])[0].status,"missing-participant");
  assert.equal(matchEvaluationRows(input,parseRows([{...plain,originalMeasurement:measurement}]))[0].status,"matched");
  const publish=(models:unknown[])=>publishRankingBoard(JSON.parse(JSON.stringify({dataset:{...board,models}})),true);
  assert.throws(()=>publish([original]),/不能保留参评配置/);
  const detached=preserveMeasurement(original,{...plain},board);
  assert.equal(detached.score,0); assert.equal(detached.participant,undefined);
  assert.equal(detached.originalIdentity?.participant?.id,ha.id);
  const oldSourceOnly={...detached,originalIdentity:undefined};
  const oldIdentityOnly={...detached,originalMeasurement:measurement};
  for (const unresolved of [detached,oldSourceOnly,oldIdentityOnly]) {
    assert.throws(()=>publish([unresolved]),/不能保留参评配置/);
    assert.equal(publish([plain,{...unresolved,rowId:"hidden",hidden:true}]).rows.length,1);
  }
  assert.equal(publish([plain,{...original,rowId:"hidden",hidden:true}]).rows.length,1);
  const draft={...readMatrixFile(JSON.stringify(matrix)),rowIds:["r-a","r-b"],columnIds:["score","ms"],
    presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]}};
  assert.throws(()=>publishMatrixDocument(serializeMatrixFile(draft)),/不能保留参评配置/);
});
