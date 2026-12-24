import { pairedGallerySteps } from "../../../shared/charts/paired-gallery-copy-proof";
import { readProtectedPairedMatrix } from "../../../shared/charts/paired-matrix-copy";
import { assertPairedMatrixWorkUnchanged } from "../../../shared/matrix-paired-work";
import type { Item } from "../../../shared/work-items";
import { preparePairedPlan } from "../../../shared/charts/paired-plan";
import { PairedSaveUnconfirmed, PairedWriteRefused, proveStudioPairedHead, submitStudioPairedItem }
  from "../studio/_matrix/studio-paired-work";
import { galleryMatrixCopy, gallerySource, watchGallerySource, type GalleryCopy } from "./gallery-matrix-copy";

export interface GalleryPairedSelection { library: string; item: Item; originalIndices: readonly number[] }
type Target = { id: string; version: 1; headVersion: number };

export async function prepareGalleryPairedCopy(selection: GalleryPairedSelection, stillCurrent: () => boolean):
  Promise<GalleryCopy<Target>> {
  const source = gallerySource(selection.library, selection.item);
  const scope = watchGallerySource(source, stillCurrent, new PairedWriteRefused("原库、配对原图或原行框选已变化，请重开并核对。"));
  const { library, item, originalIndices } = selection;
  const steps = pairedGallerySteps(library, { ...item, body: { ...item.body }, library, trashed: false },
    { left: 0, right: 1 }, originalIndices);
  const { proof, write } = await preparePairedPlan(steps, scope.check);
  scope.check();
  const { id, operationId, body } = write;
  const original = readProtectedPairedMatrix(body.document);
  return galleryMatrixCopy<Target>(scope, {
    id, operationId, document: body.document,
    prove: proveStudioPairedHead,
    submit: (library, item, operation, current) => submitStudioPairedItem(library, item, operation, current, proof),
    assertEdit: raw => assertPairedMatrixWorkUnchanged(original, readProtectedPairedMatrix(raw)),
    Refused: PairedWriteRefused,
    unconfirmed(options) {
      if (!scope.current()) throw scope.changed;
      return new PairedSaveUnconfirmed("尚不能核实本次配对初建。只读核对，不会重新提交。", options);
    },
    receipt: headVersion => ({ id, version: 1, headVersion }),
  });
}
