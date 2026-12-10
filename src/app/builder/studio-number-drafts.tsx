import { useEffect, useRef, useState } from "react";
import type { StoredLeaderboard } from "./leaderboard-store";
import type { RankedModel } from "./model-ranking";
import styles from "./builder.module.css";

export type RankingNumberField = "score" | "cost";

type NumberEdit = {
  boardId: string;
  rowId: string;
  field: RankingNumberField;
  label: string;
  initial: number | null;
  commit: (value: number | null) => void;
};

type NumberDraft = NumberEdit & { text: string };

function parseDraft(field: RankingNumberField, text: string): { value: number | null } | { error: string } {
  const normalized = text.trim().replace(/^[$¥]/, "").replace(/[% ,]/g, "");
  if (!normalized) {
    if (field === "cost" && !text.trim()) return { value: null };
    return { error: field === "score" ? "请填写有效分数。" : "请填写有效成本，或留空。" };
  }
  const value = Number(normalized);
  const min = field === "cost" ? 1e-6 : -1e9;
  if (!Number.isFinite(value) || (value !== 0 && value < min) || value > 1e9) {
    return { error: field === "cost" ? "成本可填 0，或 0.000001 到 10 亿之间的数字。" : "分数须为 −10 亿到 10 亿之间的数字。" };
  }
  return { value };
}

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
  const parsed = draft && parseDraft(draft.field, draft.text);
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
        if (event.key === "Escape") {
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

export function useRankingNumberDrafts(boards: StoredLeaderboard[]) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, NumberDraft>>(() => new Map());
  const dirty = drafts.size > 0;
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function discard(key: string) {
    setDrafts(previous => {
      const next = new Map(previous);
      next.delete(key);
      return next;
    });
  }

  function update(key: string, draft: NumberDraft) {
    setDrafts(previous => new Map(previous).set(key, draft));
  }

  const removed = [...drafts].filter(([, draft]) =>
    !boards.some(board => board.id === draft.boardId && board.dataset.models.some(row => row.rowId === draft.rowId)));
  function invalidFor(boardId: string) {
    return [...drafts.values()].find(draft => draft.boardId === boardId && "error" in parseDraft(draft.field, draft.text));
  }
  return { drafts, update, removed, invalidFor, discard };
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
  if (!rowId) return <input id={inputId} aria-label={ariaLabel} disabled value={row[field] ?? ""} readOnly />;
  const key = JSON.stringify([board.id, rowId, field]);
  const label = `「${board.dataset.title}」${row.name}的${field === "score" ? "分数" : "成本"}`;
  const target: NumberEdit = { boardId: board.id, rowId, field, label, initial: row[field], commit: value => onCommit(rowId, field, value) };
  return <DraftInput key={key} target={target} draft={editor.drafts.get(key)} inputId={inputId} ariaLabel={ariaLabel}
    onChange={draft => editor.update(key, draft)} onDiscard={() => editor.discard(key)} rowExists={rowExists} />;
}
