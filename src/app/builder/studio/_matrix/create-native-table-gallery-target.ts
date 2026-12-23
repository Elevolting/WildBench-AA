import { derivedMatrixGalleryNotice } from "../../../../shared/charts/matrix-chart-projection";
import { apiPrefix } from "../../../../shared/import-api";
import { readMatrixFile } from "../../../../shared/matrix-document";
import { itemsRoute, normalizeDocument, type Item } from "../../../../shared/work-items";
import { joinedDirectory } from "../../joined-item";
import { storageDigest } from "../../storage-receipts";
import { joinedHeaders } from "../../work-session-headers";
import { WorkConflict, workClient } from "../work-client";
import { chartReceipt, copyContext, type MatrixGalleryOrigin } from "./create-matrix-gallery-copy";
import { proposeNativeTableGalleryTarget, type NewNativeTableRequest } from "./propose-native-table-gallery-target";
import { activeLinkedWork, linkedAttempt, type LinkedAttempt } from "./studio-linked-work";

export type FrozenNativeTableSource = Readonly<MatrixGalleryOrigin & { raw:string }>;
export type NewNativeTableConfirmation = { source:FrozenNativeTableSource;request:NewNativeTableRequest;
  expectedDocument:string;omittedCellSources:number;acceptedNewChart:boolean;acceptedCellSourceOmission:boolean };
type Created = {id:string;version:1; omittedCellSources:number};
export class NativeTableCreateUnconfirmed extends WorkConflict {}
export class NativeTableTargetMoved extends WorkConflict {}

class NativeTableWriteRefused extends WorkConflict {}
async function submitOnce(item:Item, operationId:string, check:()=>void){
  check();
  const reply=await fetch(apiPrefix+itemsRoute+"/"+encodeURIComponent(item.id),{
    method:"PUT",headers:{...joinedHeaders(),"Content-Type":"application/json"},
    body:JSON.stringify({baseVersion:0,operationId,body:item.body}),cache:"no-store",signal:AbortSignal.timeout(8000),
  });
  if(reply.ok)return;
  const error=await reply.json().catch(()=>null);
  if(reply.status===403||error?.error==="LIBRARY_CHANGED")throw new NativeTableWriteRefused("原工作库未加入或已切换，未新建。");
  if([400,413,415,422].includes(reply.status))throw new NativeTableWriteRefused("新图原值或图型格式未通过核对，未新建。");
  // A conflict, unexpected response or lost receipt does not prove no commit.
  throw new Error("未收到本次新建的明确回执。");
}
const api={library:()=>joinedHeaders()["X-WildBench-Library"],list:joinedDirectory,read:workClient.read,
  digest:storageDigest,chartReceipt,submit:submitOnce};

export async function captureNativeTableSource(origin:MatrixGalleryOrigin,current:()=>boolean,
  server:Pick<typeof api,"library"|"list"|"read">=api):Promise<FrozenNativeTableSource>{
  const {check,isCurrent,changed}=copyContext(origin,current,server);
  const {id,version,library}=origin;
  check();
  if(activeLinkedWork(await server.list(),id,"matrix")?.version!==version)throw new WorkConflict(changed);
  check();
  const head=await server.read(id);
  check();
  if(!isCurrent(head,id,"matrix",version)||typeof head.body.document!=="string")throw new WorkConflict(changed);
  const raw=head.body.document;
  const draft=readMatrixFile(raw);
  const derived=derivedMatrixGalleryNotice(draft);
  if(derived)throw new WorkConflict(derived);
  if(draft.spec.kind!=="matrix"||draft.boxTransfer!==undefined||draft.intervalTransfer!==undefined) {
    throw new WorkConflict("这里只能从普通原值矩阵新建图表，不能代替受保护或原生恢复入口。");
  }
  if(activeLinkedWork(await server.list(),id,"matrix")?.version!==version)throw new WorkConflict(changed);
  check();
  return Object.freeze({library,id,version,raw});
}

