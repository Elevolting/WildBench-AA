import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { benchmarkParticipantKey, readBenchmarkParticipant } from "../src/shared/benchmark-participant";
import { fixedMatrixSource } from "../src/shared/participant-fixed-source";
import { projectFixedCopy } from "../src/shared/participant-fixed-copy";
import { gainWorkSource } from "../src/shared/participant-gain-work-source";
import { gainOptions } from "../src/shared/participant-gain-source";
import { projectGainWork } from "../src/shared/participant-gain-work";
import { readGainClaim, type GainOption } from "../src/shared/participant-gain";
import { derivedMatrixGalleryNotice, projectMatrixToGallery } from "../src/shared/charts/matrix-chart-projection";
import { proposeNativeTableGalleryTarget } from "../src/app/builder/studio/_matrix/propose-native-table-gallery-target";
import { captureNativeTableSource, prepareNativeTableGalleryCreate } from "../src/app/builder/studio/_matrix/create-native-table-gallery-target";
import { exportCenterPortable } from "../src/app/builder/studio/center-document-actions";
import { projectWorkPortableEntry } from "../src/app/builder/studio/work-portable-export";
import { readPortable, type Item } from "../src/shared/work-items";
import { fixture } from "./m19-combination-gain-fixture";

const H=(s:string)=>createHash("sha256").update(s).digest("hex");
const pin={library:"synthetic-library",kind:"matrix" as const,id:"synthetic-source",version:2};
async function samples() {
  const entrants=[fixture.entrants.A,fixture.entrants.HA,fixture.entrants.HB].map(p=>readBenchmarkParticipant(p));
  const m=readMatrixFile(JSON.stringify({kind:"matrix",title:"合成同名",description:"合成",source:"合成",referenceUrl:"#",
    measures:[{label:"正确率",unit:"%",format:"percent",scale:"linear",better:"higher",reversed:false}],
    rows:entrants.map((p,i)=>({name:"同名",provider:"合成",group:"实验",participant:p,values:[[12,0,7][i]]}))}));
  const ordinary:MatrixDraft={...m,rowIds:["solo","ha","hb"],columnIds:["p"],presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]}};
  const source=fixedMatrixSource(ordinary,pin);
  const hashes=new Map(entrants.map(p=>{const key=benchmarkParticipantKey(p);return [key,H(key)] as const;}));
  const fixed=projectFixedCopy(source,{anchorRowId:"ha",slot:0,columnId:"p",picks:[]},"固定侧",H("fixed"),hashes);
  const gainSource=gainWorkSource(pin,{id:pin.id,kind:"matrix",document:serializeMatrixFile(ordinary)});
  const [left,right]=await gainOptions(gainSource,async s=>H(s));
  const claim=(o:GainOption)=>readGainClaim({level:"author",record:{...o.record,value:o.value},assay:{benchmark:"合成基准",version:"v1",split:"合成划分",taskSet:"同任务",samples:"pool-40",sampleCount:40,metric:"正确率",unit:"%",better:"higher",aggregation:"平均",protocol:"合成规约",quantity:"score"},measurementRef:"合成测次"+o.record.run,scope:"result"});
  const gain=projectGainWork(gainSource,{title:"增益",baseline:claim(left),combination:claim(right)},H("gain"),hashes);
  // A real independently authored second column makes the old rank-lines target
  // otherwise eligible. A one-column refusal would NOT exercise the bug.
  const edit=(d:MatrixDraft)=>readMatrixFile(serializeMatrixFile({...d,columnIds:[...d.columnIds!,"author-metric"],weights:[80,20],
    spec:{...d.spec,measures:[...d.spec.measures,{label:"手动副稿值",unit:"分",format:"number",better:"higher",scale:"linear",reversed:false}],
      rows:d.spec.rows.map((r,i)=>({...r,values:[...r.values,i===0?0:1.25]}))}}));
  return {ordinary:edit(ordinary), fixed:edit(fixed), gain:edit(gain)};
}
const request=(d:MatrixDraft)=>({kind:"matrix" as const,rows:d.rowIds!.slice(0,2),columns:d.columnIds!});

