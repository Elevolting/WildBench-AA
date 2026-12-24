import { useLayoutEffect, useRef, useState } from "react";
import { importedMatrixInfo, type ParsedMatrixResult } from "../../../../shared/matrix-import";
import { matrixDocumentOptions } from "./matrix-directory";
import { MATRIX_PRESETS, createBlankDraft, createDraft, readMatrixDirectory, readMatrixDocument } from "./matrix-documents";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { requestMatrixImport } from "../../local-api";
import { replacementPresentation } from "../../../../shared/matrix-presentation";
import type { RecoveryFile } from "../../matrix-recovery";
import { saveSavedMatrix, type MatrixDraft } from "../../matrix-store";
import type { useMatrixPasteDrafts } from "./studio-matrix-paste-drafts";
import type { MatrixSession } from "./studio-matrix-session";
import { isIntervalMatrixWorkText } from "../../../../shared/matrix-interval-work";
import { readStudioIntervalMatrix } from "./studio-interval-work";
import { checkArtworkImages } from "../../matrix-artwork";

export function useMatrixDocuments(session: MatrixSession, pasteDrafts: ReturnType<typeof useMatrixPasteDrafts>, resetSelection: () => void) {
  const { joined, draftId, saved, setError, recovery, slotGeneration, switchDocument, currentDraft,
    replaceMatrix, presentationRef } = session;
  const { spec } = saved.draft;
  const activeTemplate = joined ? undefined : MATRIX_PRESETS.find(item => item.id === draftId && item.separateDraft);
  const [notice, setNotice] = useState("");
  const [directory, setDirectory] = useState(() => joined ? { documents: [], issue: null } : readMatrixDirectory());
  const creatingDocument = useRef(false);
  const [creating, setCreating] = useState(false);
  useUnsavedWarning(Boolean(joined && creating));
  const [restoringDraft, setRestoringDraft] = useState<RecoveryFile | null>(null);
  const paste = pasteDrafts.read(draftId);
  const { open: pasteOpen, text: pasteText, keepMeasures: keepPasteMeasures } = paste;
  const missing = Boolean(saved.issue && saved.raw === null && draftId?.startsWith("work-"));
  const removed = recovery.files.find(file => file.deletedId === draftId);
  const documents = joined
    ? [...joined.documents.filter(row => row.id !== joined.id), { id: joined.id, title: spec.title }]
      .map(row => ({ id: row.id, title: row.title + " · " + row.id.slice(-6) }))
    : matrixDocumentOptions(directory.documents, {
    id: draftId ?? "", title: removed?.title ?? (missing ? "找不到该作品" : spec.title),
  });
  const pasteRequest = useRef<AbortController | null>(null);
  const [pastePending, setPastePending] = useState(false);
  const [pendingReview, setPendingReview] = useState<{
    paste: typeof paste; draft: MatrixDraft; generation: number; sessionKey: number; parsed: ParsedMatrixResult;
    choices: Partial<Record<number, "higher" | "lower">>;
  } | null>(null);
  // A change to the clipboard draft (even changing back), options or worksheet
  // must never apply directions to the wrong columns or replace a newer draft.
  const directionReview = pendingReview && pendingReview.paste === paste && pendingReview.draft === saved.draft &&
    pendingReview.sessionKey === session.sessionKey ? pendingReview : null;
  function chooseDirection(index: number, choice: string) {
    if (!directionReview || !directionReview.parsed.reviewColumns?.includes(index)) return;
    if (choice !== "higher" && choice !== "lower") return;
    setPendingReview({ ...directionReview, choices: { ...directionReview.choices, [index]: choice } });
  }
  useLayoutEffect(() => () => {
    pasteRequest.current?.abort();
  }, [draftId, pasteOpen, pasteText, keepPasteMeasures, removed]);
  const [matrixPasteWarnings, setMatrixPasteWarnings] = useState<string[]>([]);

  function showMatrix(id: string | null) {
    pasteRequest.current?.abort();
    resetSelection();
    setPendingReview(null);
    pasteRequest.current = null;
    setPastePending(false);
    creatingDocument.current = false;
    setCreating(false);
    setRestoringDraft(null);
    setMatrixPasteWarnings([]);
    switchDocument(id);
    setNotice("");
  }

  async function changeJoined(action: () => Promise<void>) {
    if (!joined || creatingDocument.current || session.saveStatus.state === "saving") return;
    creatingDocument.current = true;
    setCreating(true);
    const generation = slotGeneration.current;
    try {
      await action();
      if (slotGeneration.current === generation) showMatrix(joined.id);
    } catch (error) {
      if (slotGeneration.current === generation) setError(error instanceof Error ? error.message : String(error));
    } finally {
      if (slotGeneration.current === generation) {
        creatingDocument.current = false;
        setCreating(false);
      }
    }
  }

  function openMatrix(id: string | null) {
    if (!joined) return showMatrix(id);
    void changeJoined(() => id ? joined.select(id) : joined.refresh());
  }

  function refreshDocuments() {
    if (!joined) setDirectory(readMatrixDirectory());
  }

  async function createDocument(draft: MatrixDraft, deletedId?: string): Promise<boolean> {
    if (draft.privateHandoff) throw new TypeError("私有交接作品不能作为普通副本恢复；请在作品中心核对原交接记录。");
    if (creatingDocument.current || (joined && session.saveStatus.state === "saving")) return false;
    creatingDocument.current = true;
    setCreating(true);
    const generation = slotGeneration.current;
    try {
      const id = `work-${crypto.randomUUID()}`;
      if (joined) await joined.create(id, draft);
      else await saveSavedMatrix(draft, id, null);
      if (deletedId) pasteDrafts.transfer(deletedId, id);
      if (slotGeneration.current === generation) showMatrix(id);
      refreshDocuments();
      return true;
    } finally {
      if (slotGeneration.current === generation) {
        creatingDocument.current = false;
        setCreating(false);
      }
    }
  }

  async function restoreMatrixCopy(file: RecoveryFile) {
    const generation = slotGeneration.current;
    setRestoringDraft(file);
    setError("");
    try {
      const interval = joined && isIntervalMatrixWorkText(file.text);
      const draft = interval ? readStudioIntervalMatrix(file.text) : await readMatrixDocument(file.text);
      if (interval && draft.artwork) await checkArtworkImages(draft.artwork);
      if (generation !== slotGeneration.current) return;
      if (await createDocument(draft, file.deletedId)) recovery.discard(file);
    } catch (error) {
      if (generation === slotGeneration.current) setError(`无法保存待恢复的矩阵副本。${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (generation === slotGeneration.current) setRestoringDraft(null);
    }
  }

  function discardRecovery(file: RecoveryFile) {
    if (file.deletedId) {
      pasteDrafts.finish(file.deletedId, pasteDrafts.read(file.deletedId));
      if (file.deletedId === draftId) openMatrix(null);
      refreshDocuments();
    }
    recovery.discard(file);
  }

  async function applyMatrixPreset(id: string) {
    if (currentDraft().intervalTransfer) { setError("私有区间矩阵不能用预设替换。请新建独立作品。"); return; }
    const found = MATRIX_PRESETS.find((item) => item.id === id);
    if (!found) return;
    const viewMode = found.spec.kind === "stack" ? "raw-stack"
      : found.id === "release-pass1-vs-cons" ? "overlay-gain"
      : found.separateDraft ? "table" : presentationRef.current.viewMode;
    const next = { ...createDraft(found.spec, found.id), presentation: replacementPresentation(presentationRef.current, viewMode) };
    if (await replaceMatrix(next) !== "saved") return;
    resetSelection();
    setMatrixPasteWarnings([]);
    setNotice("");
  }

  function loadPreset(id: string) {
    if (id === "return-to-main") {
      openMatrix(null);
      return;
    }
    const template = MATRIX_PRESETS.find((item) => item.id === id && item.separateDraft);
    if (template && !joined) {
      openMatrix(template.id);
      return;
    }
    applyMatrixPreset(id);
  }

  async function createBlankTable() {
    const generation = slotGeneration.current;
    try {
      await createDocument(createBlankDraft());
    } catch (issue) {
      if (generation === slotGeneration.current) setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  async function applyPaste() {
    if (currentDraft().intervalTransfer) { setError("私有区间矩阵不接受整表粘贴替换。"); return; }
    if (pasteRequest.current) return;
    const controller = new AbortController();
    pasteRequest.current = controller;
    setPastePending(true);
    const generation = slotGeneration.current;
    const draft = currentDraft();
    const isCurrent = () => !controller.signal.aborted && slotGeneration.current === generation;
    setError("");
    setNotice("");
    setMatrixPasteWarnings([]);
    try {
      if (directionReview && (directionReview.generation !== generation || directionReview.draft !== draft)) {
        setPendingReview(null);
        setNotice("对比表已修改，请重新解析粘贴内容。");
        return;
      }
      const parsed = directionReview?.parsed ?? await requestMatrixImport(keepPasteMeasures
        ? { rawText: pasteText, measures: draft.spec.measures, weights: draft.weights }
        : { rawText: pasteText }, controller.signal);
      if (!isCurrent()) return;
      if (currentDraft() !== draft) {
        setNotice("解析期间对比表已修改，未替换数据。请核对后重新导入。");
        return;
      }
      if (parsed.reviewColumns?.length && !directionReview) {
        setPendingReview({ paste, generation, sessionKey: session.sessionKey, draft, parsed, choices: {} });
        return;
      }
      if (parsed.reviewColumns?.some(i => !directionReview?.choices[i])) return;
      const measures = parsed.measures.map((measure, i) => ({
        ...measure, better: directionReview?.choices[i] ?? measure.better,
      }));
      const next = { ...importedMatrixInfo, measures, rows: parsed.rows };
      const presentation = replacementPresentation(presentationRef.current,
        presentationRef.current.viewMode === "poster" ? "poster" : "table");
      const base=createDraft(next,"custom-saved"), exchange=parsed.participantExchange;
      const replacement = { ...base, weights:parsed.weights, presentation, ...(exchange&&{
        ...(exchange.rowIds&&{rowIds:exchange.rowIds}), ...(exchange.columnIds&&{columnIds:exchange.columnIds}),
        appearance:{...base.appearance,participation:exchange.participation},
      }) };
      const outcome = await replaceMatrix(replacement);
      if (outcome === "failed") return;
      // A completed background write may clear its submitted buffer, never subsequent typing.
      setPendingReview(current => current === directionReview ? null : current);
      pasteDrafts.finish(draftId, paste);
      if (outcome !== "saved" || !isCurrent()) return;
      resetSelection();
      const retained = parsed.retainedColumns > 0 ? `已保留 ${parsed.retainedColumns} 列同名指标的设置。` : "";
      setMatrixPasteWarnings(parsed.warnings);
      setNotice(`已保存 ${parsed.rows.length} 行 × ${parsed.measures.length} 列基准数据。${retained}`);
    } catch (issue) {
      if (isCurrent()) setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      if (pasteRequest.current === controller) {
        pasteRequest.current = null;
        setPastePending(false);
      }
    }
  }

  return {
    directory, documents, activeTemplate, missing, removed, creating, restoringDraft,
    notice, setNotice, matrixPasteWarnings, paste, pastePending, applyPaste, directionReview, chooseDirection,
    openMatrix, refreshDocuments, loadPreset, applyMatrixPreset, createDocument, changeJoined,
    createBlankTable, discardRecovery, restoreMatrixCopy,
  };
}
