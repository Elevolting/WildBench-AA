import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { MatrixGalleryCopyControl } from "../src/app/builder/studio/_matrix/matrix-gallery-copy-control";
import { NativeTableGalleryCreateControl } from "../src/app/builder/studio/_matrix/native-table-gallery-create-control";
import { captureNativeTableSource, NativeTableCreateUnconfirmed, NativeTableTargetMoved, prepareNativeTableGalleryCreate,
  type NewNativeTableConfirmation } from "../src/app/builder/studio/_matrix/create-native-table-gallery-target";
import { proposeNativeTableGalleryTarget, type NewNativeTableRequest } from "../src/app/builder/studio/_matrix/propose-native-table-gallery-target";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { apiPrefix } from "../src/shared/import-api";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { defaultMatrixPresentation } from "../src/shared/matrix-presentation";
import { itemsRoute, normalizeDocument } from "../src/shared/work-items";
import { nativeTableCopyFixture } from "./m17-native-table-copy-fixtures";

function makeSource(){
  const spec=nativeTableCopyFixture("share");
  return readMatrixFile(serializeMatrixFile({
    presetId:"custom-saved",rowIds:["matrix-raw-a","matrix-raw-b","matrix-raw-c"],columnIds:["matrix-part-a","matrix-part-b"],
    weights:[50,50],sortByWeighted:true,
    publicMeasurements:[{rowId:"matrix-raw-a",columnId:"matrix-part-a",dataset:"合成来源",datasetVersion:"v1",
      sourceUrl:"https://example.com/synthetic",handEdited:false}],
    artwork:{entries:[],logos:[]},appearance:defaultMatrixAppearance,presentation:defaultMatrixPresentation("table"),
    spec:{...spec,kind:"matrix"},
  }));
}

test("new ordinary target is a separate launcher; specialized restoration stays in its original dialog",()=>{
  const draft=makeSource(),origin={library:"synthetic-new-native-gallery",id:"matrix-test-origin",version:1};
  const view=renderToStaticMarkup(<>
    <MatrixGalleryCopyControl draft={draft} origin={origin} disabled={false} matches={()=>true}/>
    <NativeTableGalleryCreateControl origin={origin} disabled={false} matches={()=>true}/>
  </>);
  assert.match(view,/id="studio-matrix-copy-gallery"[^>]*>复制到图表库/);
  assert.match(view,/id="studio-native-table-new-chart"[^>]*>按原值新建图库图/);
  assert.ok(view.includes("复制为可编辑图表")&&view.includes("按原值新建独立图表"));
});

