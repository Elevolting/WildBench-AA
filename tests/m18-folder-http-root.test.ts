import assert from "node:assert/strict";
import {test} from "node:test";
import {Hono} from "hono";
import {folderRoutes} from "../src/backend/work-library/folder-routes";
import {workFoldersRoute} from "../src/shared/work-folders";
import type {WorkStore} from "../src/backend/work-library/store";
test("folder create uses the exact mounted route without a trailing slash",async()=>{
 const library="library-a",folderId="folder-test",name="合成目录";
 let count=0;
 const store={createFolder(input:unknown){count++;assert.deepEqual(input,{folderId,name,expectedSchema:5,confirmUpgrade:true});return {id:folderId,name};}} as unknown as WorkStore;
 const api=new Hono();api.route(workFoldersRoute,folderRoutes(store,library));
 const req=(p:string)=>api.request("http://127.0.0.1:3000"+p,{method:"POST",headers:{"X-WildBench-Sample":"1","X-WildBench-Library":library,"Content-Type":"application/json"},body:JSON.stringify({folderId,name,expectedSchema:5,confirmUpgrade:true})});
 assert.equal((await req(workFoldersRoute+"/")).status,404);assert.equal(count,0);
 const response=await req(workFoldersRoute);assert.equal(response.status,200);assert.equal(count,1);
 assert.deepEqual(await response.json(),{library,folder:{id:folderId,name}});
});
