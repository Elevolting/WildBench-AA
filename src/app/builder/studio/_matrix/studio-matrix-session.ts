import { type RefObject, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { JoinedMatrices } from "./joined-matrices";
import { useUnsavedWarning, warnUntilSaved } from "../../use-unsaved-warning";
import { readMatrixSlot } from "./matrix-documents";
import { defaultMatrixPresentation, type MatrixPresentation } from "../../matrix-presentation";
import { useMatrixRecovery } from "../../matrix-recovery";
import { MatrixDraftConflict, prepareMatrixWrite, writeMatrixSnapshot, serializeMatrixDraft, type MatrixDraft, type SavedMatrix } from "../../matrix-store";

export interface MatrixWrite {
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
  useUnsavedWarning(Boolean(joined && recovery.files.length));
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
    return writes.current.get(activeDraftId.current)?.draft ?? savedRef.current.draft;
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
        setSaved(savedRef.current);
        presentationRef.current = confirmedPresentation.current;
        setPresentation(confirmedPresentation.current);
        setSaveStatus({
          state: "failed", label: "未保存", conflict: issue instanceof MatrixDraftConflict,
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
    if (!joined) {
      const url = new URL(window.location.href);
      if (id === null) url.searchParams.delete("matrix");
      else url.searchParams.set("matrix", id);
      window.history.replaceState(window.history.state, "", url);
    }
    slotGeneration.current++;
    activeDraftId.current = id;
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

  async function submitDraft(next: MatrixDraft): Promise<WriteOutcome> {
    const slot = activeDraftId.current;
    const presentation = presentationRef.current;
    // Invalid input must never become the base revision of a subsequent valid edit.
    let snapshot: ReturnType<typeof prepareMatrixWrite>;
    try {
      snapshot = joined ? joined.prepare(next) : prepareMatrixWrite(next);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
      return "failed";
    }
    const displayed = currentDraft();
    const base = writes.current.get(slot)?.result ?? Promise.resolve(savedRef.current);
    const result: Promise<SavedMatrix> = base.then(current => {
      if (current.issue !== null) throw new Error(current.issue);
      return joined ? joined.save(slot, displayed, snapshot) : writeMatrixSnapshot(snapshot, slot, current.raw);
    }).catch((issue: unknown) => {
      if (writes.current.get(slot)?.result === result) {
        recovery.keep({ title: next.spec.title,
          text: serializeMatrixDraft({ ...snapshot.draft, presentation: next.presentation ?? presentation }) });
      }
      throw issue;
    });
    // The write may outlive this panel when switching back to the ranking tab.
    const stopWarning = warnUntilSaved();
    const write = { draft: snapshot.draft, result };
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

  async function commitDraft(next: MatrixDraft): Promise<boolean> {
    return await submitDraft(next) === "saved";
  }

  async function replaceMatrix(next: MatrixDraft & { presentation: MatrixPresentation }): Promise<WriteOutcome> {
    const previous = presentationRef.current;
    presentationRef.current = next.presentation;
    setPresentation(next.presentation);
    const result = await submitDraft(next);
    if (result === "failed" && presentationRef.current === next.presentation) {
      presentationRef.current = previous;
      setPresentation(previous);
    }
    return !joined && result === "saved" && currentDraft() !== next ? "saved-in-background" : result;
  }

  return { joined, draftId, sessionKey, saved, error, setError, recovery, conflict, saveStatus, slotGeneration,
    currentDraft, switchDocument, commitDraft, replaceMatrix, presentation, presentationRef, setPresentation };
}
