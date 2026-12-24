import { StudioIntervalMatrixView } from "./studio-interval-matrix-view";
import { MatrixNativeEditor } from "./studio-matrix-native-source";
import type { MatrixEditorState } from "./matrix-editor-state";
import { editMatrixCell } from "../../../../shared/matrix-value-edit";

export function MatrixRawFields({ view }: { view: MatrixEditorState }) {
  const { session, blocked, intervalReceipt } = view;
  const { saved: { draft }, sessionKey, currentDraft, setError, commitDraft } = session;
  const disabled = blocked || !!intervalReceipt;
  function write(rowId: string, column: number, value: number | null) {
    if (disabled || currentDraft() !== draft) {
      setError("原记录或版本已变化，未写入，请刷新核对。");
      return;
    }
    const row = draft.rowIds?.indexOf(rowId) ?? -1;
    if (row < 0 || !draft.spec.measures[column] || (!draft.intervalTransfer && draft.spec.measures.length !== 1)) {
      setError("未核实原始行列，未写入。");
      return;
    }
    const next = editMatrixCell(draft, row, column, value);
    if (next === draft) return;
    void commitDraft(next.spec.kind === "cumulative" ? {
      ...next, spec: { ...next.spec, valuesEdited: true },
    } : next);
  }

  if (draft.intervalTransfer) return <StudioIntervalMatrixView key={sessionKey} draft={draft}
    editor={{ write: (row, id, value) => write(row, draft.columnIds?.indexOf(id) ?? -1, value), blocked: disabled }} />;
  return <MatrixNativeEditor key={sessionKey} draft={draft}
    write={(row, value) => write(row, 0, value)} blocked={disabled} />;
}
