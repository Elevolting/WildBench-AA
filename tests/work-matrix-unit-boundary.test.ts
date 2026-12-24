import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveJoinedChange, saveJoinedItem } from "../src/app/builder/joined-item";
import { workClient } from "../src/app/builder/studio/work-client";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixDraft } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { planMatrixRangeTimeConversion } from "../src/shared/matrix-range-unit";
import type { Item } from "../src/shared/work-items";

test("ordinary matrix refuses cross-version unit conversion and stale bulk raw edits in both directions", async t => {
  const dir=mkdtempSync(join(tmpdir(),"m17-range-unit-"));
  const db=new WorkStore(join(dir,"synthetic"));
  const app=createServerApp({version:"test",buildId:"range-unit"},null,db);
  const session=libraryIdentity(db).id;
  const oldFetch=globalThis.fetch;
  const oldWindow=Object.getOwnPropertyDescriptor(globalThis,"window");
  Object.defineProperty(globalThis,"window",{ value:new EventTarget(), configurable:true });
  bindLibrary(session);
  const put:string[]=[];
  globalThis.fetch=async (url,init)=>{
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),session);
    if(init?.method==="PUT")put.push(String(url));
    return app.request(String(url),init);
  };
  t.after(()=>{
    bindLibrary();globalThis.fetch=oldFetch;
    if(oldWindow)Object.defineProperty(globalThis,"window",oldWindow);
    else Reflect.deleteProperty(globalThis,"window");
    db.close();rmSync(dir,{recursive:true,force:true});
  });
  const raw=(id:string)=>readMatrixFile(JSON.stringify({
    type:"wildbench-matrix",version:1,presetId:"synthetic",
    rowIds:["zero","missing","real"],columnIds:["time-one","time-two"],
    spec:{kind:"matrix",title:id,description:"作者原说明",source:"合成",referenceUrl:"#",
      measures:["时延一","时延二"].map(label=>({label,unit:"ms",format:"number",scale:"linear",better:"lower",reversed:false})),
      rows:[[0,0],[null,null],[2400,1200]].map((values,i)=>({name:"同名",provider:"合成",group:"原组 "+i,values})),
    },
    weights:[0,0],sortByWeighted:false,appearance:defaultMatrixAppearance, completeOnly:false, presentation:defaultMatrixPresentation("table"), artwork:{logos:[],entries:[]},
  }));
  const create=async(id:string)=>{
    const placeholder:Item={id,version:0,body:{id,kind:"matrix",document:""}};
    return saveJoinedItem(placeholder,serializeMatrixDraft(raw(id)));
  };
  const plan=(item:Item)=>{
    const draft=readMatrixFile(item.body.document);
    return planMatrixRangeTimeConversion(draft,draft.rowIds!.flatMap(row=>draft.columnIds!.map(column=>({row,column}))),"s").next;
  };
  const edit=(item:Item)=>{
    const draft=readMatrixFile(item.body.document);
    draft.spec.rows[0].values[0]=1250;
    draft.spec.rows[1].values[1]=3400;
    return serializeMatrixDraft(draft);
  };
  const a=await create("old-numbers-first"), planned=serializeMatrixDraft(plan(a));
  const peer=(await saveJoinedChange(a,edit(a))).after;
  let last=put.length;
  await assert.rejects(saveJoinedChange(a,planned),/不能跨版本合并/);
  assert.equal(put.length,last);
  assert.deepEqual(await workClient.read(a.id),peer);
  assert.deepEqual(readMatrixFile(peer.body.document).spec.rows.map(r=>r.values),[[1250,0],[null,3400],[2400,1200]]);

  const b=await create("new-unit-first"), staleRaw=edit(b);
  const converted=(await saveJoinedChange(b,serializeMatrixDraft(plan(b)))).after;
  assert.equal(converted.version,2);
  assert.equal(put.length,last+2); // one creation and one whole-range write
  assert.deepEqual(readMatrixFile(converted.body.document).spec.rows.map(r=>r.values),[[0,0],[null,null],[2.4,1.2]]);
  last=put.length;
  await assert.rejects(saveJoinedChange(b,staleRaw),/不能跨版本合并/);
  assert.equal(put.length,last);
  assert.deepEqual(await workClient.read(b.id),converted);
  const restore=(await saveJoinedChange(converted,b.body.document)).after;
  assert.equal(restore.version,3);
  assert.equal(restore.body.document,b.body.document);
});
