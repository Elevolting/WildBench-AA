import { defaultTaskCostLabel } from "../../shared/ranking-measures";
import { useRef } from "react";
import type { StoredLeaderboard } from "./leaderboard-store";
import type { RankedModel } from "./model-ranking";
import { parseRankingInput, type RankingNumberField } from "./_leaderboards/ranking-input";
import { useRowDraft, useRowDraftStore } from "./_leaderboards/row-draft-store";
import styles from "./builder.module.css";

type NumberEdit = {
  boardId: string;
  rowId: string;
  field: RankingNumberField;
  costLabel: string | undefined;
  label: string;
  initial: number | null;
  commit: (value: number | null) => void;
};

type NumberDraft = NumberEdit & { text: string };

function DraftInput({ target, draft, inputId, ariaLabel, onChange, onDiscard, rowExists }: {
  target: NumberEdit;
  draft: NumberDraft | undefined;
  inputId: string;
  ariaLabel: string;
  onChange: (draft: NumberDraft) => void;
  onDiscard: () => void;
  rowExists: (boardId: string, rowId: string) => boolean;
}) {
  const focus = useRef<NumberEdit | null>(null);
  const parsed = draft && parseRankingInput(draft.field, draft.text, draft.costLabel);
  const error = parsed && "error" in parsed ? parsed.error : undefined;
  return <>
    <input type="text" id={inputId} inputMode="decimal" aria-label={ariaLabel}
      placeholder={target.field === "score" ? "0" : "留空"} value={draft?.text ?? target.initial ?? ""}
      aria-invalid={Boolean(error)} aria-describedby={draft ? `${inputId}-${error ? "error" : "hint"}` : undefined}
      onFocus={() => { focus.current = draft ?? target; }}
      onChange={event => onChange({ ...(draft ?? focus.current ?? target), text: event.currentTarget.value })}
      onBlur={() => {
        const focused = focus.current;
        focus.current = null;
        if (!focused || !draft || !parsed || "error" in parsed || !rowExists(draft.boardId, draft.rowId)) return;
        if (parsed.value !== draft.initial) draft.commit(parsed.value);
        onDiscard();
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape" && draft) {
          event.preventDefault();
          event.stopPropagation();
          focus.current = null;
          onDiscard();
          event.currentTarget.blur();
        }
      }}
    />
    {error && <small id={`${inputId}-error`} className={styles.error}>{error} 请修正或按 Esc 取消。</small>}
    {draft && !error && <small id={`${inputId}-hint`}>待提交 · Enter 保存，Esc 取消</small>}
  </>;
}

export function useRankingNumberDrafts() {
  return useRowDraftStore<NumberDraft>();
}

export function invalidNumberFor(drafts: ReadonlyMap<string, NumberDraft>, boardId: string) {
  return [...drafts.values()].find(draft => draft.boardId === boardId &&
    "error" in parseRankingInput(draft.field, draft.text, draft.costLabel));
}

export function RankingNumberInput({ board, row, field, inputId, ariaLabel, editor, onCommit, rowExists }: {
  board: StoredLeaderboard;
  row: RankedModel;
  field: RankingNumberField;
  inputId: string;
  ariaLabel: string;
  editor: ReturnType<typeof useRankingNumberDrafts>;
  onCommit: (rowId: string, field: RankingNumberField, value: number | null) => void;
  rowExists: (boardId: string, rowId: string) => boolean;
}) {
  const rowId = row.rowId;
  const key = JSON.stringify([board.id, rowId, field]);
  const draft = useRowDraft(editor, key);
  if (!rowId) return <input id={inputId} aria-label={ariaLabel} disabled value={row[field] ?? ""} readOnly />;
  const label = `「${board.dataset.title}」${row.name}的${field === "score" ? "分数" : board.dataset.costLabel?.trim() || defaultTaskCostLabel}`;
  const target: NumberEdit = {
    boardId: board.id, rowId, field, costLabel: board.dataset.costLabel, label, initial: row[field],
    commit: value => onCommit(rowId, field, value),
  };
  return <DraftInput key={key} target={target} draft={draft} inputId={inputId} ariaLabel={ariaLabel}
    onChange={draft => editor.update(key, draft)} onDiscard={() => editor.discard(key)} rowExists={rowExists} />;
}
