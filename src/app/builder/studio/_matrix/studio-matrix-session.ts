import { unchangedPrivateDerivedHandoff } from "../../../../shared/private-derived-handoff-binding";
import {unchangedGainOrigin} from "../../../../shared/participant-gain-origin";
import {unchangedFixedOrigin} from "../../../../shared/participant-fixed-origin";
import { type RefObject, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useFigureRecovery } from "../studio-figure-recovery";
import type { FigureRecovery } from "../figure-recovery";
import { cellRecoveries, forgetCell, removeCellRecord, stageCell, verifyCell, type CellEdit, type CellRecord } from "./matrix-cell-recovery";
import type { JoinedMatrices } from "./joined-matrices";
import { useUnsavedWarning, warnUntilSaved } from "../../use-unsaved-warning";
import { readMatrixSlot } from "./matrix-documents";
import { defaultMatrixPresentation, type MatrixPresentation } from "../../../../shared/matrix-presentation";
import { useMatrixRecovery } from "../../matrix-recovery";
import { assertBoxTransferUnchanged } from "../../../../shared/matrix-document";
import { assertStudioIntervalUpdate } from "./studio-interval-work";
import { MatrixDraftConflict, prepareMatrixWrite, writeMatrixSnapshot, serializeMatrixDraft, type MatrixDraft, type SavedMatrix } from "../../matrix-store";

export interface MatrixWrite {
  edit?: CellEdit;
  draft: MatrixDraft;
  result: Promise<SavedMatrix>;
}

type WriteOutcome = "saved" | "saved-in-background" | "failed";
type SaveStatus =
  | { state: "saved"; label: "" | "已保存到本机" | "已保存到工作库" }
  | { state: "saving"; label: "保存中…" }
  | { state: "failed"; label: "未保存"; conflict: boolean; message: string };

const saving: SaveStatus = { state: "saving", label: "保存中…" };

export type MatrixSession = ReturnType<typeof useMatrixSession>;

