import { assertLinkedMatrixWorkSourceUnchanged, linkedGalleryTargetInput, linkedGalleryTokens, makeLinkedMatrixWorkDocument,
  readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument } from "../../../shared/matrix-linked-work";
import type { Item } from "../../../shared/work-items";
import { storageDigest } from "../storage-receipts";
import { LinkedSaveUnconfirmed, LinkedWriteRefused, proveStudioLinkedHead, submitStudioLinkedItem }
  from "../studio/_matrix/studio-linked-work";
import { WorkConflict } from "../studio/work-client";
import { galleryMatrixCopy, gallerySource, watchGallerySource, type CopyReceipt, type GalleryCopy } from "./gallery-matrix-copy";

export interface GalleryLinkedSelection {
  library: string;
  item: Item;
  originalIndices: readonly number[];
}

export async function prepareGalleryLinkedCopy(selection: GalleryLinkedSelection, stillCurrent: () => boolean):
  Promise<GalleryCopy<CopyReceipt>> {
  const source = gallerySource(selection.library, selection.item);
  const scope = watchGallerySource(source, stillCurrent, new WorkConflict("原工作库、档位图或已选择的整组记录已变化，请重开并核对。"));
  const linked = await makeLinkedMatrixWorkDocument(source, Array.from(selection.originalIndices));
  scope.check();
  const document = writeLinkedMatrixWorkDocument(linked);
  const hash = await storageDigest(linkedGalleryTargetInput(linked));
  if (!hash) throw new WorkConflict("无法核对独立档位副本标识。");
  const { id, operationId } = linkedGalleryTokens(hash);
  return galleryMatrixCopy(scope, {
    id, operationId, document,
    prove: proveStudioLinkedHead,
    submit: submitStudioLinkedItem,
    assertEdit: raw => assertLinkedMatrixWorkSourceUnchanged(linked, readLinkedMatrixWorkDocument(raw)),
    Refused: LinkedWriteRefused,
    unconfirmed(options) {
      if (!scope.current()) throw scope.changed;
      return new LinkedSaveUnconfirmed("未能核实档位副本（记录 " + id.slice(-8) + "）。请从原库只读核对，不会另建。", options);
    },
    receipt: version => ({ id, version }),
  });
}
