import { rawMetricMatrixOperationPrefix, rawMetricMatrixWorkMode, rawMetricMatrixWorkPrefix } from "../../../../shared/matrix-raw-metric-work";
import { assertRawMetricMatrixWorkUnchanged, readRawMetricMatrixWorkDocument, writeRawMetricMatrixWorkDocument }
  from "../../../../shared/charts/raw-metric-matrix-work";
import { createProtectedMatrixTransport, ProtectedMatrixSaveUnconfirmed, ProtectedMatrixWriteRefused }
  from "./studio-protected-matrix-transport";

export class RawMetricWriteRefused extends ProtectedMatrixWriteRefused {}
export class RawMetricSaveUnconfirmed extends ProtectedMatrixSaveUnconfirmed {}

const rawMetric = createProtectedMatrixTransport({
  mode: rawMetricMatrixWorkMode,
  idPrefix: rawMetricMatrixWorkPrefix,
  creationPrefix: rawMetricMatrixOperationPrefix,
  label: "私有原值",
  conflictCode: "RAW_METRIC_MATRIX_SOURCE_CONFLICT",
  conflictMessage: "原图、原始行列或所选原值已变化，未写入。",
  Refused: RawMetricWriteRefused,
  Unconfirmed: RawMetricSaveUnconfirmed,
  read: readRawMetricMatrixWorkDocument,
  write: writeRawMetricMatrixWorkDocument,
  libraryOf: work => work.source.library,
  assertEdit: assertRawMetricMatrixWorkUnchanged,
  editIdentity: { prefix: "studio-raw-metric-edit-", fields: ["studio-raw-metric-edit-v1"] },
});

export const proveStudioRawMetricHead = rawMetric.prove;
export const readStudioRawMetricItem = rawMetric.read;
export const submitStudioRawMetricItem = rawMetric.submit;
export const rawMetricEditOperation = rawMetric.editOperation;
export const prepareStudioRawMetricSave = rawMetric.prepareSave;
