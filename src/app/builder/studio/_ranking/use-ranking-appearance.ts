import { type LeaderboardStoreState } from "../../leaderboard-store";
import type { WorkSnapshot } from "../../../../shared/work-library";
import { figureStatus, verifyFigure, type FigureRecovery } from "../figure-recovery";
import { useFigureRecovery } from "../studio-figure-recovery";
import { useRef, useState } from "react";
import { budgetNumber, referenceNumber, useRankingNumberDraft } from "./use-ranking-number-draft";
import type { StudioPreview } from "../../../../shared/ranking";
import { defaultPresentation, type GenerationArrow, type PresentationEdit, type WatermarkPosition } from "../../../../shared/ranking-presentation";
import { afterCommittedAppearance, applyAppearance, originalAppearance, type AppearanceDraft } from "./ranking-appearance";
import type { StudioRankingEditor } from "./studio-ranking-editor";
import { useUnsavedWarning } from "../../use-unsaved-warning";

interface AppearanceSave extends AppearanceDraft {
  error?: string;
  figure?: FigureRecovery;
  /** Preserve the exact operation body across later edits, including a failed request. */
  figureDraft?: AppearanceDraft;
}

export function useRankingAppearance({ activeBoard, numberScope, write }: StudioRankingEditor) {
  const figures = useFigureRecovery(numberScope());
  const [pending, setPending] = useState<ReadonlyMap<string, AppearanceSave>>(() => new Map());
  const latest = useRef(pending);
  const active = pending.get(activeBoard.id);
  const current = active ?? originalAppearance(activeBoard);
  const { presentation } = current;
  const timers = useRef(new Map<string, number>());
  const queued = useRef(new Set<string>());
  const reference = useRankingNumberDraft(activeBoard.id, presentation.referenceValue, referenceNumber);
  const budget = useRankingNumberDraft(activeBoard.id, current.preview.budgetLimit ?? null, budgetNumber);
  const hasNumberDrafts = reference.drafts.size > 0 || budget.drafts.size > 0;
  const dirty = pending.size > 0 || hasNumberDrafts;
  useUnsavedWarning(dirty);

  function stage(id: string, update: AppearanceSave | null) {
    const next = new Map(latest.current);
    if (update) next.set(id, update);
    else next.delete(id);
    latest.current = next;
    setPending(next);
  }

  function cancelTimer(id: string) {
    const handle = timers.current.get(id);
    if (handle !== undefined) window.clearTimeout(handle);
    timers.current.delete(id);
  }

  // A queued lock reads the most recent edit for this board, including changes made while it waited.
  function flush(id: string) {
    cancelTimer(id);
    const first = latest.current.get(id);
    if (!first || first.error || queued.current.has(id)) return;
    queued.current.add(id);
    let writing = first;
    const request = first.figure;
    const intent = request?.intent;
    // A single operation and timestamp own this explicit application. Do not let a
    // later change to another appearance field silently piggyback on its retry.
    const update = (store: LeaderboardStoreState) => {
      const source = first.figureDraft;
      const later = source && (source.presentation !== first.presentation || source.preview !== first.preview ||
        source.board !== first.board || source.watermarkPosition !== first.watermarkPosition ||
        source.generationArrow !== first.generationArrow);
      writing = request ? later ? { ...source, figure: request } : first : latest.current.get(id) ?? first;
      return applyAppearance(store, writing, intent?.updatedAt ?? new Date().toISOString());
    };
    const command = request && intent ? Object.assign(update, {
      rankingOperation: { id, library: intent.library, baseVersion: intent.version,
        updatedAt: intent.updatedAt, operationId: intent.operationId },
      verifyFigure: (head: WorkSnapshot) => {
        verifyFigure(request);
        const source = { library: intent.library, kind: "ranking" as const, id: head.id, version: head.version };
        const expected = head.version === intent.version ? "retry" : head.version === intent.version + 1 ? "same" : null;
        if (figureStatus(request, source, head.body.studioPresentation?.figureStyle) !== expected) {
          throw new Error("原榜版本或样式已变化，请先下载并核对待保存样式。");
        }
      },
    }) : update;
    void write(id, command, error => {
      const pending = latest.current.get(id);
      if (pending) stage(id, { ...pending, error });
    }).then(saved => {
      queued.current.delete(id);
      const next = latest.current.get(id);
      if (!saved || !next || next.error) return;
      const accepted = writing.figure;
      if (accepted) figures.complete(accepted);
      if (next === writing) {
        stage(id, null);
        return;
      }
      const board = saved.boards.find(item => item.id === id);
      if (board) {
        try {
          stage(id, { ...afterCommittedAppearance(writing, next, board),
            figure: next.figure === accepted ? undefined : next.figure,
            figureDraft: next.figure === accepted ? undefined : next.figureDraft });
        } catch (issue) {
          stage(id, { ...next, error: issue instanceof Error ? issue.message : String(issue) });
          return;
        }
      }
      flush(id);
    });
  }

  function latestDraft(): AppearanceSave {
    return latest.current.get(activeBoard.id) ?? originalAppearance(activeBoard);
  }

  function submit(save: AppearanceSave, retry = false) {
    // Editing another field is not permission to resend an uncertain style request.
    // Keep those edits visible and downloadable until the owner chooses Retry.
    if (save.figure && save.error && !retry) {
      stage(save.board.id, save);
      return;
    }
    stage(save.board.id, { ...save, error: undefined });
    flush(save.board.id);
  }

  function applyFigure(figureStyle: PresentationEdit["figureStyle"], recovery?: FigureRecovery) {
    const draft = latestDraft();
    const figure = recovery ?? figures.stage(draft.presentation.figureStyle, figureStyle);
    const proposal = { ...draft, presentation: { ...draft.presentation, figureStyle } };
    submit({ ...proposal, figure, figureDraft: figure ? proposal : undefined });
  }

  function patch(edit: PresentationEdit) {
    const draft = latestDraft();
    submit({ ...draft, presentation: { ...draft.presentation, ...edit } });
  }

  function editText(edit: Pick<PresentationEdit, "watermarkText" | "referenceLabel">) {
    const draft = latestDraft();
    const id = draft.board.id;
    stage(id, { ...draft, error: draft.figure ? draft.error : undefined, presentation: { ...draft.presentation, ...edit } });
    cancelTimer(id);
    timers.current.set(id, window.setTimeout(() => flush(id), 250));
  }

  function saveStudioPreview(edit: Partial<StudioPreview>) {
    const draft = latestDraft();
    submit({ ...draft, preview: { ...draft.preview, ...edit } });
  }

  function updateGenerationArrow(edit: Partial<GenerationArrow>) {
    const draft = latestDraft();
    submit({ ...draft, generationArrow: { ...draft.generationArrow, ...edit } });
  }

  function commitReference() {
    reference.commit((original, referenceValue) => {
      const draft = latestDraft();
      const stored = draft.board.studioPresentation ?? defaultPresentation;
      const ownPending = draft.presentation.referenceValue !== stored.referenceValue;
      const base = ownPending ? stored : { ...stored, referenceValue: original };
      submit({
        ...draft, board: { ...draft.board, studioPresentation: base },
        presentation: { ...draft.presentation, referenceValue },
      });
    });
  }

  function commitBudget() {
    budget.commit((original, value) => {
      const draft = latestDraft();
      const { dataset } = draft.board;
      const stored = dataset.studioPreview ?? { view: "index" };
      const ownPending = draft.preview.budgetLimit !== stored.budgetLimit;
      const base = ownPending ? stored : { ...stored, budgetLimit: original ?? undefined };
      submit({
        ...draft, board: { ...draft.board, dataset: { ...dataset, studioPreview: base } },
        preview: { ...draft.preview, budgetLimit: value ?? undefined },
      });
    });
  }

  return {
    presentation, patch, figures, applyFigure, activeFigure: active?.figure, editText, flushText: () => flush(activeBoard.id),
    flushAllText: () => { for (const id of timers.current.keys()) flush(id); },
    saveStudioPreview, updateGenerationArrow, preview: current.preview,
    watermarkPosition: current.watermarkPosition, generationArrow: current.generationArrow,
    setWatermarkPosition: (position: WatermarkPosition) => submit({ ...latestDraft(), watermarkPosition: position }),
    hasUnsavedAppearance: () => latest.current.size > 0 || hasNumberDrafts,
    failed: Boolean(active?.error), saving: Boolean(active && !active.error),
    budget, commitBudget, reference, commitReference,
    invalidNumber: Boolean(reference.error || budget.error),
    activeNumberDraft: reference.drafts.has(activeBoard.id) || budget.drafts.has(activeBoard.id),
    failures: [...pending.values()].filter(save => save.error),
    retry: (save: AppearanceSave) => {
      if (latest.current.get(save.board.id) === save) submit(save, true);
    },
    discard: (save: AppearanceSave) => {
      if (latest.current.get(save.board.id) === save) {
        if (save.figure) figures.finish(save.figure);
        stage(save.board.id, null);
      }
    },
  };
}

export type RankingAppearance = ReturnType<typeof useRankingAppearance>;
