import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import { Plus, RefreshCw, RotateCcw } from "lucide-react";
import { StudioHistoryButtons, StudioModeControls } from "../../studio-toolbar";
import { pinWorkDestination } from "../../work-session-headers";
import { saveFeedback } from "../../save-feedback";
import { MATRIX_PRESETS } from "./matrix-documents";
import { MatrixGalleryCopyControl } from "./matrix-gallery-copy-control";
import { derivedMatrixGalleryNotice } from "../../../../shared/charts/matrix-chart-projection";
import { NativeTableGalleryCreateControl } from "./native-table-gallery-create-control";
import { MatrixIntervalGalleryCopyControl } from "./matrix-interval-gallery-copy-control";
import { MatrixSchemePanel } from "./matrix-scheme-panel";
import { StudioMatrixPublish } from "./studio-matrix-publish";
import styles from "../../builder.module.css";
import toolbar from "../../studio-toolbar.module.css";
import type { MatrixEditorState } from "./matrix-editor-state";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import type { ModelColorsSnapshot } from "../../model-colors";

type Props = {
  view: MatrixEditorState;
  visuals: MatrixVisuals;
  previewRef: RefObject<HTMLElement | null>;
  colors: ModelColorsSnapshot["colors"];
  modeSwitch: ReactNode;
  collapsed: boolean;
  toggle: () => void;
  imageUnavailable: boolean;
};