/** This uses the original ordinary chart route, but unlike generic save the
 * closure can PUT no more than once. The output is always derived from the
 * confirmed vN bytes. The ordinary endpoint has no cross-work transaction
 * combining source checks with its target write; do not describe it as one. */
export async function prepareNativeTableGalleryCreate(confirmation:NewNativeTableConfirmation,current:()=>boolean,
  server:typeof api=api):Promise<LinkedAttempt<Created>&{id:string;operationId:string}>{
  const source={...confirmation.source}, {id,library,version,raw}=source;
  const {check,isCurrent,changed}=copyContext(source,current,server);
  const request={...confirmation.request,rows:[...confirmation.request.rows],columns:[...confirmation.request.columns]};
  check();
  if(confirmation.acceptedNewChart!==true)throw new WorkConflict("须明确确认从原值新建，而不是还原原图。");
  const output=proposeNativeTableGalleryTarget(readMatrixFile(raw),request);
  const document=normalizeDocument("chart",output.document);
  if(document!==output.document||confirmation.expectedDocument!==document||confirmation.omittedCellSources!==output.omittedCellSources){
    throw new WorkConflict("原值框选、图型或出处提示与预览不一致，未新建。");
  }
  if(output.omittedCellSources>0&&confirmation.acceptedCellSourceOmission!==true){
    throw new WorkConflict("须确认逐格出处只留原表；新图仅保留原整体出处。");
  }
  const digest=await server.digest(JSON.stringify(["studio-new-native-table-v1",library,id,version,raw,output.kind,
    output.sourceRowIds,output.sourceColumnIds,document]));
  check();
  if(!digest||!(/^[a-f0-9]{64}$/.test(digest)))throw new WorkConflict("无法确定本次新建的稳定记录，未发送。");
  const targetId="work-"+digest,operationId="matrix-new-native-table-"+digest;
  if(targetId===id)throw new WorkConflict("新目标不能与原矩阵相同。");
  const uncertain=()=>new NativeTableCreateUnconfirmed("新图回执尚未核实（记录 "+targetId.slice(-8)+"），只读核对，不会重发。");
  const moved=()=>new NativeTableTargetMoved("同一新图已存在，但不再是活动 v1；保留它，不另建也不覆盖。");
  async function verify():Promise<Created>{
    try{
      check();
      const before=await server.list();check();
      if(before.some(row=>row.id===targetId)&&activeLinkedWork(before,targetId,"chart")?.version!==1)throw moved();
      if(before.every(row=>row.id!==targetId))throw uncertain();
      const item=await server.read(targetId);check();
      if(!isCurrent(item,targetId,"chart",1)||item.body.document!==document||!await server.chartReceipt(targetId,operationId))throw uncertain();
      check();
      const after=await server.list();check();
      if(activeLinkedWork(after,targetId,"chart")?.version!==1)throw moved();
      return {id:targetId,version:1,omittedCellSources:output.omittedCellSources};
    }catch(error){if(error instanceof NativeTableTargetMoved)throw error;throw uncertain();}
  }
  return {id:targetId,operationId,...linkedAttempt(async()=>{
    check();
    const first=await server.list();check();
    if(first.some(row=>row.id===targetId))return verify();
    if(activeLinkedWork(first,id,"matrix")?.version!==version)throw new WorkConflict(changed);
    const live=await server.read(id);check();
    if(!isCurrent(live,id,"matrix",version)||live.body.document!==raw)throw new WorkConflict(changed);
    const latest=await server.list();check();
    if(latest.some(row=>row.id===targetId))return verify();
    if(activeLinkedWork(latest,id,"matrix")?.version!==version)throw new WorkConflict(changed);
    try{await server.submit({id:targetId,version:0,body:{id:targetId,kind:"chart",document}},operationId,check);}
    catch(error){if(error instanceof NativeTableWriteRefused)throw error;}
    return verify();
  },verify)};
}
