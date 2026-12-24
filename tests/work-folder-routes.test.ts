import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../src/backend/api";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { workFoldersRoute as path } from "../src/shared/work-folders";

test("folder API requires explicit joined local sample, never upgrades on reads, and moves one stable ID with CAS", async t=>{
  const root=mkdtempSync(join(tmpdir(),"wildbench-synthetic-folder-"));
  const store=new WorkStore(join(root,"sample"));
  t.after(()=>{store.close();rmSync(root,{recursive:true,force:true});});
  const library=libraryIdentity(store).id;
  const app=createApi({version:"test",buildId:"folder-route"},store);
  const headers={"X-WildBench-Sample":"1","X-WildBench-Library":library,"Content-Type":"application/json"};
  const send=(p:string,body?:unknown,h:Record<string,string>=headers)=>app.request("http://localhost"+p,{
    method:body===undefined?"GET":"POST",headers:h,...(body===undefined?{}:{body:JSON.stringify(body)})});
  assert.equal((await send(path,undefined,{"X-WildBench-Sample":"1"})).status,403);
  assert.equal((await send(path,undefined,{...headers,"X-WildBench-Library":"other"})).status,409);
  assert.equal((await send(path+"?q=1")).status,400);
  const pre=await send(path);assert.equal(pre.headers.get("cache-control"),"no-store");
  assert.deepEqual(await pre.json(),{library,schema:5,folders:[]});
  const create={folderId:"folder-A",name:"标签以外的目录",expectedSchema:5,confirmUpgrade:false};
  assert.equal((await send(path,create)).status,422);
  assert.deepEqual(store.folderDirectory(),{schema:5,folders:[]});
  assert.deepEqual(await (await send(path,{...create,confirmUpgrade:true})).json(),{library,folder:{id:"folder-A",name:create.name}});
  for(const id of ["A","B"])store.save({id,baseVersion:0,operationId:"create"+id,body:{id,title:"同名",updatedAt:"2026-12-01"}});
  const a=path+"/works/ranking/A", b=path+"/works/ranking/B";
  const move={kind:"ranking",id:"A",baseVersion:1,expectedAssignmentVersion:0,folderId:"folder-A"};
  assert.equal((await send(b,move)).status,422);
  assert.equal((await send(path+"/works/matrix/A",{...move,kind:"matrix"})).status,404);
  assert.deepEqual(await (await send(a,move)).json(),{library,placement:{id:"A",kind:"ranking",baseVersion:1,assignmentVersion:1,folderId:"folder-A"}});
  assert.equal((await send(a,move)).status,409);
  assert.deepEqual(await (await send(b)).json(),{library,placement:{id:"B",kind:"ranking",baseVersion:1,assignmentVersion:0,folderId:null}});
  assert.equal((await send(a,{...move,expectedAssignmentVersion:1,folderId:null})).status,200);
  assert.equal((await send(a,move)).status,409);
  assert.equal(store.history("A").length,1);
  assert.equal(store.workMetadata("A",false)?.metadataVersion,0);
  const all=await send(path+"/placements");assert.equal(all.status,200);assert.equal(all.headers.get("cache-control"),"no-store");
  assert.deepEqual(await all.json(),{library,schema:11,protocol:"wildbench-folder-placements-v1",complete:true,
    folders:[{id:"folder-A",name:create.name}],placements:[
    {id:"A",kind:"ranking",baseVersion:1,assignmentVersion:2,folderId:null},
    {id:"B",kind:"ranking",baseVersion:1,assignmentVersion:0,folderId:null}]});
});
