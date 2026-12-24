import { useCallback } from "react";
import { RANKING_TEXT_LIMITS } from "../../../shared/ranking";
import { useRowDraft, useRowDraftStore } from "./row-draft-store";
import { formatModelLabel, MODEL_LABEL_MAX_LENGTH, splitModelLabel } from "../../../shared/catalog/model-label";

export type RowTextField = "name" | "provider";

interface LabelDraft {
  boardId: string;
  rowId: string;
  original: string;
  field: RowTextField;
  text: string;
}

function keyOf(boardId: string, rowId: string, field: RowTextField) {
  return JSON.stringify([boardId, rowId, field]);
}

function conflictIssue(original: string, current: string, next: string) {
  return current !== original && current !== next ? `此行已改为「${current}」。按 Esc 可恢复最新值。` : "";
}

export function providerIssue(text: string, original: string, current: string) {
  const value = text.trim();
  if (!value) return "请填写厂商名称。";
  if (value.length > RANKING_TEXT_LIMITS.provider) return `厂商名称最多 ${RANKING_TEXT_LIMITS.provider} 个字符。`;
  return conflictIssue(original, current, value);
}

export function labelIssue(name: string, effort: string, original: string, current: string): string {
  if (!name.trim()) return "请填写模型名称。";
  const next = formatModelLabel(name.trim(), effort, original);
  if (next.length > MODEL_LABEL_MAX_LENGTH) return `模型名称和档位合计最多 ${MODEL_LABEL_MAX_LENGTH} 个字符。`;
  return conflictIssue(original, current, next);
}

export function useModelLabelDrafts(boardId: string) {
  const drafts = useRowDraftStore<LabelDraft>();

  function field(rowId: string | undefined, value: string) {
    if (!rowId) throw new Error("模型行缺少行 ID，无法编辑名称。");
    return { drafts, boardId, rowId, value };
  }

  const cancel = useCallback((rowId: string, field: RowTextField) => {
    drafts.discard(keyOf(boardId, rowId, field));
  }, [boardId, drafts]);

  function invalidFor(rows: readonly { rowId?: string; name: string; provider: string }[]) {
    for (const draft of drafts.snapshot().values()) {
      if (draft.boardId !== boardId) continue;
      const index = rows.findIndex(row => row.rowId === draft.rowId);
      if (index < 0) continue;
      const error = draft.field === "name"
        ? labelIssue(draft.text, splitModelLabel(draft.original).effort, draft.original, rows[index].name)
        : providerIssue(draft.text, draft.original, rows[index].provider);
      if (error) return { index, error, draft };
    }
  }

  return { drafts, field, invalidFor, cancel };
}

export type LabelField = ReturnType<ReturnType<typeof useModelLabelDrafts>["field"]>;

export function useLabelField({ drafts, boardId, rowId, value }: LabelField, field: RowTextField) {
  const key = keyOf(boardId, rowId, field);
  const draft = useRowDraft(drafts, key);
  const original = draft?.original ?? value;
  const discard = () => drafts.discard(key);

  function change(text: string) {
    const current = field === "name" ? splitModelLabel(value).name : value;
    if (text === current) discard();
    else drafts.update(key, { boardId, rowId, original, field, text });
  }

  return { value, draft, original, change, discard };
}
