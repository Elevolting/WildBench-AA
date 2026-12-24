import { assertBenchmarkEditionMatrixUpdate, benchmarkEditionSourceUtf8, createBenchmarkEditionMatrixWork,
  readBenchmarkEditionMatrixWork, writeBenchmarkEditionMatrixWork, type BenchmarkEditionMatrixSelection }
  from "../../../shared/charts/benchmark-edition-matrix-work";
import { benchmarkEditionGalleryTargetInput, benchmarkEditionGalleryTokens } from "../../../shared/matrix-benchmark-edition-work";
import type { Item } from "../../../shared/work-items";
import { storageDigest } from "../storage-receipts";
import { proveStudioBenchmarkEditionHead, submitStudioBenchmarkEditionItem } from "../studio/_matrix/studio-benchmark-edition-work";
import { ProtectedMatrixSaveUnconfirmed, ProtectedMatrixWriteRefused } from "../studio/_matrix/studio-protected-matrix-transport";
import { WorkConflict } from "../studio/work-client";
import { galleryMatrixCopy, gallerySource, watchGallerySource, type GalleryCopy } from "./gallery-matrix-copy";

export type BenchmarkEditionCopyCapture = {
  library: string; item: Item; selection: BenchmarkEditionMatrixSelection;
};
export type BenchmarkEditionCopyReceipt = { id: string; version: number; preservedEdits: boolean };

export async function prepareGalleryBenchmarkEditionCopy(capture: BenchmarkEditionCopyCapture, stillCurrent: () => boolean):
  Promise<GalleryCopy<BenchmarkEditionCopyReceipt>> {
  const source = gallerySource(capture.library, capture.item);
  const { library, id: sourceId, version, raw } = source;
  const scope = watchGallerySource(source, stillCurrent, new WorkConflict("原库、原作品版本或完整指标对和原行框选已变化，请重新核对。"));
  const { editionOrdinals, metricOrdinals, rowOrdinals } = capture.selection;
  // Freeze all three selection axes before awaiting any digest or connector call.
  const selection: BenchmarkEditionMatrixSelection = { ...capture.selection, editionOrdinals: [...editionOrdinals],
    metricOrdinals: [...metricOrdinals], rowOrdinals: [...rowOrdinals] };
  benchmarkEditionSourceUtf8(raw);
  const rawSha256 = await storageDigest(raw);
  scope.check();
  if (!rawSha256) throw new WorkConflict("不能核对原版图的 UTF-8 字节。");
  const initial = createBenchmarkEditionMatrixWork(raw, { library, id: sourceId, version, rawSha256 }, selection);
  const document = writeBenchmarkEditionMatrixWork(initial);
  const { id, operationId } = benchmarkEditionGalleryTokens(await storageDigest(benchmarkEditionGalleryTargetInput(initial)));
  return galleryMatrixCopy(scope, {
    id, operationId, document,
    prove: proveStudioBenchmarkEditionHead,
    submit: submitStudioBenchmarkEditionItem,
    assertEdit: raw => assertBenchmarkEditionMatrixUpdate(initial, readBenchmarkEditionMatrixWork(raw)),
    Refused: ProtectedMatrixWriteRefused,
    unconfirmed: options => new ProtectedMatrixSaveUnconfirmed("未核实版本并排副本（记录 " + id.slice(-8) + "）。只核对原操作，不会另建。", options),
    receipt: version => ({ id, version, preservedEdits: version > 1 }),
  });
}
