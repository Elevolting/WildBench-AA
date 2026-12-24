import { assertPersonalityRawBindingsUnchanged, makePersonalityRawMatrixWork, readPersonalityRawMatrixWork,
  writePersonalityRawMatrixWork } from "../../../shared/charts/personality-raw-matrix-work";
import { personalityGalleryTargetInput, personalityGalleryTokens } from "../../../shared/matrix-personality-work";
import type { preparePersonalityCopyConfirmation } from "../personality-raw-matrix-browser-model";
import { storageDigest } from "../storage-receipts";
import { proveStudioPersonalityHead, submitStudioPersonalityItem } from "../studio/_matrix/studio-personality-matrix-work";
import { ProtectedMatrixSaveUnconfirmed, ProtectedMatrixWriteRefused } from "../studio/_matrix/studio-protected-matrix-transport";
import { WorkConflict } from "../studio/work-client";
import { galleryMatrixCopy, watchGallerySource, type CopyReceipt, type GalleryCopy } from "./gallery-matrix-copy";

type Confirmation = Awaited<ReturnType<typeof preparePersonalityCopyConfirmation>>;

export async function prepareGalleryPersonalityCopy(confirmation: Confirmation, stillCurrent: () => boolean):
  Promise<GalleryCopy<CopyReceipt>> {
  const { original, choice, privateWire, kind } = confirmation;
  const source = { ...original };
  const scope = watchGallerySource(source, stillCurrent, new WorkConflict("原库、原图版本或本次原模型确认已切换，请重新核对。"));
  const planned = await makePersonalityRawMatrixWork(source, { ...choice });
  scope.check();
  const document = writePersonalityRawMatrixWork(planned);
  if (document !== privateWire || planned.draft.spec.kind !== kind) {
    throw new WorkConflict("完整原池或选定原模型与确认正文不一致，未写入。");
  }
  const digest = await storageDigest(personalityGalleryTargetInput(planned));
  if (!digest) throw new WorkConflict("不能确认独立人格作品标识，未写入。");
  const { id, operationId } = personalityGalleryTokens(digest);
  return galleryMatrixCopy(scope, {
    id, operationId, document,
    prove: proveStudioPersonalityHead,
    submit: submitStudioPersonalityItem,
    assertEdit: raw => assertPersonalityRawBindingsUnchanged(planned, readPersonalityRawMatrixWork(raw)),
    Refused: ProtectedMatrixWriteRefused,
    unconfirmed: options => new ProtectedMatrixSaveUnconfirmed("副本尚未核实（记录 " + id.slice(-8) + "），只核对，不另建。", options),
    receipt: version => ({ id, version }),
  });
}
