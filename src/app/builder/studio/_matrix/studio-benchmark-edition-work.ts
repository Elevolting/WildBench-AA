import { assertBenchmarkEditionMatrixUpdate, readBenchmarkEditionMatrixWork, writeBenchmarkEditionMatrixWork }
  from "../../../../shared/charts/benchmark-edition-matrix-work";
import { benchmarkEditionGalleryOperationPrefix, benchmarkEditionGalleryWorkPrefix, benchmarkEditionMatrixWorkMode }
  from "../../../../shared/matrix-benchmark-edition-work";
import { createProtectedMatrixTransport, ProtectedMatrixSaveUnconfirmed, ProtectedMatrixWriteRefused } from "./studio-protected-matrix-transport";

const lane = createProtectedMatrixTransport({
  Refused: ProtectedMatrixWriteRefused,
  Unconfirmed: ProtectedMatrixSaveUnconfirmed,
  conflictMessage: "原图、原始绑定或框选已变化，没有写入，请重新核对。",
  mode: benchmarkEditionMatrixWorkMode,
  idPrefix: benchmarkEditionGalleryWorkPrefix,
  creationPrefix: benchmarkEditionGalleryOperationPrefix,
  conflictCode: "BENCHMARK_EDITION_MATRIX_SOURCE_CONFLICT",
  label: "版本并排",
  read: readBenchmarkEditionMatrixWork,
  write: writeBenchmarkEditionMatrixWork,
  libraryOf: work => work.source.library,
  assertEdit: assertBenchmarkEditionMatrixUpdate,
});

export const proveStudioBenchmarkEditionHead = lane.prove;
export const readStudioBenchmarkEditionItem = lane.read;
export const submitStudioBenchmarkEditionItem = lane.submit;
export const benchmarkEditionEditOperation = lane.editOperation;
export const prepareStudioBenchmarkEditionSave = lane.prepareSave;
