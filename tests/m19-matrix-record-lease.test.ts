import {test} from "node:test";
import assert from "node:assert/strict";
import {readMatrixFile,serializeMatrixFile,type MatrixDraft} from "../src/shared/matrix-document";
import {defaultMatrixPresentation} from "../src/shared/matrix-presentation";
import {captureMatrixRecord,currentMatrixRecord,matrixEditAxesMatch} from "../src/app/builder/studio/_matrix/matrix-record-lease";
import {matrixRowAction} from "../src/app/builder/studio/_matrix/matrix-edits";
import {useMatrixEditing} from "../src/app/builder/studio/_matrix/studio-matrix-editing";
import type {MatrixSession} from "../src/app/builder/studio/_matrix/studio-matrix-session";
import {fixture} from "./m19-combination-gain-fixture";
function source():MatrixDraft{
  const draft=readMatrixFile(JSON.stringify({kind:"matrix",title:"合成同名",description:"仅合成",source:"合成",referenceUrl:"#",measures:[{label:"质量",unit:"分",format:"number",better:"higher",scale:"linear",reversed:false},{label:"成本",unit:"USD/task",format:"number",better:"lower",scale:"linear",reversed:false}],rows:[fixture.entrants.AB,fixture.entrants.BA].map((participant,i)=>({name:"同名",provider:"合成",group:"组",participant,values:i?[9,0]:[0,null]}))}));
  return readMatrixFile(serializeMatrixFile({...draft,rowIds:["m-ab","m-ba"],columnIds:["quality","cost"],presentation:defaultMatrixPresentation("table"),artwork:{logos:[],entries:[]}}));
}
test("record lease preserves the chosen same-name identity and rejects a same-length row reorder, column replacement or changed row",()=>{
  const d=source(),lease=captureMatrixRecord(d,0,11);assert.equal(lease.key,"row:m-ab");assert.deepEqual(currentMatrixRecord(lease,d,11),d.spec.rows[0]);
  const moved=matrixRowAction(d,"m-ab","down");assert.deepEqual(moved.rowIds,["m-ba","m-ab"]);assert.equal(moved.spec.measures,d.spec.measures);
  assert.equal(matrixEditAxesMatch(d,moved),false);assert.equal(currentMatrixRecord(lease,moved,11),undefined);
  assert.equal(currentMatrixRecord(lease,{...d,columnIds:["cost","quality"]},11),undefined);assert.equal(currentMatrixRecord(lease,d,12),undefined);
  const edited={...d,spec:{...d.spec,rows:d.spec.rows.map((r,i)=>i===0?{...r,values:[3,null]}:r)}};
  assert.equal(currentMatrixRecord(lease,edited,11),undefined);
  const legacy={...d,rowIds:undefined,columnIds:undefined};const legacyLease=captureMatrixRecord(legacy,0,11);
  assert.deepEqual(currentMatrixRecord(legacyLease,legacy,11),d.spec.rows[0]);
  assert.equal(currentMatrixRecord(legacyLease,{...legacy,spec:{...legacy.spec,rows:[...legacy.spec.rows].reverse()}},11),undefined);
  const other={...d,spec:{...d.spec,rows:d.spec.rows.map((r,i)=>i===1?{...r,values:[8,0]}:r)}};
  assert.deepEqual(currentMatrixRecord(lease,other,11),d.spec.rows[0]);
});
test("actual matrix edit callback blocks stale same-size reorder and leaves original rows unchanged, normal chosen row writes once",async()=>{
  const d=source();let current=d,writes=0;const errors:string[]=[];
  const session={saved:{draft:d},currentDraft:()=>current,setError:(message:string)=>errors.push(message),commitDraft:async (next:MatrixDraft)=>{current=next;writes++;return true;}} as unknown as MatrixSession;
  const editor=useMatrixEditing(session,[0,1]);current=matrixRowAction(d,"m-ab","down");const before=serializeMatrixFile(current);
  assert.equal(await editor.updateRow(0,{name:"AB专用",values:[42,null]}),false);assert.equal(writes,0);assert.equal(serializeMatrixFile(current),before);assert.ok(errors.length);
  current=d;assert.equal(await editor.updateRow(0,{name:"AB专用",values:[42,null]}),true);assert.equal(writes,1);
  assert.deepEqual(current.rowIds,["m-ab","m-ba"]);assert.equal(current.spec.rows[0].name,"AB专用");assert.deepEqual(current.spec.rows[0].values,[42,null]);assert.deepEqual(current.spec.rows[0].participant,d.spec.rows[0].participant);assert.deepEqual(current.spec.rows[1],d.spec.rows[1]);
});
