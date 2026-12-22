import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { workClient } from "../src/app/builder/studio/work-client";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { writeIntervalMatrixWorkDocument } from "../src/shared/matrix-interval-work";
import type { IntervalChartSpec } from "../src/shared/charts/chart-spec";

test("only the explicit joined Studio startup uses private interval GET; ordinary WorkCenter remains fail-closed", async t => {
  const path=mkdtempSync(join(tmpdir(),"m17-interval-handoff-"));
  const store=new WorkStore(path),library=libraryIdentity(store).id;
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;bindLibrary();store.close();rmSync(path,{recursive:true,force:true});});
  const source:IntervalChartSpec={kind:"interval",title:"合成",description:"作者说明",source:"合成出处",referenceUrl:"#",
    measure:{label:"时延",unit:"ms",format:"number",better:"lower",scale:"linear",reversed:true},
    rows:[{name:"同名",provider:"合成",low:-2,value:0,high:2,samples:0,rankRange:"2–4"}]};
  const raw=writeIntervalMatrixWorkDocument(planEditableIntervalMatrixCopy(source,undefined,(dim,i)=>dim+"-handoff-"+i).payload);
  const id="interval-handoff";
  store.save({id,baseVersion:0,operationId:"interval-initial",body:{id,kind:"matrix",document:raw}},undefined,undefined,library);
  const app=createServerApp({version:"test",buildId:"m17-interval-handoff"},null,store);
  bindLibrary(library);
  let writes=0, privateReads=0;
  globalThis.fetch=async(input,init)=>{
    if((init?.method??"GET")!=="GET")writes++;
    if(new Headers(init?.headers).get("X-WildBench-Matrix-Work")==="interval-v3")privateReads++;
    return app.request(String(input),init);
  };
  await assert.rejects(workClient.directory(id,"exact"),/PRIVATE_INTERVAL_WORK_REQUIRED/);
  assert.equal(privateReads,0);
  const opened=await workClient.directory(id,"studio-exact");
  assert.equal(opened.current?.id,id);
  assert.equal(opened.current?.body.document,raw);
  assert.equal(opened.current?.version,1);
  assert.equal(privateReads,1);
  assert.equal(writes,0);
  bindLibrary();
  await assert.rejects(workClient.directory(id,"studio-exact"));
  assert.equal(writes,0);
  assert.equal(store.history(id).length,1);
});