export function useMatrixSession(writes: RefObject<Map<string | null, MatrixWrite>>, initialView: "poster" | "table", joined?: JoinedMatrices) {
  const [{ draftId, sessionKey }, setDocument] = useState(() => ({
    draftId: joined?.id ?? new URLSearchParams(window.location.search).get("matrix"), sessionKey: 0,
  }));
  const [saved, setSaved] = useState(() => joined?.saved ?? readMatrixSlot(draftId));
  const savedRef = useRef(saved);
  const activeDraftId = useRef<string | null>(draftId);
  const [presentation, setPresentation] = useState<MatrixPresentation>(() => {
    const stored = saved.draft.presentation ?? defaultMatrixPresentation("table");
    // An explicit poster entry changes only the initial display, never the stored document.
    return initialView === "poster" && draftId === null ? { ...stored, viewMode: "poster" } : stored;
  });
  const confirmedPresentation = useRef(presentation);
  const presentationRef = useRef(presentation);
  const recovery = useMatrixRecovery(joined?.library);
  const figures = useFigureRecovery(joined && joined.id === draftId && !saved.draft.intervalTransfer ?
    { id: joined.id, version: joined.version, library: joined.library, kind: "matrix" } : undefined);
  const [failedFigure, setFailedFigure] = useState<FigureRecovery>();
  function loadCells() {
    const draft = joined?.saved.draft;
    return joined && draft && !draft.intervalTransfer ? cellRecoveries(joined, draft) : { files: [], issue: "", unmatched: [] };
  }
  const [cells, setCells] = useState(loadCells);
  const [review, setReview] = useState<CellEdit | undefined>();
  const active = useRef<CellEdit | undefined>(undefined);
  function showReview(edit?: CellEdit) {
    active.current = edit;
    setReview(edit);
  }
  useUnsavedWarning(Boolean(joined && (joined.pendingIntervalReceipt || recovery.files.length || cells.files.length || review)));
  const slotGeneration = useRef(0);
  const [actionError, setError] = useState("");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ state: "saved", label: "" });
  const conflict = saveStatus.state === "failed" && saveStatus.conflict;
  const error = saveStatus.state === "failed" ? [saveStatus.message, actionError].filter(Boolean).join(" ") : actionError;

  function displaySaved(next: SavedMatrix) {
    savedRef.current = next;
    setSaved(next);
  }

  function currentDraft() {
    return writes.current.get(activeDraftId.current)?.draft ?? active.current?.draft ?? savedRef.current.draft;
  }

  async function observeWrite(slot: string | null, write: MatrixWrite): Promise<WriteOutcome> {
    const generation = slotGeneration.current;
    const latest = () => !writes.current.has(slot) || writes.current.get(slot) === write;
    try {
      const stored = await write.result;
      if (slotGeneration.current !== generation) return "saved-in-background";
      if (stored.draft.presentation && stored.draft.presentation !== savedRef.current.draft.presentation) {
        confirmedPresentation.current = stored.draft.presentation;
      }
      savedRef.current = stored;
      if (latest()) {
        if (write.edit) {
          showReview();
          setCells(loadCells());
        }
        setSaved(stored);
        if (joined && stored.draft.presentation) {
          presentationRef.current = stored.draft.presentation;
          setPresentation(stored.draft.presentation);
        }
        setSaveStatus({ state: "saved", label: joined ? "已保存到工作库" : "已保存到本机" });
      }
      return "saved";
    } catch (issue) {
      if (slotGeneration.current === generation && latest()) {
        showReview(write.edit);
        setSaved(write.edit ? { ...savedRef.current, draft: write.edit.draft } : savedRef.current);
        if (write.edit) setCells(loadCells());
        presentationRef.current = confirmedPresentation.current;
        setPresentation(confirmedPresentation.current);
        setSaveStatus({
          state: "failed", label: "未保存", conflict: !joined?.pendingIntervalReceipt && issue instanceof MatrixDraftConflict,
          message: issue instanceof Error ? issue.message || issue.name : String(issue),
        });
      }
      return "failed";
    }
  }

  function resumeWrite(slot: string | null, write: MatrixWrite) {
    // Reuse the queued snapshot so row and column identities match the next edit.
    setSaved({ ...savedRef.current, draft: write.draft });
    setSaveStatus(saving);
    if (write.draft.presentation) {
      presentationRef.current = write.draft.presentation;
      setPresentation(write.draft.presentation);
    }
    void observeWrite(slot, write);
  }

  function leaveSession() {
    slotGeneration.current++;
  }

  // Studio can unmount the editor while a browser lock is held by another tab.
  const resumePending = useEffectEvent(() => {
    const slot = activeDraftId.current;
    const pending = writes.current.get(slot);
    if (pending) resumeWrite(slot, pending);
  });

  useLayoutEffect(() => {
    resumePending();
    return leaveSession;
  }, []);

  function switchDocument(id: string | null) {
    setFailedFigure(undefined);
    if (!joined) {
      const url = new URL(window.location.href);
      if (id === null) url.searchParams.delete("matrix");
      else url.searchParams.set("matrix", id);
      window.history.replaceState(window.history.state, "", url);
    }
    slotGeneration.current++;
    activeDraftId.current = id;
    showReview();
    setCells(loadCells());
    setDocument({ draftId: id, sessionKey: slotGeneration.current });
    const next = joined?.saved ?? readMatrixSlot(id);
    const pending = writes.current.get(id);
    displaySaved(next);
    setError("");
    setSaveStatus(pending ? saving : { state: "saved", label: "" });
    presentationRef.current = next.draft.presentation ?? defaultMatrixPresentation("table");
    confirmedPresentation.current = presentationRef.current;
    setPresentation(presentationRef.current);
    if (pending) void resumeWrite(id, pending);
  }

  function openCell(edit: CellEdit) {
    if (!joined || writes.current.has(joined.id) || joined.id !== edit.entry.operation.id ||
        joined.library !== edit.entry.operation.library) return;
    try {
      verifyCell(edit);
      showReview(edit);
      setSaved({ ...savedRef.current, draft: edit.draft });
      setError("");
      setSaveStatus({ state: "failed", label: "未保存", conflict: false,
        message: "已将待核对数值恢复到编辑区，尚未写入。请核对后重试原表。" });
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
  }

  function discardCell(edit: CellRecord) {
    const { operation } = edit.entry;
    if (!joined || writes.current.has(joined.id) || joined.id !== operation.id || joined.library !== operation.library) return;
    try {
      removeCellRecord(edit);
      setError("");
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
      return;
    }
    setCells(loadCells());
    if (active.current !== edit) return;
    showReview();
    setSaved(savedRef.current);
    setSaveStatus({ state: "saved", label: "" });
  }

  async function submitDraft(next: MatrixDraft, retry?: CellEdit, figure?: FigureRecovery, beforeDispatch?:()=>void): Promise<WriteOutcome> {
    const slot = activeDraftId.current;
    const presentation = presentationRef.current;
    if (joined && cells.files.length && !active.current) {
      setError("这张表有尚未核对的单元格。请先恢复到编辑区并核对原表，或下载后清除本条暂存。本次输入未保存。");
      return "failed";
    }
    // Invalid input must never become the base revision of a subsequent valid edit.
    const displayed = currentDraft();
    let snapshot: ReturnType<typeof prepareMatrixWrite>;
    const interval = Boolean(displayed.intervalTransfer || next.intervalTransfer);
    try {
      unchangedPrivateDerivedHandoff(displayed.privateHandoff,next.privateHandoff);
      unchangedFixedOrigin(displayed.fixedSideOrigin,next.fixedSideOrigin);
      unchangedGainOrigin(displayed.gainOrigin,next.gainOrigin);
      assertBoxTransferUnchanged(displayed.boxTransfer, next.boxTransfer);
      assertStudioIntervalUpdate(displayed, next);
      if (interval && (!joined || figure || retry)) throw new MatrixDraftConflict("请通过已加入工作库的区间原值编辑保存。");
      snapshot = joined ? joined.prepare(next) : prepareMatrixWrite(next);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
      return "failed";
    }
    const pending = writes.current.get(slot);
    const base = pending?.result ?? Promise.resolve(savedRef.current);
    const result: Promise<SavedMatrix> = base.then(async current => {
      beforeDispatch?.();
      if (current.issue !== null) throw new Error(current.issue);
      if (!joined) return writeMatrixSnapshot(snapshot, slot, current.raw,beforeDispatch);
      if (slot !== joined.id) throw new MatrixDraftConflict("已切换矩阵，未覆盖其他作品。");
      if (retry) {
        if (active.current !== retry || pending) throw new Error("待核对数值已变化，请重新读取。");
        verifyCell(retry);
        write.edit = retry;
      } else {
        if (!beforeDispatch && !figure && !interval) write.edit = stageCell(joined, displayed, snapshot.draft, active.current);
      }
      const stored = await joined.save(slot, write.edit?.base ?? displayed, snapshot, write.edit, figure,beforeDispatch);
      if (figure) figures.complete(figure);
      if (write.edit) forgetCell(write.edit);
      return stored;
    }).catch((issue: unknown) => {
      // The participant form owns its submitted intent. Do not publish a generic recovery draft when its pinned owner has left.
      if (!beforeDispatch && writes.current.get(slot)?.result === result && !write.edit) {
        // A queued second cell value may follow a rejected PUT. Keep its own intent and
        // the earlier operation together, without automatically retrying the failed base.
        if (pending?.edit && joined && joined.id === slot) {
          try { write.edit = stageCell(joined, displayed, snapshot.draft, pending.edit); }
          catch { /* Other changes still have the existing per-tab download path. */ }
        }
        const receiptOwnsDraft = interval && joined?.pendingIntervalReceipt?.wire === snapshot.raw;
        if (!write.edit && !retry && !figure?.raw && !receiptOwnsDraft) {
          const draft = { ...snapshot.draft, presentation: next.presentation ?? presentation };
          recovery.keep({ title: next.spec.title, text: draft.intervalTransfer ? snapshot.raw : serializeMatrixDraft(draft) });
        }
        if (!write.edit) write.edit = active.current;
      }
      throw issue;
    });
    const stopWarning = warnUntilSaved();
    const write: MatrixWrite = { draft: snapshot.draft, result };
    writes.current.set(slot, write);
    setSaved({ ...savedRef.current, draft: snapshot.draft });
    setError("");
    setSaveStatus(saving);
    try {
      return await observeWrite(slot, write);
    } finally {
      stopWarning();
      if (writes.current.get(slot) === write) writes.current.delete(slot);
    }
  }

  async function commitDraft(next: MatrixDraft,beforeDispatch?:()=>void): Promise<boolean> {
    return await submitDraft(next,undefined,undefined,beforeDispatch) === "saved";
  }

  async function replaceMatrix(next: MatrixDraft & { presentation: MatrixPresentation }, figure?: FigureRecovery): Promise<WriteOutcome> {
    const previous = presentationRef.current;
    presentationRef.current = next.presentation;
    setPresentation(next.presentation);
    const result = await submitDraft(next, undefined, figure);
    if (figure && activeDraftId.current === figure.intent.id) setFailedFigure(result === "failed" ? figure : undefined);
    if (result === "failed" && presentationRef.current === next.presentation) {
      presentationRef.current = previous;
      setPresentation(previous);
    }
    return !joined && result === "saved" && currentDraft() !== next ? "saved-in-background" : result;
  }

  function applyFigure(figureStyle: MatrixPresentation["figureStyle"], retry?: FigureRecovery) {
    if (currentDraft().intervalTransfer) {
      setError("私有区间矩阵暂只使用原值表编辑；不会套用旧样式写入路径。");
      return false;
    }
    if (saved.issue || active.current || writes.current.has(activeDraftId.current)) return false;
    const style = presentationRef.current;
    const entry = retry ?? figures.stage(style.figureStyle, figureStyle);
    void replaceMatrix({ ...currentDraft(), presentation: { ...style, figureStyle } }, entry);
  }

  function clearFigure(item: FigureRecovery) {
    figures.finish(item);
    if (failedFigure?.intent.operationId === item.intent.operationId && saveStatus.state === "failed") {
      setFailedFigure(undefined);
      setSaveStatus({ state: "saved", label: "" });
    }
  }

  const cellFiles = review ? [review, ...cells.files.filter(file =>
    file.entry.operation.operationId !== review.entry.operation.operationId)] : cells.files;
  return { figures, applyFigure, clearFigure, failedFigure, cells, cellFiles, review, openCell, discardCell, retryCell: (edit: CellEdit) => submitDraft(edit.draft, edit),
    joined, draftId, sessionKey, saved, error, setError, recovery, conflict, saveStatus, slotGeneration,
    currentDraft, switchDocument, commitDraft, replaceMatrix, presentation, presentationRef, setPresentation };
}
