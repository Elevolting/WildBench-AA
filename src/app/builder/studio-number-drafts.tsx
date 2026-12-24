import { defaultTaskCostLabel } from "../../shared/ranking-measures";
import { useRef, useState } from "react";
import type { StoredLeaderboard } from "./leaderboard-store";
import type { RankedModel } from "./model-ranking";
import { parseRankingInput, type RankingNumberField } from "./_leaderboards/ranking-input";
import { useRowDraft, useRowDraftStore } from "./_leaderboards/row-draft-store";
import { dropPartial, keepPartial, type NumberPartial, type PartialScope } from "./studio/partial-number";
import { PartialNumberShelf, refreshPartials } from "./studio/partial-number-shelf";
import styles from "./builder.module.css";

type NumberEdit = {
  boardId: string;
  rowId: string;
  field: RankingNumberField;
  costLabel: string | undefined;
  label: string;
  initial: number | null;
  scope?: PartialScope;
  commit: (value: number | null) => Promise<boolean>;
};

type NumberDraft = NumberEdit & { text: string; fragment?: NumberPartial; restored?: boolean; warning?: string };

function DraftInput({ target, draft, inputId, ariaLabel, onChange, onDiscard, onSubmit, rowExists }: {
  target: NumberEdit;
  draft: NumberDraft | undefined;
  inputId: string;
  ariaLabel: string;
  onChange: (draft: NumberDraft) => void;
  onDiscard: () => void;
  onSubmit: (draft: NumberDraft, value: number | null) => void;
  rowExists: (boardId: string, rowId: string) => boolean;
}) {
  const focus = useRef<NumberEdit | null>(null);
  const parsed = draft && parseRankingInput(draft.field, draft.text, draft.costLabel);
  const error = parsed && "error" in parsed ? parsed.error : undefined;
  return <>
    <input type="text" id={inputId} inputMode="decimal" aria-label={ariaLabel}
      placeholder={target.field === "score" ? "0" : "留空"} value={draft?.text ?? target.initial ?? ""}
      data-studio-number-draft={draft ? "true" : undefined}
      aria-invalid={Boolean(error)} aria-describedby={draft ? `${inputId}-${error ? "error" : "hint"}` : undefined}
      onFocus={() => { focus.current = draft ?? target; }}
      onChange={event => onChange({ ...(draft ?? focus.current ?? target), text: event.currentTarget.value })}
      onBlur={() => {
        const focused = focus.current;
        focus.current = null;
        if (!focused || !draft || !parsed || "error" in parsed || !rowExists(draft.boardId, draft.rowId)) return;
        if (!draft.restored) onSubmit(draft, parsed.value);
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape" && draft) {
          event.preventDefault();
          event.stopPropagation();
          // Discard the token but keep the same cell ready for the next edit.
          focus.current = target;
          onDiscard();
        }
      }}
    />
    {error && <small id={`${inputId}-error`} className={styles.error}>{error} 请修正或按 Esc 取消。</small>}
    {draft && !error && <small id={`${inputId}-hint`}>{draft.restored ? "已取回，修改后再提交，Esc 取消" : "待提交 · Enter 保存，Esc 取消"}</small>}
  </>;
}

export function useRankingNumberDrafts(currentScope: () => PartialScope | undefined) {
  const store = useRowDraftStore<NumberDraft>();
  const [warning, warn] = useState("");
  function clear(draft: NumberDraft) {
    if (draft.fragment) {
      warn(dropPartial(draft.fragment, draft.fragment) ?? "");
      refreshPartials();
    }
  }
  function discard(key: string) {
    const draft = store.snapshot().get(key);
    store.discard(key);
    if (draft) clear(draft);
  }
  function edit(key: string, draft: NumberDraft) {
    const { scope, rowId: row, field, initial, text, fragment } = draft;
    const saved = scope && keepPartial({ ...scope, row, field, initial }, text, fragment);
    store.update(key, { ...draft, restored: false, fragment: saved?.item ?? fragment, warning: saved?.issue });
    if (fragment && saved?.item && fragment.token !== saved.item.token) refreshPartials();
  }
  async function submit(key: string, draft: NumberDraft, value: number | null) {
    if (store.snapshot().get(key) !== draft) return;
    // Remove the editor token, not the browser fragment. The old completion
    // may clear only its own exact record, never a newer input in this cell.
    store.discard(key);
    try {
      if (value === draft.initial || await draft.commit(value)) clear(draft);
      else refreshPartials();
    } catch {
      warn("保存未确认，请核对原稿与本地片段。");
      refreshPartials();
    }
  }
  return { ...store, discard, edit, submit, currentScope, warning };
}

