import { readCalibrationChoice, type CalibrationChoice } from "../../../shared/charts/calibration-snapshot-source";
import { createCalibrationSnapshot, type CalibrationSnapshot } from "../../../shared/charts/calibration-snapshot";
import { calibrationGalleryTargetInput, calibrationGalleryTokens, calibrationSourceUtf8 } from "../../../shared/matrix-calibration-work";
import { calibrationWork } from "../studio/_matrix/studio-calibration-work";
import { WorkConflict } from "../studio/work-conflict";
import { observationCopy, type GallerySelection } from "./observation-copy";

export type GalleryCalibrationSelection = GallerySelection<CalibrationChoice>;
export class GalleryCalibrationUnconfirmed extends WorkConflict {}

export const { create: createGalleryCalibrationCopy, verify: verifyGalleryCalibrationCopy } =
  observationCopy<CalibrationSnapshot, CalibrationChoice>({
    work: calibrationWork,
    readChoice: readCalibrationChoice,
    sourceBytes: calibrationSourceUtf8,
    snapshot: createCalibrationSnapshot,
    targetInput: calibrationGalleryTargetInput,
    tokens: calibrationGalleryTokens,
    Unconfirmed: GalleryCalibrationUnconfirmed,
  });
