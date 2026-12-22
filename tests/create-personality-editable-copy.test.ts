import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareGalleryPersonalityCopy } from "../src/app/builder/chart-library/create-personality-editable-copy";
import { inspectPersonalityCopy, preparePersonalityCopyConfirmation, preparePersonalityEditorInputs, readPersonalityRawEditorModel }
  from "../src/app/builder/personality-raw-matrix-browser-model";
import { personalityEditOperation, prepareStudioPersonalitySave, prepareStudioPersonalityUndo, readStudioPersonalityItem }
  from "../src/app/builder/studio/_matrix/studio-personality-matrix-work";
import { ProtectedMatrixSaveUnconfirmed } from "../src/app/builder/studio/_matrix/studio-protected-matrix-transport";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader } from "../src/shared/matrix-interval-work";
import { personalityGalleryWorkPrefix, personalityMatrixWorkMode } from "../src/shared/matrix-personality-work";
import { itemsRoute, type Item } from "../src/shared/work-items";

test("personality action late source check and one-write lost acknowledgements, ordered Elo and exact history undo",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"m17-create-personality-"));
  let store=new WorkStore(dir),api=createApi({version:"test",buildId:"personality-application-transport"},store);
  const library=libraryIdentity(store).id,id="native-synthetic-personality-source";
  const properties={name:"合成同名",provider:"合成",group:"原池"};
  const native={kind:"trait-elo",title:"同名 Elo",description:"原作者正文",source:"合成来源",referenceUrl:"#",
    measures:["甲","乙"].map(label=>({label,unit:"Elo",format:"number",better:"higher",scale:"linear",reversed:false})),
    rows:[[0,null],[0,20],[25,12]].map(values=>({...properties,values}))};
  const raw="\uFEFF"+JSON.stringify(native,null,2);
  const item:Item={id,version:1,body:{id,kind:"chart",document:raw}};
  store.save({id,body:{...item.body},baseVersion:0,operationId:"seed-personality-source"});
  bindLibrary(library);
  const old=globalThis.fetch;
  t.after(()=>{globalThis.fetch=old;bindLibrary();store.close();rmSync(dir,{recursive:true,force:true});});
  const requests:{method:string;body:Record<string,unknown>}[]=[];
  let lose=false,loseExact=false,race=false;
  globalThis.fetch=async(input,init)=>{
    const url=new URL(String(input),"http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname=url.pathname.slice(apiPrefix.length);
    const headers=new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"),library);
    if(url.pathname.startsWith(itemsRoute+"/"+personalityGalleryWorkPrefix)){
      assert.equal(headers.get(intervalMatrixWorkHeader),personalityMatrixWorkMode);
      if(init?.method==="PUT"||init?.method==="POST"){
        requests.push({method:init.method,body:JSON.parse(String(init.body))});
        if(race){
          race=false;
          store.save({id,baseVersion:1,operationId:"source-moved-before-transaction",body:{...item.body,
            document:JSON.stringify({...native,title:"原图新版本"})}});
        }
        const response=await api.request(url,init);
        if(lose){lose=false;loseExact=true;assert.equal(response.status,200);throw new Error("synthetic lost write ACK");}
        return response;
      }
      if(loseExact&&!url.pathname.endsWith("/receipt")){loseExact=false;throw new Error("synthetic lost exact read ACK");}
    }
    return api.request(url,init);
  };
  const live=()=>true;
  const roster=inspectPersonalityCopy(library,item);
  const selected={includeFullPool:true,first:1,second:0};
  const confirmation=await preparePersonalityCopyConfirmation(roster,selected);
  const create=await prepareGalleryPersonalityCopy(confirmation,live);
  await assert.rejects(create.verify(),ProtectedMatrixSaveUnconfirmed);
  assert.equal(requests.length,0);
  lose=true;
  await assert.rejects(create.commit(),ProtectedMatrixSaveUnconfirmed);
  await assert.rejects(create.commit(),ProtectedMatrixSaveUnconfirmed);
  assert.equal(requests.length,1);
  assert.equal(requests[0].method,"PUT");
  assert.deepEqual(await create.verify(),{id:create.id,version:1});
  const base=await readStudioPersonalityItem(library,create.id);
  const model=readPersonalityRawEditorModel(base.body.document);
  assert.deepEqual(model.pool.map(row=>row.viewRole),["second","first",null]);
  const action=preparePersonalityEditorInputs(base.body.document,[{rowId:model.pool[1].id,columnId:model.traits[0].id,input:{kind:"missing"}}]);
  assert.equal(action.kind,"ready");
  if(action.kind!=="ready")throw Error("invalid fixture");
  const op=await personalityEditOperation(library,base,action.wire);
  const edit=prepareStudioPersonalitySave(library,base,action.wire,op);
  lose=true;
  await assert.rejects(edit.commit(),ProtectedMatrixSaveUnconfirmed);
  assert.equal(requests.length,2);
  const edited=await edit.verify();
  assert.deepEqual(readPersonalityRawEditorModel(edited.body.document).pool.map(row=>row.raw),[[0,null],[null,20],[25,12]]);
  assert.deepEqual(await (await prepareGalleryPersonalityCopy(confirmation,live)).commit(),{id:create.id,version:2});
  assert.equal(requests.length,2);
  const undo=await prepareStudioPersonalityUndo(library,edited,base,live);
  lose=true;
  await assert.rejects(undo.commit(),ProtectedMatrixSaveUnconfirmed);
  await assert.rejects(undo.commit(),ProtectedMatrixSaveUnconfirmed);
  assert.equal(requests.length,3);
  assert.equal(requests[2].method,"POST");
  assert.deepEqual([requests[2].body.baseVersion,requests[2].body.targetVersion],[2,1]);
  const undone=await undo.verify();
  assert.equal(undone.version,3);assert.equal(undone.body.document,base.body.document);
  store.close();store=new WorkStore(dir,{create:false});
  api=createApi({version:"test",buildId:"personality-application-transport"},store);
  assert.deepEqual(await readStudioPersonalityItem(library,create.id),undone);

  const swapped=await preparePersonalityCopyConfirmation(roster,{...selected,first:0,second:1});
  const stale=await prepareGalleryPersonalityCopy(swapped,live);
  race=true;
  await assert.rejects(stale.commit(),/没有写入/);
  assert.equal(requests.length,4);assert.equal(store.get(stale.id),null);
  assert.deepEqual(store.history(create.id).map(row=>row.version),[3,2,1]);
});
