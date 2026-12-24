import { assertQuarterSnapshotUpdate, serializeQuarterSnapshot,
  type QuarterSnapshot } from "../../../../shared/charts/quarter-snapshot";
import { quarterMatrixWorkMode, readQuarterMatrixWorkDocument } from "../../../../shared/matrix-quarter-work";
import { WorkConflict } from "../work-conflict";
import { observationWork } from "./observation-work";

export class QuarterWriteRefused extends WorkConflict {}
export class QuarterSaveUnconfirmed extends WorkConflict {}

export const quarterWork = observationWork<QuarterSnapshot>({
  name: "quarter",
  label: "季度",
  selection: "完整组选取",
  mode: quarterMatrixWorkMode,
  parse: readQuarterMatrixWorkDocument,
  serialize: serializeQuarterSnapshot,
  assertUpdate: assertQuarterSnapshotUpdate,
  Refused: QuarterWriteRefused,
  Unconfirmed: QuarterSaveUnconfirmed,
});

export const {
  read: readStudioQuarterItem, receipt: studioQuarterReceipt, submit: submitStudioQuarterItem,
  save: saveStudioQuarterItem, verify: verifyStudioQuarterSave,
} = quarterWork;
