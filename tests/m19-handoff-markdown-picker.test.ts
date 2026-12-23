import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fixture } from "./m19-combination-gain-fixture";
import { readBenchmarkParticipant, benchmarkParticipantKey } from "../src/shared/benchmark-participant";
import { readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { normalizeDocument } from "../src/shared/work-items";
import { fixedMatrixSource } from "../src/shared/participant-fixed-source";
import { fixedCopyIntent, fixedCopyTokens, projectFixedCopy } from "../src/shared/participant-fixed-copy";
import { writePrivateDerivedHandoff } from "../src/shared/private-derived-handoff";
import { preparePrivateHandoffCreate } from "../src/backend/work-library/private-derived-handoff";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { handoffMarkdownTarget } from "../src/app/builder/studio/_matrix/handoff-markdown-target";
import { publishedMatrixMarkdown } from "../src/app/builder/studio/_matrix/matrix-publication";
import type { MatrixSession } from "../src/app/builder/studio/_matrix/studio-matrix-session";

const hash = (s:string) => createHash("sha256").update(s).digest("hex");
const wire = (d:MatrixDraft) => normalizeDocument("matrix", serializeMatrixFile(d));
const cold = (d:MatrixDraft) => readMatrixFile(wire(d));
async function sample() {
  const pin = {library:"author-picker",id:"scope-source",kind:"matrix" as const,version:4};
  const a = readBenchmarkParticipant(fixture.entrants.HA);
  const rows = [0,2.125,91].map((n,i)=>({name:"同名",provider:"合成",values:[n],participant:readBenchmarkParticipant({
    ...a,id:"entry-"+i,members:a.members.map((m,j)=>j?{...m,catalogId:"private-id-"+i,endpoint:"private-port-"+i}:m)})}));
  const m = readMatrixFile(JSON.stringify({kind:"matrix",title:"作者原稿",source:"合成",description:"合成",referenceUrl:"#",rows,
    measures:[{label:"时间",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:false}]}));
  const author = wire({...m,rowIds:["zero","two","redacted"],columnIds:["time"],presentation:defaultMatrixPresentation("table"),
    artwork:{logos:[],entries:[]},appearance:{...m.appearance,participation:{0:[0,1]}}});
  const src=fixedMatrixSource(readMatrixFile(author),pin), intent={anchorRowId:"two",slot:0 as const,columnId:"time",picks:[]},title="接收方标题";
  const recipes=new Map(src.roster.map(r=>{const k=benchmarkParticipantKey(r.participant);return [k,hash(k)] as const;}));
  const seed=hash(fixedCopyIntent(src,intent,title).input), created={id:fixedCopyTokens(seed).id,version:1,document:wire(projectFixedCopy(src,intent,title,seed,recipes))};
  const archive=await writePrivateDerivedHandoff({...pin,bodyJson:JSON.stringify({id:pin.id,kind:"matrix",document:author})},created,created,hash);
  const out=preparePrivateHandoffCreate({archive,archiveSha256:hash(archive),nonce:"2".repeat(32),confirmPrivate:true},"recipient-picker");
  const d=readMatrixFile(out.body.document);
  return cold({...d,spec:{...d.spec,rows:d.spec.rows.map((r,i)=>i===2?{...r,hidden:true}:r)}});
}
// Only storage is controlled. Mimic the real commitDraft ordering: optimistic next draft first,
// then queued dispatch guard, then one exact successor and cold decoded receipt (or no receipt).
function bench(base:MatrixDraft) {
  const h=base.privateHandoff!, j={library:h.library,id:h.workId,version:1}, slot={current:7};
  bindLibrary(h.library);
  let current=base,writes=0,jobs=0,stage=()=>{},ack=true;
  const session={joined:j,draftId:j.id,slotGeneration:slot,saveStatus:{state:"saved"},saved:{draft:base,issue:null},
    currentDraft:()=>current,async commitDraft(next:MatrixDraft,check:()=>void) {
      jobs++; current=next; stage();
      try {check();} catch(e) {current=base;throw e;}
      writes++;current=cold(next);j.version++;return ack;
    }} as unknown as MatrixSession;
  return {j,slot,session,metrics:()=>[jobs,writes],live:()=>current,replace:(d:MatrixDraft)=>{current=d;},
    onStage:(op:()=>void)=>{stage=op;},loseAck:()=>{ack=false;}};
}
test("recipient fixes one same-name visible row by ID; open/pick have no writes, cold Markdown contains only its current raw value",async()=>{
  const d=await sample(),b=bench(d),t=await handoffMarkdownTarget(b.session),ids=d.rowIds!;
  assert.equal(t.options.length,2);assert.equal(new Set(t.options.map(o=>o.tag)).size,2);assert.ok(t.options.every(o=>o.label.includes("同名")));
  assert.doesNotMatch(JSON.stringify(t.options.map(o=>[o.tag,o.label])),/private-port|private-id|实验-甲|redacted/);
  assert.deepEqual(b.metrics(),[0,0]);
  for (const invalid of [[],[ids[2]],["missing"],[ids[1],ids[1]]])
    await assert.rejects(t.save({mode:"fixed",ids:invalid},()=>true),/至少一条可见行/);
  await assert.rejects(t.save({mode:"dynamic",confirmed:false} as never,()=>true),/单独确认/);
  assert.deepEqual(b.metrics(),[0,0]);
  assert.match(await t.save({mode:"fixed",ids:[ids[1]]},()=>true),/1 行（v2）/);
  const read=b.live();assert.deepEqual(read.spec.selection,[1]);assert.equal(read.privateHandoff?.archive,d.privateHandoff?.archive);
  assert.deepEqual(read.spec.rows,d.spec.rows);assert.deepEqual(read.appearance.participation,d.appearance.participation);
  const md=publishedMatrixMarkdown(read,read.presentation!);assert.match(md,/\| 2\.125 \|/);assert.doesNotMatch(md,/\| 0 \||91|private-port|实验-甲/);
  await assert.rejects(t.save({mode:"fixed",ids:[ids[0]]},()=>true),/不会重复提交/);assert.deepEqual(b.metrics(),[1,1]);
});
test("fixed all visible stays explicit; dynamic all requires a distinct confirmation; same selection does not create a revision",async()=>{
  const d=await sample(),ids=d.rowIds!,b=bench(d),t=await handoffMarkdownTarget(b.session);
  await t.save({mode:"fixed",ids:[ids[1],ids[0]]},()=>true);
  assert.deepEqual(b.live().spec.selection,[0,1]);assert.deepEqual(b.metrics(),[1,1]);
  const b2=bench(b.live()),again=await handoffMarkdownTarget(b2.session);
  assert.match(await again.save({mode:"fixed",ids:[ids[0],ids[1]]},()=>true),/未生成新版本/);assert.deepEqual(b2.metrics(),[0,0]);
  await again.save({mode:"dynamic",confirmed:true},()=>true);
  assert.equal(b2.live().spec.selection,undefined);assert.deepEqual(b2.metrics(),[1,1]);
});
test("slot, version, draft change, close, binding ABA and missing receipt never authorize a stale or repeat dispatch",async()=>{
  const d=await sample(),id=d.rowIds![0],intent={mode:"fixed" as const,ids:[id]};
  for(const way of ["slot","version","draft","close","ABA","queued ABA","queued version","ack"]){
    const b=bench(d),t=await handoffMarkdownTarget(b.session);let open=true;
    if(way==="slot")b.slot.current++;else if(way==="version")b.j.version++;
    else if(way==="draft")b.replace(cold(d));else if(way==="close")open=false;
    else if(way==="ABA"){bindLibrary("another");bindLibrary(b.j.library);}
    else if(way==="queued ABA")b.onStage(()=>{bindLibrary("another");bindLibrary(b.j.library);});
    else if(way==="queued version")b.onStage(()=>{b.j.version++;});
    else b.loseAck();
    await assert.rejects(t.save(intent,()=>open));assert.deepEqual(b.metrics(),way==="ack"?[1,1]:way.startsWith("queued")?[1,0]:[0,0],way);
    if(way==="ack"){await assert.rejects(t.save(intent,()=>true),/不会重复提交/);assert.deepEqual(b.metrics(),[1,1]);}
  }
  bindLibrary(undefined);
});
