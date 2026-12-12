// Run after npm run build:api and npm test. Only a disposable synthetic library is touched.
import assert from "node:assert/strict";
import { mkdtempSync, statSync, rmSync } from "node:fs";
import { join } from "node:path";
import { once } from "node:events";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { WorkStore } from "../build/api/backend/work-library/store.js";
import { startServer } from "../build/api/backend/server.js";
import { stagePayload } from "../build/tests/src/app/builder/studio/stage-upload.js";
const root=mkdtempSync(join(tmpdir(),'wild-cli-http-'));
const source=join(root,'原库'),copy=join(root,'恢复库'),target=join(root,'异地备份');
const cli=(...args)=>spawnSync(process.execPath,['scripts/work-library.mjs',...args],{encoding:'utf8'});
const real=global.fetch, headers={'X-WildBench-Sample':'1','Content-Type':'application/json'};
async function run(dir,mode,fn) {
 process.env.WILDBENCH_SAMPLE_DIR=dir;process.env.WILDBENCH_SAMPLE_MODE=mode;
 const server=startServer(process.cwd(),null,0);
 await once(server,'listening');
 global.fetch=(p,o)=>real('http://127.0.0.1:'+server.address().port+p,o);
 try{await fn()}finally{global.fetch=real;server.close();await once(server,'close')}
}
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><!--'+'x'.repeat(6*1024*1024)+'--><rect width="1" height="1"/></svg>';
const logo='data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64');
const id='large-asset',path='/api/v1/work-items/'+id;
const body={id,kind:'asset',document:JSON.stringify({name:'synthetic',color:'#45664D',logo})};
const text=JSON.stringify({body,baseVersion:0,operationId:'create-large'});
;(async()=>{
 const first=[], second=[];
 await run(source,'new',async()=>{
  const controller=new AbortController();
  await assert.rejects(stagePayload(text,{signal:controller.signal,report:s=>{first.push(s);if(first.length===4)controller.abort()}}), { name: 'AbortError' });
 });
 await run(source,'existing',async()=>{
  const staged=await stagePayload(text,{signal:new AbortController().signal,report:s=>second.push(s)});
  assert.match(second[0],/4\/17/);
  for(const replay of [false,true]) {
   const response=await fetch(path,{method:'PUT',headers,body:staged});
   assert.equal(response.status,200);
   const data=await response.json();
   assert.equal(data.replayed,replay);assert.deepEqual(data.snapshot.body,body);
  }
 });
 const before=new WorkStore(source,{create:false});
 const stats=before.assetStats();before.close();
 const backup=cli('backup',source,target);assert.equal(backup.status,0,backup.stderr);
 const file=backup.stdout.trim();assert.ok(file.startsWith(target));
 const restored=cli('restore',file,copy);assert.equal(restored.status,0,restored.stderr);
 assert.notEqual(cli('restore',file,copy).status,0);
 await run(copy,'existing',async()=>{
  const data=await (await fetch(path,{headers})).json();
  assert.deepEqual(data.body,body);assert.equal(data.version,1);
 });
 console.log(JSON.stringify({bytes:Buffer.byteLength(text),first,second,stats,backupSize:statSync(file).size,cli:'external backup, restore, no-overwrite and live HTTP reopen passed'}))
})().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>rmSync(root,{recursive:true,force:true}))
