// Run after tsc -p tests/tsconfig.json, from the repository root. No browser profile used.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { createRequire } from "node:module";
const load = createRequire(import.meta.url);
const base=resolve(process.argv[2]||'build/tests','src');
const {startServer}=load(join(base,'backend/server'));
const {WorkStore}=load(join(base,'backend/work-library/store'));
const {SampleLibrary}=load(join(base,'app/builder/studio/sample-library'));
const example={title:'fixture',source:'QA',sourceUrl:'#',metric:'Test',models:[{name:'Demo',provider:'QA',score:65,cost:7.25,publicApi:null,featured:false,rowId:'one'}]};
const target="default-example";
const fetchServer=global.fetch;
async function run(n) {
 const directory=fs.mkdtempSync(join(os.tmpdir(),'wildbench-http-load-'));
 const db=new WorkStore(directory);
 for(let i=0;i<n;i++){
  const id=i===0?target:'synthetic-'+String(i).padStart(5,'0');
  const body={id,updatedAt:'2026-12-01T00:00:00.000Z',dataset:{...example,source:i===0?'target':'OTHER_BODY_'+id+'x'.repeat(92)},customColors:{}};
  db.save({id,operationId:'create-'+i,baseVersion:0,body});
 }
 db.close();
 process.env.WILDBENCH_SAMPLE_DIR=directory;
 process.env.WILDBENCH_SAMPLE_MODE="existing";
 const server=startServer(process.cwd(),null,0);
 await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 const calls=[];
 global.fetch=async(path,init={})=>{
  const response=await fetchServer(origin+path,{...init,headers:{...init.headers,'Accept-Encoding':'identity'}});
  const bytes=Buffer.from(await response.clone().arrayBuffer());
  calls.push({method:init.method||'GET',path,status:response.status,requestBytes:Buffer.byteLength(init.body||''),responseBytes:bytes.length,
    otherBodies:(bytes.toString().match(/OTHER_BODY_/g)||[]).length});
  return response;
 };
 try {
  const library=await SampleLibrary.join(example);
  const onJoin=calls.splice(0);
  await library.update(example,state=>({...state,boards:state.boards.map(board=>board.id===target?
   {...board,dataset:{...board.dataset,models:board.dataset.models.map(model=>({...model,score:74.375}))}}:board)}));
  const after = new WorkStore(directory);
  const all=after.list();
  const changed=all.filter(item=>item.version!==1).map(item=>[item.id,item.version]);
  assert.deepEqual(changed,[[target,2]]);
  assert.equal(all.length,n);assert.equal(after.get(target).body.dataset.models[0].score,74.375);
  if(!process.argv.includes('--baseline')) {
   assert.equal(calls.reduce((a,c)=>a+c.otherBodies,0),0);
   assert.ok(calls.every(c=>c.path.endsWith('/'+target)));
   assert.equal(calls.filter(c=>c.method==='PUT').length,1);
  }
  after.close();
  return {n,onJoin,calls,changed,responseBytes:calls.reduce((a,c)=>a+c.responseBytes,0)};
 } finally {
  global.fetch=fetchServer;
  server.close();await once(server,'close');fs.rmSync(directory,{recursive:true,force:true});
 }
}
(async()=>{
 const results=[];
 for(const n of [1,100,1000])results.push(await run(n));
 console.log(JSON.stringify({node:process.version,method:'SampleLibrary.join/update via Hono HTTP; JSON bytes, identity encoding; synthetic input only',results},null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
