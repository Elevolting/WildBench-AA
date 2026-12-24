import { assertCalibrationSnapshotUpdate, serializeCalibrationSnapshot,
  type CalibrationSnapshot } from "../../../../shared/charts/calibration-snapshot";
import { calibrationMatrixWorkMode, readCalibrationMatrixWorkDocument } from "../../../../shared/matrix-calibration-work";
import { WorkConflict } from "../work-conflict";
import { observationWork } from "./observation-work";

export class CalibrationWriteRefused extends WorkConflict {}
export class CalibrationSaveUnconfirmed extends WorkConflict {}

export const calibrationWork = observationWork<CalibrationSnapshot>({
  name: "calibration",
  label: "校准",
  selection: "完整队列",
  mode: calibrationMatrixWorkMode,
  parse: readCalibrationMatrixWorkDocument,
  serialize: serializeCalibrationSnapshot,
  assertUpdate: assertCalibrationSnapshotUpdate,
  Refused: CalibrationWriteRefused,
  Unconfirmed: CalibrationSaveUnconfirmed,
});

export const {
  read: readStudioCalibrationItem, receipt: studioCalibrationReceipt, submit: submitStudioCalibrationItem,
  save: saveStudioCalibrationItem, verify: verifyStudioCalibrationSave,
} = calibrationWork;
