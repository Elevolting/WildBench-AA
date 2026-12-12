import { useRef, useState } from "react";
import type { RankingDataset } from "../../../../shared/ranking";
import { assignNewRowIds, type LeaderboardStoreState, type StoredLeaderboard } from "../../leaderboard-store";
import type { LeaderboardStorage } from "../../leaderboard-storage";
import type { RankingEdit } from "../../leaderboard-undo";
import {
  afterCommittedDraft, applyStudioDraft, editProviderColor, editStudioRanking, includesRankingChanges, updateRankingSaves, type RankingSaveAction, type RankingSaves,
  type RankingTextEdit, type StudioRankingDraft,
} from "./studio-ranking-session";
import { useUnsavedWarning } from "../../use-unsaved-warning";

interface CommittedDraft {
  state: LeaderboardStoreState;
  draft: StudioRankingDraft;
}

export function useStudioRankingSaves(
  example: RankingDataset, board: StoredLeaderboard,
  record: (id: string, edits: readonly RankingEdit[]) => void, setError: (message: string) => void, storage: LeaderboardStorage,
) {
  const [saves, setSaves] = useState<RankingSaves>(() => new Map());
  const latest = useRef(saves);
  // A cell may retain this render's commit callback while an earlier optimistic edit finishes.
  const displayed = saves.get(board.id)?.draft.dataset ?? board.dataset;
  const timers = useRef(new Map<string, number>());
  const queued = useRef(new Map<string, Promise<CommittedDraft | null>>());
  useUnsavedWarning(saves.size > 0);

  function dispatch(action: RankingSaveAction) {
    const next = updateRankingSaves(latest.current, action);
    latest.current = next;
    setSaves(next);
  }

  function cancelTimer(id: string) {
    const timer = timers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(id);
  }

  async function commit(first: StudioRankingDraft): Promise<CommittedDraft | null> {
    const id = first.boardId;
    let draft = first;
    let edits: readonly RankingEdit[] = [];
    let state: LeaderboardStoreState;
    try {
      state = await storage.update(example, previous => {
        // Read once inside the lock. Every edit queued for this board before this point shares one write.
        draft = latest.current.get(id)?.draft ?? first;
        const applied = applyStudioDraft(previous, draft, new Date().toISOString());
        edits = applied.edits;
        return applied.state;
      });
    } catch (issue) {
      // A rejected write covers every edit waiting on it, even if the lock was never granted.
      const pending = latest.current.get(id);
      if (pending) dispatch({ status: "failed", draft: pending.draft, message: issue instanceof Error ? issue.message : String(issue) });
      return null;
    }
    if (edits.length) record(id, edits);
    const current = latest.current.get(id);
    if (current && current.draft !== draft) {
      // Any edit submitted after the lock callback only contributes the delta beyond this write.
      const next = afterCommittedDraft(current.draft, draft);
      dispatch({ status: "saving", draft: next });
      return commit(next);
    }
    dispatch({ status: "clear", draft });
    return { state, draft };
  }

  function flush(id: string) {
    cancelTimer(id);
    const active = queued.current.get(id);
    if (active) return active;
    const save = latest.current.get(id);
    if (!save || save.status === "failed") return;
    const result = commit(save.draft).finally(() => queued.current.delete(id));
    queued.current.set(id, result);
    return result;
  }

  function stage(patch: Partial<RankingDataset>): StudioRankingDraft {
    setError("");
    const identified = patch.models
      ? { ...patch, models: assignNewRowIds({ ...displayed, models: patch.models }).models }
      : patch;
    const draft = editStudioRanking({ ...board, dataset: displayed }, latest.current, identified);
    dispatch({ status: "saving", draft });
    return draft;
  }

  function editText(patch: RankingTextEdit) {
    stage(patch);
    cancelTimer(board.id);
    if (!queued.current.has(board.id)) timers.current.set(board.id, window.setTimeout(() => flush(board.id), 250));
  }

  function setProviderColor(provider: string, color: string) {
    setError("");
    const draft = editProviderColor({ ...board, dataset: displayed }, latest.current, provider, color);
    dispatch({ status: "saving", draft });
    void flush(board.id);
  }

  function currentDataset(): RankingDataset {
    return latest.current.get(board.id)?.draft.dataset ?? displayed;
  }

  async function patchDataset(patch: Partial<RankingDataset>): Promise<boolean> {
    const before = currentDataset();
    const requested = stage(patch);
    const saved = await flush(board.id);
    return Boolean(saved && includesRankingChanges(before, requested.dataset, saved.draft.dataset));
  }

  function retry(draft: StudioRankingDraft) {
    const pending = latest.current.get(draft.boardId);
    if (pending?.status !== "failed" || pending.draft !== draft) return;
    dispatch({ status: "saving", draft });
    void flush(draft.boardId);
  }

  function discard(draft: StudioRankingDraft) {
    if (latest.current.get(draft.boardId)?.status === "failed") dispatch({ status: "clear", draft });
  }

  function pendingWrite(id: string) {
    return queued.current.get(id)?.then(result => result?.state ?? null);
  }

  function flushAll() {
    return [...latest.current.keys()].flatMap(id => {
      const job = flush(id);
      return job ? [job.then(result => result !== null)] : [];
    });
  }

  return {
    saves, currentDataset, patchDataset, editText, setProviderColor, retry, discard, pendingWrite, flushAll,
    hasUnsavedData: () => latest.current.size > 0,
    flushText: () => { void flush(board.id); },
    draftFor: (id: string) => latest.current.get(id)?.draft,
  };
}
