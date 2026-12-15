import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RankingDataset } from "../../../../shared/ranking";
import { assignNewRowIds, type LeaderboardStoreState, type StoredLeaderboard } from "../../leaderboard-store";
import type { LeaderboardStorage } from "../../leaderboard-storage";
import type { RankingEdit } from "../../leaderboard-undo";
import {
  afterCommittedDraft, applyStudioDraft, protectsPendingColors, editProviderColor, editStudioRanking, includesRankingChanges, updateRankingSaves, type RankingSaveAction, type RankingSaves,
  type RankingTextEdit, type StudioRankingDraft,
} from "./studio-ranking-session";
import {
  discardPendingRecovery, forgetRecovery, keepRecovery, openRecovery, pendingEdits, readRecoveryExcerpt, verifyColorDraft,
  readVerifiedScoreExcerpt, resolveSecondEdit, type Recovery,
} from "./studio-small-recovery";
import { downloadJson } from "../../download-json";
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
  const submitting = useRef(new Map<string, StudioRankingDraft>());
  useUnsavedWarning(saves.size > 0);

  function dispatch(action: RankingSaveAction) {
    const next = updateRankingSaves(latest.current, action);
    latest.current = next;
    setSaves(next);
  }

  const [revision, setRevision] = useState(0);
  const [verifying, setVerifying] = useState("");
  const checking = useRef(false);
  const scope = useRef(0);
  // A late reply must not cause a download even after switching away and back.
  useLayoutEffect(() => () => { scope.current++; }, [storage, board.id]);
  const recoveries = useMemo(() => {
    const id = board.id;
    if (saves.has(id)) return;
    function checkActive() {
      if (latest.current.has(id) || storage.load(example, "").activeId !== id) {
        throw new Error("当前榜单或编辑状态已变化，请回到原榜单核对。");
      }
    }
    return {
      ...pendingEdits(storage, id),
      async verifyMetric(item: Recovery) {
        if (checking.current) return;
        checking.current = true;
        const started = scope.current;
        const op = item.operation;
        setVerifying(op.operationId);
        try {
          checkActive();
          const excerpt = await readVerifiedScoreExcerpt(storage, id, item);
          if (scope.current !== started) return;
          checkActive();
          // Recheck the exact local bytes after the final asynchronous boundary.
          readRecoveryExcerpt(storage, id, item);
          downloadJson(JSON.stringify(excerpt, null, 2), `ranking-edit-verified-${op.operationId.slice(0, 8)}.json`);
          setError("");
        } catch (error) {
          if (scope.current === started) {
            const reason = error instanceof Error ? error.message : String(error);
            setError(`无法核对原指标，未下载。${reason} 可另选“下载暂存差量”。`);
          }
        } finally {
          checking.current = false;
          setVerifying("");
        }
      },
      manage(item: Recovery, action: "download" | "clear") {
        if (checking.current) return;
        try {
          checkActive();
          if (action === "download") {
            const excerpt = readRecoveryExcerpt(storage, id, item);
            downloadJson(JSON.stringify(excerpt, null, 2), `ranking-edit-excerpt-${item.operation.operationId.slice(0, 8)}.json`);
            return;
          }
          discardPendingRecovery(storage, id, item);
          setRevision(revision + 1);
          setError("");
        } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
      },
    };
  }, [saves, storage, board.id, example, revision, setError]);

  async function recover(item: Recovery) {
    const id = board.id;
    if (checking.current || latest.current.has(id) || storage.load(example, "").activeId !== id) return;
    const started = scope.current;
    let verifyingColor = false;
    try {
      let draft = openRecovery(storage, id, item);
      if (protectsPendingColors(draft, draft.originalBoard)) {
        checking.current = verifyingColor = true;
        setVerifying(item.operation.operationId);
        draft = await verifyColorDraft(storage, id, item, draft);
        if (scope.current !== started || latest.current.has(id) || storage.load(example, "").activeId !== id) return;
      }
      setError("");
      dispatch({ status: "restore", draft, message: verifyingColor
        ? "原版行色已核对。请下载未保存稿或另存副本，未写入原榜。"
        : "已恢复到编辑区，本次恢复未写入工作库。核对后可重试保存、下载或放弃。" });
    } catch (error) {
      if (scope.current !== started || latest.current.has(id)) return;
      if (verifyingColor) {
        // A sibling can explicitly clear the delta while history is in flight.
        // Re-read its exact bytes before suggesting a download that may no
        // longer exist. Keep the other tab's decision, not the stale banner.
        try { readRecoveryExcerpt(storage, id, item); }
        catch {
          setRevision(previous => previous + 1);
          setError("本条暂存已变化、已清除或无法读取，未恢复到编辑区。请核对当前暂存列表。");
          return;
        }
      }
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      if (verifyingColor) {
        checking.current = false;
        setVerifying("");
      }
    }
  }

  function prepare(draft: StudioRankingDraft, prior?: StudioRankingDraft, committed = false) {
    const saved = latest.current.get(draft.boardId);
    const pending = committed ? undefined : submitting.current.get(draft.boardId) ??
      (saved?.status === "failed" || prior?.recovery?.operation.previous ? prior : undefined);
    const recovery = keepRecovery(storage, draft, prior?.recovery, pending);
    return recovery || draft.recovery ? { ...draft, recovery } : draft;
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
      const rankingOperation = first.recovery?.operation;
      submitting.current.set(id, first);
      const update = (previous: LeaderboardStoreState, accepted?: boolean) => {
        // Never bind a newer edit to an already allocated idempotency key.
        draft = rankingOperation ? first : latest.current.get(id)?.draft ?? first;
        const head = previous.boards.find(row => row.id === id);
        if (!head) throw new Error("榜单不存在，请保留本次输入。");
        const resolved = resolveSecondEdit(draft, head.dataset, accepted);
        const applied = applyStudioDraft(previous, resolved, rankingOperation?.updatedAt ?? new Date().toISOString());
        edits = applied.edits;
        return applied.state;
      };
      state = await storage.update(example, rankingOperation ? Object.assign(update, { rankingOperation }) : update);
    } catch (issue) {
      // A rejected write covers every edit waiting on it, even if the lock was never granted.
      const pending = latest.current.get(id);
      if (pending) {
        const info = pending.draft.recovery;
        const hint = info?.issue ?? (info?.raw ? "可在此浏览器的相同地址、工作库和榜单找回暂存。" : "");
        const reason = issue instanceof Error ? issue.message : String(issue);
        dispatch({ status: "failed", draft: pending.draft, message: reason + hint });
      }
      return null;
    } finally {
      if (submitting.current.get(id) === first) submitting.current.delete(id);
    }
    forgetRecovery(draft.recovery);
    if (edits.length) record(id, edits);
    const current = latest.current.get(id);
    if (current && current.draft !== draft) {
      // Any edit submitted after the lock callback only contributes the delta beyond this write.
      const next = prepare(afterCommittedDraft(current.draft, draft), current.draft, true);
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
    const draft = prepare(editStudioRanking({ ...board, dataset: displayed }, latest.current, identified), latest.current.get(board.id)?.draft);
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
    const draft = prepare(editProviderColor({ ...board, dataset: displayed }, latest.current, provider, color), latest.current.get(board.id)?.draft);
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
    const current = latest.current.get(draft.boardId);
    if (current?.status === "failed" && current.draft === draft) {
      forgetRecovery(draft.recovery);
      dispatch({ status: "clear", draft });
    }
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
    saves, recoveries: recoveries && { ...recoveries, verifying }, recover, currentDataset, patchDataset, editText, setProviderColor, retry, discard, pendingWrite, flushAll,
    hasUnsavedData: () => latest.current.size > 0,
    flushText: () => { void flush(board.id); },
    draftFor: (id: string) => latest.current.get(id)?.draft,
  };
}