export function MatrixToolbar({ view, visuals, previewRef, colors, modeSwitch, collapsed, toggle, imageUnavailable }: Props) {
  const { session, docs, switching, intervalReceipt, rawOnly, hasInput, unpublished, canDerive, origin, matches } = view;
  const { joined, draftId, saved, saveStatus, cellFiles, cells, conflict, setError } = session;
  const { presetId } = saved.draft;
  const { documents, activeTemplate, missing, removed, creating, pastePending, openMatrix, refreshDocuments,
    loadPreset, applyMatrixPreset, createDocument, changeJoined, createBlankTable } = docs;
  const toolbarFocus = useRef<{ button: HTMLButtonElement; work: string; current: () => boolean } | null>(null);
  function runHistory(button: HTMLButtonElement, action: () => Promise<void>) {
    if (!joined || switching) return;
    // A shortcut dispatches a click while the score input owns focus.
    if (document.activeElement === button) {
      toolbarFocus.current = { button, work: joined.id, current: pinWorkDestination(joined.library) };
    }
    void changeJoined(action);
  }
  useLayoutEffect(() => {
    if (switching) return;
    const target = toolbarFocus.current;
    toolbarFocus.current = null;
    if (!target || !document.hasFocus() || document.activeElement !== document.body || !target.current() ||
        draftId !== target.work || !target.button.isConnected) return;
    const sibling = document.getElementById(target.button.id === "studio-matrix-undo" ? "studio-matrix-redo" : "studio-matrix-undo");
    if (!target.button.disabled) target.button.focus();
    else if (sibling instanceof HTMLButtonElement && !sibling.disabled) sibling.focus();
    else document.getElementById("studio-matrix-document")?.focus();
  }, [draftId, switching]);
  // The session-wide file list may belong to another document. Cell records
  // are scoped to this library and matrix, including unmatched original axes.
  const feedback = saveFeedback(removed || saved.issue ? "failed" : saveStatus.state === "saving" ? "saving" :
    creating || pastePending ? "busy" : conflict ? "conflict" : saveStatus.state === "failed" ? "failed" :
    (joined ? joined.version : saved.raw) ? "saved" : "idle", {
    draft: hasInput,
    review: Boolean(joined && joined.id === draftId && (cellFiles.length || cells.unmatched.length || session.figures.items.length)),
  });
  const GalleryCopyControl = saved.draft.intervalTransfer ? MatrixIntervalGalleryCopyControl : MatrixGalleryCopyControl;
  const derivedGallery = derivedMatrixGalleryNotice(saved.draft);
  const galleryCopyProps = origin && { origin, disabled: !canDerive || !!derivedGallery, matches };
  const presetBlocked = rawOnly || switching || missing || !!removed;

  return <div className={styles.studioTopBar} data-format="matrix" id="studio-matrix-toolbar">
    <div className={toolbar.board}>
      <StudioModeControls id="studio-matrix-toggle-drawer" collapsed={collapsed} modeSwitch={modeSwitch}
        toggle={toggle}>
        <small id="studio-matrix-save-status" role="status" className={toolbar.status}
          data-id={joined?.id} data-version={joined?.version}
          data-state={removed || saved.issue ? "failed" : intervalReceipt ? "unconfirmed" : saveStatus.state} {...feedback.attributes}>
          {joined && (joined.version ? "v" + joined.version + " " : "未入库 · ")}
          {removed ? "原稿已删除" : intervalReceipt ? "原操作待核对" : feedback.phase === "saved" ? saveStatus.label || feedback.caption :
            feedback.caption || (joined && "编辑后保存")}
        </small>
      </StudioModeControls>
      <select id="studio-matrix-document" aria-label="打开矩阵作品" className={styles.boardSelect}
        value={draftId ?? ""} disabled={switching || !!intervalReceipt} onFocus={refreshDocuments} onPointerDown={refreshDocuments}
        onChange={(event) => openMatrix(event.target.value || null)}>
        {documents.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
      {joined && <>
        <button type="button" id="studio-matrix-refresh" disabled={switching || !!intervalReceipt}
          className={styles.chipBtn} onClick={event => runHistory(event.currentTarget, () => joined.refresh())}>
          <RefreshCw size={14} /> <span>刷新<span className={toolbar.secondary}>矩阵</span></span>
        </button>
        <StudioHistoryButtons prefix="studio-matrix"
          canUndo={!unpublished && joined.canUndo} canRedo={!unpublished && joined.canRedo}
          undo={event => runHistory(event.currentTarget, () => joined.undo())}
          redo={event => runHistory(event.currentTarget, () => joined.redo())} />
      </>}
    </div>
    <div className={toolbar.presets}>
      <select
        id="studio-matrix-preset-select" disabled={presetBlocked}
        aria-label="选择论文发布对比表预设"
        className={styles.boardSelect}
        value={presetId}
        onChange={(event) => loadPreset(event.target.value)}
      >
        {MATRIX_PRESETS.map((item) => (
          <option key={item.id} value={item.id} disabled={activeTemplate !== undefined && !item.separateDraft}>
            预设：{item.label}（{item.spec.rows.length}×{item.spec.measures.length}）
          </option>
        ))}
        {activeTemplate && <option value="return-to-main">返回主对比表</option>}
        {presetId === "custom-saved" && <option value="custom-saved">已保存的自定义表</option>}
        {presetId === "custom-blank" && <option value="custom-blank">空白自定义对比表</option>}
      </select>
      <button type="button" id="studio-matrix-reset-preset" disabled={presetBlocked} className={styles.chipBtn}
        onClick={() => applyMatrixPreset(activeTemplate?.id ?? (presetId.startsWith("custom-") ? MATRIX_PRESETS[0].id : presetId))}>
        <RotateCcw size={13} /> 重置
      </button>
      <button type="button" id="studio-matrix-new" className={styles.chipBtn} onClick={event => { if (event.detail <= 1) void createBlankTable(); }} disabled={creating || switching}>
        <Plus size={13} /> 新建
      </button>
      {origin && !rawOnly && <MatrixSchemePanel key={session.sessionKey} visuals={visuals}
        source={{ ...origin, raw: saved.raw ?? "" }} blocked={!canDerive} current={matches} />}
    </div>
    <div className={toolbar.publish}>
      {/* Keep the action hosts mounted when a new session replaces the draft. */}
      <StudioMatrixPublish handoffSession={saved.draft.privateHandoff && joined ? session : undefined}
        imageUnavailable={imageUnavailable} visuals={visuals} previewRef={previewRef} colors={colors}
        source={origin && { ...origin, kind: "matrix" }} current={matches}
        issue={saved.issue} onError={setError} creating={creating || switching} blocked={unpublished} createCopy={createDocument}>
        {galleryCopyProps && <GalleryCopyControl draft={saved.draft} {...galleryCopyProps} />}
        {galleryCopyProps && !rawOnly && saved.draft.spec.kind === "matrix" && !saved.draft.boxTransfer &&
          <NativeTableGalleryCreateControl {...galleryCopyProps} />}
        {galleryCopyProps && derivedGallery && <small role="note" id="studio-derived-gallery-notice">{derivedGallery}</small>}
      </StudioMatrixPublish>
    </div>
  </div>;
}
