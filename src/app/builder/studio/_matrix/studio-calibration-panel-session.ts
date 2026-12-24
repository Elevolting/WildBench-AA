import type { CalibrationSnapshot } from "../../../../shared/charts/calibration-snapshot";
import { calibrationWork } from "./studio-calibration-work";
import { applyCalibrationPanelEdits, CalibrationPanelInputError, calibrationResult,
  type CalibrationPanelEdit } from "./studio-calibration-panel-model";
import { useObservationPanel, type ObservationEditor } from "./use-observation-panel";

const editor: ObservationEditor<CalibrationSnapshot, CalibrationPanelEdit, CalibrationPanelInputError> = {
  work: calibrationWork,
  InputError: CalibrationPanelInputError,
  apply: applyCalibrationPanelEdits,
  prune(snapshot, rowId, draft) {
    const row = snapshot.observations.find(entry => entry.rowId === rowId);
    if (!row) return;
    const changes = { ...draft };
    if (changes.confidence === String(row.current.confidence)) delete changes.confidence;
    if (changes.result === calibrationResult(row.current.correct)) delete changes.result;
    return changes;
  },
};

export function useCalibrationPanelSession(library: string, id: string) {
  return useObservationPanel(library, id, editor);
}
