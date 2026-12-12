import { useState } from "react";
import { numericText, parseDecimalNumber } from "../../../../shared/ranking-number";
import { parseRankingInput } from "../../_leaderboards/ranking-input";

type Result = { value: number | null } | { error: string };
interface Draft { text: string; base: number | null }

export function referenceNumber(text: string): Result {
  return text.trim() ? parseRankingInput("score", text, undefined) : { value: null };
}

export function budgetNumber(text: string): Result {
  if (!text.trim()) return { value: null };
  const value = parseDecimalNumber(numericText(text));
  return value === null || value < 0
    ? { error: "请输入有效的非负金额，检查小数点和指数，或留空取消上限。" }
    : { value };
}

/** Keep the initial value for conflict detection, even when another tab updates the same work. */
export function useRankingNumberDraft(boardId: string, saved: number | null, parse: (text: string) => Result) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(() => new Map());
  const active = drafts.get(boardId);
  const text = active?.text ?? String(saved ?? "");
  const result = parse(text);

  function edit(text: string) {
    setDrafts(previous => {
      const initial = previous.get(boardId);
      return new Map(previous).set(boardId, { text, base: initial ? initial.base : saved });
    });
  }

  function remove(id: string) {
    setDrafts(previous => {
      if (!previous.has(id)) return previous;
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
  }

  function commit(save: (base: number | null, value: number | null) => void) {
    if (!active || "error" in result) return;
    if (active.base !== result.value) save(active.base, result.value);
    remove(boardId);
  }

  return {
    drafts, text, edit, remove, commit, discard: () => remove(boardId),
    value: "value" in result ? result.value : null,
    error: "error" in result ? result.error : null,
  };
}