function port(initial:MatrixDraft) {
  let current=initial, puts=0, hashes=0;
  return {shift(d:MatrixDraft){current=d;},puts:()=>puts,hashes:()=>hashes,
    io:{library:()=>pin.library,
      list:async()=>[{id:pin.id,kind:"matrix" as const,version:pin.version,title:"合成",updatedAt:"",count:2,trashed:false,lastOpened:null}],
      read:async()=>({id:pin.id,version:pin.version,body:{id:pin.id,kind:"matrix" as const,document:serializeMatrixFile(current)}}),
      digest:async(s:string|null)=>{hashes++;return s===null?null:H(s);},chartReceipt:async()=>false,submit:async()=>{puts++;throw Error("unexpected write");}}};
}

test("genuine v5/v6 with two score columns fail at both Gallery plans, current capture and direct stale preparation",async()=>{
  const {fixed,gain}=await samples();
  for(const d of [fixed,gain]){
    const raw=serializeMatrixFile(d),p=port(d),r=request(d),notice=derivedMatrixGalleryNotice(d);
    assert.match(notice!,/Studio.*完整可编辑 JSON.*PNG/);
    assert.throws(()=>projectMatrixToGallery(d,{...r,kind:"multiples"}),/图库格式不保留/);
    assert.throws(()=>proposeNativeTableGalleryTarget(d,r),/图库格式不保留/);
    await assert.rejects(captureNativeTableSource(pin,()=>true,p.io),/图库格式不保留/);
    await assert.rejects(prepareNativeTableGalleryCreate({source:{...pin,raw},request:r,expectedDocument:"",omittedCellSources:0,acceptedNewChart:true,acceptedCellSourceOmission:false},()=>true,p.io),/图库格式不保留/);
    assert.equal(p.hashes(),0);assert.equal(p.puts(),0);assert.equal(serializeMatrixFile(d),raw);
  }
});

test("ordinary same-named typed original still prepares; changing the pinned source before dispatch causes zero submits",async()=>{
  const {ordinary,fixed}=await samples(),p=port(ordinary),r=request(ordinary);
  assert.equal(derivedMatrixGalleryNotice(ordinary),undefined);
  const src=await captureNativeTableSource(pin,()=>true,p.io),plan=proposeNativeTableGalleryTarget(ordinary,r);
  assert.deepEqual(plan.spec.rows.map(x=>x.values),[[12,0],[0,1.25]]);
  assert.deepEqual(plan.spec.rows.map(x=>x.participant?.id),[fixture.entrants.A.id,fixture.entrants.HA.id]);
  const attempt=await prepareNativeTableGalleryCreate({source:src,request:r,expectedDocument:plan.document,omittedCellSources:0,
    acceptedNewChart:true,acceptedCellSourceOmission:false},()=>true,p.io);
  p.shift(fixed);await assert.rejects(attempt.commit(),/已变化/);assert.equal(p.puts(),0);
});

test("portable work downloads match the ordinary import boundary; a full local derived document is not a portable copy",async()=>{
  const {ordinary,fixed,gain}=await samples();
  const item=(d:MatrixDraft,id:string):Item=>({id,version:1,body:{id,kind:"matrix",document:serializeMatrixFile(d)}});
  for(const [draft,id] of [[fixed,"synthetic-fixed"],[gain,gain.gainOrigin!.copyId]] as const){
    const entry=item(draft,id),raw=entry.body.document,explanation=/不能生成可「导入为副本」的便携 JSON.*完整可编辑 JSON/;
    assert.throws(()=>projectWorkPortableEntry(entry),explanation);
    await assert.rejects(exportCenterPortable(entry),explanation);
    assert.throws(()=>readPortable(JSON.stringify(entry)),/原库/);
    const escaped=raw.replace('"version"', '"\\u0076ersion"').replace('"fixedSideOrigin"', '"\\u0066ixedSideOrigin"').replace('"gainOrigin"', '"\\u0067ainOrigin"');
    assert.deepEqual(JSON.parse(escaped),JSON.parse(raw));
    assert.throws(()=>readPortable(JSON.stringify({...entry,body:{...entry.body,document:escaped}})),/原库/);
    assert.equal(serializeMatrixFile(readMatrixFile(raw)),raw);
    assert.equal(entry.body.document,raw);
  }
  const source=item(ordinary,"ordinary"),output=projectWorkPortableEntry(source);
  assert.equal(output.entry,source);assert.equal(output.visualOnly,false);
  assert.deepEqual(readPortable(JSON.stringify(output.entry)),source);
});
