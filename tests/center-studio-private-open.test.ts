import assert from "node:assert/strict";
import {test} from "node:test";
import type {WorkSummary} from "../src/shared/work-library";
import {verifyCenterProtectedMatrix} from "../src/app/builder/studio/center-studio-private-open";
test("private matrix mode handoff verifies two directory versions and does not expose its body",async()=>{
  const row:WorkSummary={id:"synthetic",kind:"matrix",title:"合成",version:3,count:2,trashed:false,lastOpened:null,updatedAt:"2026-12-22"};
  let library="synth",version=3,stale=false;
  const calls:string[]=[];
  const read=async()=>{calls.push("private");const value={id:row.id,version,body:{id:row.id,kind:"matrix" as const,document:"private"}};if(stale)version++;return value;};
  const api={library:()=>library,list:async()=>{calls.push("directory");return [{...row,version}];}};
  library="other";await assert.rejects(()=>verifyCenterProtectedMatrix("synth",row,()=>true,"linked",read,api),/工作库/);
  assert.deepEqual(calls,[]);library="synth";
  assert.deepEqual(await verifyCenterProtectedMatrix("synth",row,()=>true,"linked",read,api),
    {id:row.id,library:"synth",version:3,href:"/builder/studio?open=synthetic&protected=linked"});
  assert.deepEqual(calls.splice(0),["directory","private","directory"]);
  stale=true;await assert.rejects(()=>verifyCenterProtectedMatrix("synth",row,()=>true,"linked",read,api),/版本/);
  assert.deepEqual(calls,["directory","private","directory"]);
});