type NumberProps = {
  board: StoredLeaderboard;
  editor: ReturnType<typeof useRankingNumberDrafts>;
  onCommit: (rowId: string, field: RankingNumberField, value: number | null) => Promise<boolean>;
};

export function RankingNumberPartials({ board, editor, onCommit, blocked, onReveal }: NumberProps & {
  blocked: boolean;
  onReveal: (index: number, field: RankingNumberField) => void;
}) {
  const scope = editor.currentScope();
  if (!scope || scope.id !== board.id) return null;
  const entries = [...editor.snapshot().values()].filter(entry => entry.boardId === board.id);
  return <PartialNumberShelf key={JSON.stringify(scope)} scope={scope} currentScope={editor.currentScope}
    active={new Set(entries.flatMap(entry => entry.fragment ? [entry.fragment.token] : []))}
    warning={entries.find(entry => entry.warning)?.warning ?? editor.warning}
    matchesHead={item => {
      const { row, field } = item;
      if (blocked || (field !== "score" && field !== "cost") || editor.currentScope()?.version !== scope.version) return false;
      const model = board.dataset.models.find(entry => entry.rowId === row);
      const parsed = parseRankingInput(field, item.text, board.dataset.costLabel);
      return !!model && "value" in parsed && parsed.value === model[field];
    }}
    target={item => {
      const { row, field } = item;
      if (blocked || (field !== "score" && field !== "cost") || editor.currentScope()?.version !== item.version) return;
      const key = JSON.stringify([board.id, row, field]);
      if (editor.snapshot().has(key)) return;
      const index = board.dataset.models.findIndex(model => model.rowId === row);
      if (index < 0) return;
      const model = board.dataset.models[index];
      const initial = model[field];
      return { cell: { ...scope, row, field, initial }, fill() {
        editor.update(key, { scope, boardId: board.id, rowId: row, field, costLabel: board.dataset.costLabel,
          label: model.name + (field === "score" ? "的分数" : "的成本"), initial, text: item.text,
          fragment: item, restored: true, commit: value => onCommit(row, field, value) });
        onReveal(index, field);
      } };
    }} />;
}

export function invalidNumberFor(drafts: ReadonlyMap<string, NumberDraft>, boardId: string) {
  return [...drafts.values()].find(draft => draft.boardId === boardId &&
    "error" in parseRankingInput(draft.field, draft.text, draft.costLabel));
}

export function RankingNumberInput({ board, row, field, inputId, ariaLabel, editor, onCommit, rowExists }: NumberProps & {
  row: RankedModel;
  field: RankingNumberField;
  inputId: string;
  ariaLabel: string;
  rowExists: (boardId: string, rowId: string) => boolean;
}) {
  const rowId = row.rowId;
  const key = JSON.stringify([board.id, rowId, field]);
  const draft = useRowDraft(editor, key);
  if (!rowId) return <input id={inputId} aria-label={ariaLabel} disabled value={row[field] ?? ""} readOnly />;
  const label = `「${board.dataset.title}」${row.name}的${field === "score" ? "分数" : board.dataset.costLabel?.trim() || defaultTaskCostLabel}`;
  const target: NumberEdit = {
    scope: editor.currentScope(), boardId: board.id, rowId, field, costLabel: board.dataset.costLabel, label, initial: row[field],
    commit: value => onCommit(rowId, field, value),
  };
  return <DraftInput key={key} target={target} draft={draft} inputId={inputId} ariaLabel={ariaLabel}
    onChange={draft => editor.edit(key, draft)} onSubmit={(draft, value) => { void editor.submit(key, draft, value); }} onDiscard={() => editor.discard(key)} rowExists={rowExists} />;
}
