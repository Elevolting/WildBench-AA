import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {fixture} from "./m19-combination-gain-fixture";
import {readBenchmarkParticipant,benchmarkParticipantKey} from "../src/shared/benchmark-participant";
import {readMatrixFile,serializeMatrixFile,type MatrixDraft} from "../src/shared/matrix-document";
import {defaultMatrixPresentation} from "../src/shared/matrix-presentation";
import {normalizeDocument} from "../src/shared/work-items";
import {fixedMatrixSource} from "../src/shared/participant-fixed-source";
import {fixedCopyIntent,fixedCopyTokens,projectFixedCopy} from "../src/shared/participant-fixed-copy";
import {writePrivateDerivedHandoff} from "../src/shared/private-derived-handoff";
import {preparePrivateHandoffCreate} from "../src/backend/work-library/private-derived-handoff";
import {useMatrixEditing as matrixEditingForTest} from "../src/app/builder/studio/_matrix/studio-matrix-editing";
import {matrixRowAction,withoutRow} from "../src/app/builder/studio/_matrix/matrix-edits";
import {handoffMarkdownScope,publishedMatrixMarkdown} from "../src/app/builder/studio/_matrix/matrix-publication";

const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const wire=(d:MatrixDraft)=>normalizeDocument("matrix",serializeMatrixFile(d));
const cold=(d:MatrixDraft)=>readMatrixFile(wire(d));
const chosen=(d:MatrixDraft)=>d.spec.selection?.map(i=>d.rowIds![i]);
async function handoff(){
  const pin={library:"origin-synth",id:"stable-row-fixture",kind:"matrix" as const,version:3};
  const base=readBenchmarkParticipant(fixture.entrants.HA);
  const rows=[0,2.125,9].map((value,i)=>({name:"同名",provider:"合成",values:[value],participant:readBenchmarkParticipant({
    ...base,id:"entrant-"+i,members:base.members.map((m,j)=>j?{...m,catalogId:"model-"+i}:m)})}));
  const raw=readMatrixFile(JSON.stringify({kind:"matrix",title:"合成源",source:"合成",description:"居中身份回归",referenceUrl:"#",rows,
    measures:[{label:"耗时",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:false}]}));
  const author=wire({...raw,rowIds:["original-zero","original-two","original-hold"],columnIds:["elapsed"],
    presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]},appearance:{...raw.appearance,participation:{0:[0,1]}}});
  const source=fixedMatrixSource(readMatrixFile(author),pin),selection={anchorRowId:"original-two",slot:0 as const,columnId:"elapsed",picks:[]};
  const recipes=new Map(source.roster.map(r=>{const k=benchmarkParticipantKey(r.participant);return [k,hash(k)] as const;}));
  const title="接收方同名分享",seed=hash(fixedCopyIntent(source,selection,title).input);
  const created={id:fixedCopyTokens(seed).id,version:1,document:wire(projectFixedCopy(source,selection,title,seed,recipes))};
  const archive=await writePrivateDerivedHandoff({...pin,bodyJson:JSON.stringify({id:pin.id,kind:"matrix",document:author})},created,created,hash);
  const saved=preparePrivateHandoffCreate({archive,archiveSha256:hash(archive),nonce:"4".repeat(32),confirmPrivate:true},"colleague-synth");
  return {draft:readMatrixFile(saved.body.document),archive,ordinary:readMatrixFile(author)};
}
test("handed-off explicit sharing follows exactly the same row ID through moves, duplicate and insertion; history reload is exact",async()=>{
  const {draft,archive,ordinary}=await handoff();
  const initial=cold({...draft,spec:{...draft.spec,selection:[1]}}),[zero,two]=initial.rowIds!;
  const original=wire(initial);
  for(const [action,arg] of [["up",undefined],["before","new-before"],["after","new-after"],["duplicate","new-duplicate"]] as const){
    const next=cold(matrixRowAction(initial,action==="duplicate"?zero:two,action,arg));
    assert.deepEqual(chosen(next),[two]);
    assert.equal(next.spec.rows[next.spec.selection![0]].values[0],2.125);
    assert.equal(next.privateHandoff?.archive,archive);
    const text=publishedMatrixMarkdown(next,next.presentation!);
    assert.match(text,/\| 2\.125 \|/);assert.doesNotMatch(text,/\| 0 \||\| 9 \||未参评/);
  }
  const duplicateSelected=cold(matrixRowAction(initial,two,"duplicate","same-content-new-id"));
  assert.deepEqual(chosen(duplicateSelected),[two]);
  assert.equal(handoffMarkdownScope(duplicateSelected,duplicateSelected.presentation!)?.rows.length,1);
  const undo=cold(matrixRowAction(cold(matrixRowAction(initial,two,"up")),two,"down"));
  assert.equal(wire(undo),original);assert.equal(wire(initial),original);
  const old={...ordinary,spec:{...ordinary.spec,selection:[1]}};
  assert.deepEqual(matrixRowAction(old,old.rowIds![1],"up").spec.selection,[1]); // legacy rule unchanged
  assert.equal(matrixRowAction(draft,two,"up").spec.selection,undefined); // v7, no explicit share list
});
test("partial deletion retains surviving selected IDs in author order; deletion of final selected ID changes nothing",async()=>{
  const {draft,archive}=await handoff();
  const selected=cold({...draft,spec:{...draft.spec,selection:[2,1]}}),ids=selected.rowIds!,before=wire(selected);
  const dropOther=cold(withoutRow(selected,0));
  assert.deepEqual(chosen(dropOther),[ids[2],ids[1]]);assert.deepEqual(dropOther.spec.selection,[1,0]);
  const one=cold(withoutRow(selected,1));
  assert.deepEqual(chosen(one),[ids[2]]);assert.equal(one.spec.rows[one.spec.selection![0]].values[0],9);
  assert.match(publishedMatrixMarkdown(one,one.presentation!),/未参评/);
  const old=wire(one);
  assert.throws(()=>withoutRow(one,one.spec.selection![0]),/最后一条已选分享行/);
  assert.equal(wire(one),old);assert.equal(one.privateHandoff?.archive,archive);assert.equal(wire(selected),before);
  assert.equal(withoutRow(draft,1).spec.selection,undefined);
});

test("both Studio deletion handlers explain the last selected handoff row and make zero commits",async()=>{
  const {draft}=await handoff();
  let current=cold({...draft,spec:{...draft.spec,selection:[1]}}),commits=0;
  const id=current.rowIds![1],notices:string[]=[];
  const editing=()=>matrixEditingForTest({saved:{draft:current,issue:null},saveStatus:{state:"saved"},
    currentDraft:()=>current,setError:(msg:string)=>notices.push(msg),
    commitDraft:async(next:MatrixDraft)=>{commits++;current=cold(next);return true;}
  } as unknown as Parameters<typeof matrixEditingForTest>[0],[0,1,2]);
  const first=editing();
  await first.removeRow(1);
  assert.match(notices.at(-1)??"",/最后一条已选分享行/);assert.equal(commits,0);
  assert.equal(await first.editStableRow(id,"delete"),false);
  assert.match(notices.at(-1)??"",/最后一条已选分享行/);assert.equal(commits,0);
  await first.removeRow(0);assert.equal(commits,1);assert.deepEqual(chosen(current),[id]);
  await first.removeRow(1);assert.equal(commits,1); // obsolete positional closure cannot choose a different row
  assert.match(notices.at(-1)??"",/当前作品或该行已改变/);
});
