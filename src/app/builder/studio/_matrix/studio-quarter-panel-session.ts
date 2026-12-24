import type { QuarterSnapshot } from "../../../../shared/charts/quarter-snapshot";
import { quarterWork } from "./studio-quarter-work";
import { applyQuarterPanelEdits, QuarterPanelInputError, quarterPanelInput, type QuarterPanelField,
  type QuarterPanelEdit } from "./studio-quarter-panel-model";
import { useObservationPanel, type ObservationEditor } from "./use-observation-panel";

const editor: ObservationEditor<QuarterSnapshot, QuarterPanelEdit, QuarterPanelInputError> = {
  work: quarterWork,
  InputError: QuarterPanelInputError,
  apply: applyQuarterPanelEdits,
  prune(snapshot, rowId, draft) {
    const row = snapshot.observations.find(entry => entry.rowId === rowId);
    if (!row) return;
    const changes = { ...draft };
    for (const field of Object.keys(changes) as QuarterPanelField[]) {
      if (changes[field] === quarterPanelInput(row.current[field])) delete changes[field];
    }
    return changes;
  },
};

export function useQuarterPanelSession(library: string, id: string) {
  return useObservationPanel(library, id, editor);
}
