import { singleWrite, type WorkAttempt } from "../../work-attempt";
import { assertPersonalityRawBindingsUnchanged, assertPersonalityRawUpdate, readPersonalityRawMatrixWork,
  writePersonalityRawMatrixWork } from "../../../../shared/charts/personality-raw-matrix-work";
import { apiPrefix } from "../../../../shared/import-api";
import { intervalMatrixWorkHeader } from "../../../../shared/matrix-interval-work";
import { personalityGalleryOperationPrefix, personalityGalleryWorkPrefix, personalityMatrixWorkMode }
  from "../../../../shared/matrix-personality-work";
import { itemsRoute, type Item } from "../../../../shared/work-items";
import { joinedHeaders } from "../../work-session-headers";
import { storageDigest } from "../../storage-receipts";
import { WorkConflict } from "../work-client";
import { createProtectedMatrixTransport, ProtectedMatrixSaveUnconfirmed, ProtectedMatrixWriteRefused } from "./studio-protected-matrix-transport";

const transport = createProtectedMatrixTransport({
  Refused: ProtectedMatrixWriteRefused,
  Unconfirmed: ProtectedMatrixSaveUnconfirmed,
  conflictMessage: "原图、原始绑定或框选已变化，没有写入，请重新核对。",
  mode: personalityMatrixWorkMode, idPrefix: personalityGalleryWorkPrefix, creationPrefix: personalityGalleryOperationPrefix,
  conflictCode: "PERSONALITY_MATRIX_SOURCE_CONFLICT", label: "人格原值", read: readPersonalityRawMatrixWork,
  write: writePersonalityRawMatrixWork, libraryOf: work => work.source.library, assertEdit: assertPersonalityRawUpdate,
});
export const proveStudioPersonalityHead = transport.prove;
export const readStudioPersonalityItem = transport.read;
export const submitStudioPersonalityItem = transport.submit;
export const personalityEditOperation = transport.editOperation;
export const prepareStudioPersonalitySave = transport.prepareSave;

/** The ordinary edit endpoint cannot clear a prior edit marker. Only this
 * separate authentic historical revision path may do so. Repeated clicks or
 * lost acknowledgements use read + operation receipt, not another POST. */
export async function prepareStudioPersonalityUndo(library: string, base: Item, historical: Item, current: () => boolean):
  Promise<WorkAttempt<Item>> {
  const id = base.id, baseVersion = base.version, prior = historical.version;
  if (base.body.id !== id || historical.id !== id || historical.body.id !== id ||
      base.body.kind !== "matrix" || historical.body.kind !== "matrix" ||
      !Number.isSafeInteger(baseVersion) || baseVersion >= Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(prior) || prior < 1 || prior >= baseVersion) throw new WorkConflict("不能核对要撤销的原历史版本。");
  const before = base.body.document, expected = historical.body.document;
  const a = readPersonalityRawMatrixWork(before), b = readPersonalityRawMatrixWork(expected);
  if (a.source.library !== library || b.source.library !== library) throw new WorkConflict("只能撤销原库中的活动作品。");
  assertPersonalityRawBindingsUnchanged(a,b);
  function check() {
    if (!current() || joinedHeaders()["X-WildBench-Library"] !== library) throw new WorkConflict("原库或活动作品已切换。");
  }
  check();
  const digest = await storageDigest(JSON.stringify(["studio-personality-undo-v1", library, id, baseVersion, prior, expected]));
  check();
  if (!digest) throw new WorkConflict("无法核对历史恢复的稳定操作标识。");
  const operationId = "studio-personality-undo-" + digest, nextVersion = baseVersion + 1;
  function matches(item: Item, version: number, wire: string) {
    return item.version === version && item.body.document === wire;
  }
  async function verify(): Promise<Item> {
    try {
      return await proveStudioPersonalityHead(library,id,current,item=>matches(item,nextVersion,expected),
        {acceptedVersion:nextVersion,operationId});
    } catch (cause) {
      check();
      throw new ProtectedMatrixSaveUnconfirmed("历史恢复未能确认，只核对本次回执，不再发送恢复。",{cause});
    }
  }
  return singleWrite(async () => {
    const head = await readStudioPersonalityItem(library,id,current);
    if (matches(head,nextVersion,expected)) return verify();
    if (!matches(head,baseVersion,before)) throw new WorkConflict("活动作品已变化，未恢复历史。");
    check();
    try {
      const response = await fetch(apiPrefix+itemsRoute+"/"+encodeURIComponent(id)+"/recover",{
        method:"POST",headers:{...joinedHeaders(),"Content-Type":"application/json",[intervalMatrixWorkHeader]:personalityMatrixWorkMode},
        cache:"no-store",signal:AbortSignal.timeout(8000),
        body:JSON.stringify({baseVersion,targetVersion:prior,operationId}),
      });
      check();
      if (!response.ok) {
        const error = await response.json().catch(()=>null);
        check();
        if (response.status===403 || error?.error==="LIBRARY_CHANGED" || error?.error==="PERSONALITY_MATRIX_SOURCE_CONFLICT" ||
            [400,413,415,422].includes(response.status)) {
          throw new ProtectedMatrixWriteRefused("原库、历史身份或作品权限已变化，未恢复。");
        }
      }
    } catch (failure) {
      check();
      if (failure instanceof ProtectedMatrixWriteRefused) throw failure;
    }
    return verify();
  },verify);
}
