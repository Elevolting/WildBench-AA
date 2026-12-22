import { assertBenchmarkEditionMatrixUpdate, readBenchmarkEditionMatrixWork, writeBenchmarkEditionMatrixWork }
  from "../../../../shared/charts/benchmark-edition-matrix-work";
import { benchmarkEditionGalleryOperationPrefix, benchmarkEditionGalleryWorkPrefix, benchmarkEditionMatrixWorkMode }
  from "../../../../shared/matrix-benchmark-edition-work";
import { createProtectedMatrixTransport } from "./studio-protected-matrix-transport";

const lane = createProtectedMatrixTransport({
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