test("actual SQLite ordinary new-chart action requires source acknowledgement, stays on exact vN, and recovers lost PUT only by its chart receipt",async t=>{
  const tmp=mkdtempSync(join(tmpdir(),"m17-native-table-gallery-create-"));
  let store=new WorkStore(tmp);
  const build={version:"test",buildId:"new-native-table-gallery"};
  let api=createApi(build,store);
  const library=libraryIdentity(store).id,id="synthetic-ordinary-matrix-v2";
  const source=makeSource(),raw=normalizeDocument("matrix",serializeMatrixFile(source));
  store.save({id,baseVersion:0,operationId:"seed-ordinary-v2-matrix",body:{id,kind:"matrix",document:raw}});
  bindLibrary(library);
  const real=globalThis.fetch;
  t.after(()=>{globalThis.fetch=real;bindLibrary();store.close();rmSync(tmp,{recursive:true,force:true});});
  let loseWrite=true,loseDetails=0,targetId="";
  const writes:{id:string;operationId:string;document:string}[]=[];
  const receivedOps:string[]=[];
  globalThis.fetch=async(input,init)=>{
    const url=new URL(String(input),"http://127.0.0.1");
    assert.ok(url.pathname.startsWith(apiPrefix));
    url.pathname=url.pathname.slice(apiPrefix.length);
    const headers=new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"),library);
    if(init?.method==="PUT"){
      const packet=JSON.parse(String(init.body)) as {baseVersion:number;operationId:string;body:{id:string;kind:string;document:string}};
      assert.equal(packet.baseVersion,0);
      assert.equal(packet.body.kind,"chart");
      assert.deepEqual(Object.keys(packet.body).sort(),["document","id","kind"]);
      targetId=packet.body.id;
      writes.push({...packet.body,operationId:packet.operationId});
      const response=await api.request(url,init);
      if(loseWrite){loseWrite=false;assert.equal(response.status,200);loseDetails=2;throw Error("synthetic lost accepted PUT");}
      return response;
    }
    if(targetId&&url.pathname===itemsRoute+"/"+targetId&&loseDetails>0){
      loseDetails--;throw Error("synthetic lost checked GET");
    }
    if(url.pathname.endsWith("/receipt")){
      assert.equal(headers.get("X-WildBench-Receipt-Kind"),"chart");
      receivedOps.push(headers.get("X-WildBench-Operation")??"");
    }
    return api.request(url,init);
  };

  const current=()=>true, origin={library,id,version:1};
  const frozen=await captureNativeTableSource(origin,current);
  assert.equal(frozen.raw,raw);
  const request:NewNativeTableRequest={kind:"share",rows:[...source.rowIds!].reverse(),columns:[...source.columnIds!].reverse()};
  const planned=proposeNativeTableGalleryTarget(readMatrixFile(frozen.raw),request);
  assert.equal(planned.omittedCellSources,1);
  const confirmation:NewNativeTableConfirmation={source:frozen,request,expectedDocument:planned.document,
    omittedCellSources:1,acceptedNewChart:true,acceptedCellSourceOmission:true};
  await assert.rejects(prepareNativeTableGalleryCreate({...confirmation,acceptedNewChart:false},current),/明确确认/);
  await assert.rejects(prepareNativeTableGalleryCreate({...confirmation,acceptedCellSourceOmission:false},current),/逐格出处只留原表/);
  await assert.rejects(prepareNativeTableGalleryCreate({...confirmation,omittedCellSources:0},current),/预览不一致/);
  await assert.rejects(prepareNativeTableGalleryCreate({...confirmation,expectedDocument:planned.document+" "},current),/预览不一致/);
  assert.equal(writes.length,0);
  const attempt=await prepareNativeTableGalleryCreate(confirmation,current);
  await assert.rejects(attempt.verify(),NativeTableCreateUnconfirmed);
  assert.equal(writes.length,0);
  await assert.rejects(attempt.commit(),NativeTableCreateUnconfirmed);
  await assert.rejects(attempt.commit(),NativeTableCreateUnconfirmed);
  assert.equal(writes.length,1);
  assert.equal(writes[0].operationId,attempt.operationId);
  const receipt=await attempt.verify();
  assert.deepEqual(receipt,{id:attempt.id,version:1,omittedCellSources:1});
  assert.ok(receivedOps.includes(attempt.operationId));
  const saved=store.get(attempt.id)!;
  assert.equal(saved.body.document,planned.document);
  const chart=readChartDocument(String(saved.body.document));
  assert.equal(chart.spec.kind,"share");
  if(!("measures" in chart.spec))throw Error("unexpected fixture");
  assert.deepEqual(chart.spec.rows.map(row=>row.values),[[0,0],[null,8],[2,6]]);
  assert.equal(chart.spec.source,source.spec.source);
  for(const privateText of [source.rowIds![0],source.columnIds![0],"publicMeasurements","https://example.com/synthetic","原图谱系"]) {
    assert.ok(!String(saved.body.document).includes(privateText));
  }
  assert.equal(store.get(id)?.body.document,raw);

  const equivalent=await prepareNativeTableGalleryCreate({...confirmation,request:{...request,
    rows:[...request.rows].reverse(),columns:[...request.columns].reverse()}},current);
  assert.equal(equivalent.id,attempt.id);
  assert.deepEqual(await equivalent.commit(),receipt);
  assert.equal(writes.length,1);

  store.close();store=new WorkStore(tmp,{create:false});api=createApi(build,store);
  assert.equal(store.get(attempt.id)?.body.document,planned.document);
  assert.deepEqual(await equivalent.verify(),receipt);
  store.save({id:attempt.id,baseVersion:1,operationId:"peer-update-existing-target",
    body:{...saved.body,document:planned.document}});
  await assert.rejects((await prepareNativeTableGalleryCreate(confirmation,current)).commit(),NativeTableTargetMoved);
  assert.equal(writes.length,1);

  const category={kind:"category",rows:request.rows,columns:[source.columnIds![0]]} as const;
  const other=proposeNativeTableGalleryTarget(source,category);
  const racing=await prepareNativeTableGalleryCreate({...confirmation,request:category,expectedDocument:other.document},current);
  const next=structuredClone(source);next.spec.rows[0].values[0]=4;
  store.save({id,baseVersion:1,operationId:"peer-update-original-matrix",
    body:{id,kind:"matrix",document:normalizeDocument("matrix",serializeMatrixFile(next))}});
  await assert.rejects(racing.commit(),/已变化/);
  await assert.rejects(captureNativeTableSource(origin,current),/已变化/);
  assert.equal(writes.length,1);
  assert.equal(store.get(racing.id),null);
  assert.deepEqual(store.history(id).map(item=>item.version),[2,1]);
});
