import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createEditableCopy, LegacyEditableCopy } from "../src/app/builder/chart-library/create-editable-copy";
import { createMatrixGalleryCopy } from "../src/app/builder/studio/_matrix/create-matrix-gallery-copy";
import { projectMatrixGalleryTarget } from "../src/app/builder/studio/_matrix/project-matrix-gallery-target";
import { workClient } from "../src/app/builder/studio/work-client";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { editableChartCopy, readEditableCopySource } from "../src/shared/charts/editable-chart-copy";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { apiPrefix } from "../src/shared/import-api";
import { prepareMatrixWrite, readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { itemsRoute, normalizeDocument, type Item } from "../src/shared/work-items";
import { nativeTableCopyFixture, nativeTableCopyKinds } from "./m17-native-table-copy-fixtures";

test("ordinary category/group/share/radar/heatmap copy exact original numbers, directions and stable selected rows; only group gets same-type raw reverse here",async t=>{
  const directory=mkdtempSync(join(tmpdir(),"m17-native-table-copy-"));
  let store=new WorkStore(directory);
  const build={version:"test",buildId:"native-table-copy-fixture"};
  let api=createApi(build,store);
  const library=libraryIdentity(store).id;
  bindLibrary(library);
  const originalFetch=globalThis.fetch;
  t.after(()=>{globalThis.fetch=originalFetch;bindLibrary();store.close();rmSync(directory,{recursive:true,force:true});});
  const writes:{id:string;kind:string}[]=[];
  globalThis.fetch=async(input,init)=>{
    const url=new URL(String(input),"http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));url.pathname=url.pathname.slice(apiPrefix.length);
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"),library);
    if(init?.method==="PUT"){
      assert.ok(url.pathname.startsWith(itemsRoute+"/"));
      const receipt=JSON.parse(String(init.body)) as {body:{id:string;kind:string}};
      writes.push({id:receipt.body.id,kind:receipt.body.kind});
    }
    return api.request(url,init);
  };
  const current=()=>true;

  for(const kind of nativeTableCopyKinds){
    const spec=nativeTableCopyFixture(kind), id="synthetic-original-"+kind;
    const raw=JSON.stringify(spec);
    const item:Item={id,version:1,body:{id,kind:"chart",document:raw}};
    store.save({id,baseVersion:0,operationId:"seed-native-"+kind,body:{...item.body}});
    const picked=kind==="share"?[0,1,2]:[0,1];
    const requestCopy={library,item,selection:picked};
    let confirmed: LegacyEditableCopy["confirmation"]|undefined;
    let oldId:string|undefined,oldRaw:string|undefined;
    if(kind==="group"||kind==="matrix"){
      const hash=(text:string)=>createHash("sha256").update(text).digest("hex");
      const namespace=hash(JSON.stringify(["gallery-matrix-axes-v1",library,id,item.version,picked]));
      const {draft:previous}=editableChartCopy(readEditableCopySource(raw),picked,(dim,index)=>dim+"-"+namespace+"-"+(index+1));
      assert.deepEqual(previous.weights,spec.measures.map(()=>50));
      oldRaw=normalizeDocument("matrix",prepareMatrixWrite(previous).raw);
      oldId="work-"+hash(JSON.stringify(["gallery-copy-matrix-v1",library,id,item.version,oldRaw]));
      store.save({id:oldId,baseVersion:0,operationId:"seed-legacy-score-copy-"+kind,body:{id:oldId,kind:"matrix",document:oldRaw}});
      const count=writes.length;
      await assert.rejects(createEditableCopy(requestCopy,current),error=>{
        if(error instanceof LegacyEditableCopy){confirmed=error.confirmation;return error.confirmation.legacyId===oldId;}
        return false;
      });
      assert.equal(writes.length,count);
      assert.equal(store.get(oldId)?.body.document,oldRaw);
    }
    const target=await createEditableCopy({...requestCopy,confirmLegacyCopy:confirmed},current);
    if(oldId){assert.equal(store.get(oldId)?.body.document,oldRaw);assert.notEqual(target.id,oldId);}
    const matrix=await workClient.read(target.id);
    assert.notEqual(matrix.id,id);
    assert.equal(matrix.version,1);
    assert.equal(writes.at(-1)?.kind,"matrix");
    const matrixDraft=readMatrixFile(matrix.body.document);
    assert.equal(matrixDraft.spec.kind,"matrix");
    assert.deepEqual(matrixDraft.spec.rows.map(r=>[r.name,r.group,r.sourceObservation,r.values]),
      picked.map(i=>[spec.rows[i].name,spec.rows[i].group,spec.rows[i].sourceObservation,spec.rows[i].values]));
    assert.deepEqual(matrixDraft.spec.measures,spec.measures);
    assert.deepEqual(matrixDraft.weights,spec.measures.map(()=>0));
    assert.equal(matrixDraft.presentation?.showAverage,false);
    assert.ok(matrixDraft.rowIds?.[0]&&matrixDraft.rowIds?.[1]&&matrixDraft.rowIds[0]!==matrixDraft.rowIds[1]);
    assert.equal(store.get(id)?.body.document,raw);

    if(kind==="share"){
      assert.deepEqual(matrixDraft.spec.rows.map(row=>row.values),[[0,0],[null,8],[2,6]]);
      assert.equal(matrixDraft.spec.measures[1].componentOf,"总耗时");
    }
    if(kind!=="group")continue;

    const before=matrix.body.document;
    const changes=structuredClone(matrixDraft);
    changes.spec.rows[1].values[0]=4;
    const editedRaw=serializeMatrixFile(changes);
    const edit=await workClient.save(matrix,editedRaw,{operationId:"edit-second-stable-group-row",verify:()=>{}});
    assert.equal(edit.version,2);
    assert.deepEqual(readMatrixFile(edit.body.document).spec.rows.map(row=>row.values),[[0,null],[4,2]]);
    const origin={id:matrix.id,version:edit.version,library};
    const request={kind:"group" as const,rows:[...changes.rowIds!].reverse(),columns:[...changes.columnIds!].reverse()};
    const roundtrip=await createMatrixGalleryCopy(origin,request,current);
    const recreated=await workClient.read(roundtrip.id);
    const visual=readChartDocument(recreated.body.document).spec;
    if(!("measures" in visual)||visual.kind!=="group")throw new Error("expected native same-kind group");
    assert.notEqual(recreated.id,id);
    assert.deepEqual(visual.measures.map(axis=>[axis.label,axis.unit,axis.better,axis.scale,axis.reversed]),
      [["原始等待","ms","lower","linear",false],["有效时窗","ms","higher","linear",false]]);
    assert.deepEqual(visual.rows.map(r=>[r.sourceObservation,r.group,r.values]),[
      [11,"原始甲组",[0,null]],[12,"原始乙组",[4,2]],
    ]);
    assert.equal(visual.description,spec.description);
    assert.equal(store.get(matrix.id)?.version,2);
    assert.equal(store.history(matrix.id).at(-1)?.body.document,before);
    assert.equal(store.get(id)?.body.document,raw);

    for(const [suffix,mutate,message] of [
      ["undeclared",(axes:typeof changes.spec.measures)=>{for(const axis of axes)delete axis.unit;},/未登记不能当作相同/],
      ["mixed-unit",(axes:typeof changes.spec.measures)=>{axes[1].unit="s";},/相同单位/],
      ["log",(axes:typeof changes.spec.measures)=>{axes[1].scale="log";},/正向线性共轴/],
      ["reverse",(axes:typeof changes.spec.measures)=>{axes[1].reversed=true;},/正向线性共轴/],
    ] as const){
      const invalid=structuredClone(changes);
      mutate(invalid.spec.measures);
      const badId="synthetic-group-incompatible-"+suffix;
      store.save({id:badId,baseVersion:0,operationId:"seed-"+suffix,body:{id:badId,kind:"matrix",document:serializeMatrixFile(invalid)}});
      const count=writes.length;
      assert.throws(()=>projectMatrixGalleryTarget(invalid,request),message);
      await assert.rejects(createMatrixGalleryCopy({id:badId,version:1,library},request,current),message);
      assert.equal(writes.length,count);
    }
    store.close();store=new WorkStore(directory,{create:false});api=createApi(build,store);
    assert.deepEqual(await workClient.read(recreated.id),recreated);
    assert.deepEqual(await workClient.read(matrix.id),edit);
  }
  const legacyUnknownId="synthetic-native-group-explicit-but-unregistered-weight";
  const legacyUnknown:Item={id:legacyUnknownId,version:1,body:{id:legacyUnknownId,kind:"chart",
    document:JSON.stringify({...nativeTableCopyFixture("group"),weights:[2,-2]})}};
  store.save({id:legacyUnknownId,baseVersion:0,operationId:"seed-unknown-legacy-weight",body:{...legacyUnknown.body}});
  const currentWrites=writes.length;
  await assert.rejects(createEditableCopy({item:legacyUnknown,library},current),/未登记的权重字段/);
  assert.equal(writes.length,currentWrites);
  assert.equal(store.get(legacyUnknownId)?.body.document,legacyUnknown.body.document);
  assert.equal(writes.filter(row=>row.kind==="chart").length,1);
  assert.equal(writes.filter(row=>row.kind==="matrix").length,7);
});
