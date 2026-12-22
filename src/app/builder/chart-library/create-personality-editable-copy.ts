import { assertPersonalityRawBindingsUnchanged, makePersonalityRawMatrixWork, readPersonalityRawMatrixWork,
  writePersonalityRawMatrixWork } from "../../../shared/charts/personality-raw-matrix-work";
import { personalityGalleryTargetInput, personalityGalleryTokens } from "../../../shared/matrix-personality-work";
import type { preparePersonalityCopyConfirmation } from "../personality-raw-matrix-browser-model";
import { samePersonalitySource } from "../personality-raw-matrix-browser-model";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { activeLinkedWork, linkedAttempt, type LinkedAttempt } from "../studio/_matrix/studio-linked-work";
import { proveStudioPersonalityHead, submitStudioPersonalityItem } from "../studio/_matrix/studio-personality-matrix-work";
import { ProtectedMatrixSaveUnconfirmed, ProtectedMatrixWriteRefused } from "../studio/_matrix/studio-protected-matrix-transport";
import { WorkConflict, workClient } from "../studio/work-client";
import { joinedHeaders } from "../work-session-headers";

type Confirmation = Awaited<ReturnType<typeof preparePersonalityCopyConfirmation>>;
type Created = { id: string; version: number };

/** Ordinary entry owner retains a stable same-source lease. Transactional
 * source proof is still checked by the server for the first write. */
export async function prepareGalleryPersonalityCopy(confirmation: Confirmation, stillCurrent: () => boolean):
  Promise<LinkedAttempt<Created> & { id: string; operationId: string }> {
  const origin = {...confirmation.original}, {library,id: sourceId,version: sourceVersion}=origin;
  const changed = "原库、原图版本或本次原模型确认已切换，请重新核对。";
  const current=()=>joinedHeaders()["X-WildBench-Library"]===library&&stillCurrent();
  const check=()=>{if(!current())throw new WorkConflict(changed);};
  check();
  const planned=await makePersonalityRawMatrixWork(origin,{...confirmation.choice});
  check();
  const document=writePersonalityRawMatrixWork(planned);
  if(document!==confirmation.privateWire||planned.draft.spec.kind!==confirmation.kind) {
    throw new WorkConflict("完整原池或选定原模型与确认正文不一致，未写入。");
  }
  const digest=await storageDigest(personalityGalleryTargetInput(planned));
  check();
  if(!digest)throw new WorkConflict("不能确认独立人格作品标识，未写入。");
  const {id,operationId}=personalityGalleryTokens(digest);
  if(id===sourceId)throw new WorkConflict("不能覆盖原图。");
  async function verify(): Promise<Created> {
    try {
      const head=await proveStudioPersonalityHead(library,id,current,item=>{
        if(item.version===1)return item.body.document===document;
        assertPersonalityRawBindingsUnchanged(planned,readPersonalityRawMatrixWork(item.body.document));
        return true;
      },{acceptedVersion:1,operationId});
      return {id,version:head.version};
    } catch(cause) {
      throw new ProtectedMatrixSaveUnconfirmed("副本尚未核实（记录 "+id.slice(-8)+"）；只核对，不另建。",{cause});
    }
  }
  return {id,operationId,...linkedAttempt(async()=>{
    check();
    const before=await joinedDirectory();
    check();
    if(before.some(row=>row.id===id))return verify();
    if(activeLinkedWork(before,sourceId,"chart")?.version!==sourceVersion)throw new WorkConflict(changed);
    const raw=await workClient.read(sourceId);
    check();
    if(!raw||!samePersonalitySource(origin,library,raw))throw new WorkConflict(changed);
    const latest=await joinedDirectory();
    check();
    if(latest.some(row=>row.id===id))return verify();
    if(activeLinkedWork(latest,sourceId,"chart")?.version!==sourceVersion)throw new WorkConflict(changed);
    try {await submitStudioPersonalityItem(library,{id,version:0,body:{id,kind:"matrix",document}},operationId,current);}
    catch(error){if(current()&&error instanceof ProtectedMatrixWriteRefused)throw error;}
    return verify();
  },verify)};
}
