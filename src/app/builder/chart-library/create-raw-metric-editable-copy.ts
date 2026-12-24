import { assertRawMetricMatrixWorkUnchanged, makeRawMetricMatrixWorkDocument, readRawMetricMatrixWorkDocument,
  writeRawMetricMatrixWorkDocument } from "../../../shared/charts/raw-metric-matrix-work";
import { rawMetricMatrixTargetInput, rawMetricMatrixTokens } from "../../../shared/matrix-raw-metric-work";
import type { RawMetricCopyConfirmation } from "../raw-metric-matrix-browser-model";
import { storageDigest } from "../storage-receipts";
import { proveStudioRawMetricHead, RawMetricSaveUnconfirmed, RawMetricWriteRefused, submitStudioRawMetricItem }
  from "../studio/_matrix/studio-raw-metric-work";
import { WorkConflict } from "../studio/work-client";
import { galleryMatrixCopy, gallerySource, watchGallerySource, type CopyReceipt, type GalleryCopy } from "./gallery-matrix-copy";

export async function prepareGalleryRawMetricCopy(confirmation: RawMetricCopyConfirmation, stillCurrent: () => boolean):
  Promise<GalleryCopy<CopyReceipt>> {
  const { kind, library, item, privateWire } = confirmation;
  const source = gallerySource(library, item);
  const scope = watchGallerySource(source, stillCurrent, new WorkConflict("原工作库、图表版本或本次所选原值已变化，请重新打开核对。"));
  const planned = await makeRawMetricMatrixWorkDocument(kind, source, Array.from(confirmation.originalIndices));
  scope.check();
  const document = writeRawMetricMatrixWorkDocument(planned);
  if (document !== privateWire) throw new WorkConflict("确认的私有原值正文与源图或稳定框选不同，未写入。");
  const digest = await storageDigest(rawMetricMatrixTargetInput(planned));
  if (!digest) throw new WorkConflict("不能取得独立原值作品标识。");
  const { id, operationId } = rawMetricMatrixTokens(digest);
  return galleryMatrixCopy(scope, {
    id, operationId, document,
    prove: proveStudioRawMetricHead,
    submit: submitStudioRawMetricItem,
    assertEdit: raw => assertRawMetricMatrixWorkUnchanged(planned, readRawMetricMatrixWorkDocument(raw)),
    Refused: RawMetricWriteRefused,
    unconfirmed: options => new RawMetricSaveUnconfirmed("原值副本尚未核实（记录 " + id.slice(-8) + "），只读核对，不会另建。", options),
    receipt: version => ({ id, version }),
  });
}
