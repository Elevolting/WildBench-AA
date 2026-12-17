"use client";

import { nativeFigureTableRowKey, nativeMatrixFigureColumnKey, nativeMatrixFigureUnit } from "../../shared/figure-frame";
import { withFigureFrame } from "../../shared/figure-style";
import { FigureFrameEditor } from "./figure-frame-editor";
import { readFigureAspectGeometry, readFigureViewport } from "./figure-frame-content";
import { MatrixChartChoices, MatrixStyleEditor } from "./studio/_matrix/matrix-chart-choices";
import { matrixFigureMode, matrixFigureOptions, matrixMarkerRows } from "./studio/_matrix/matrix-figure-roles";
import { type CSSProperties, type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import {
  ClipboardPaste,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
} from "lucide-react";

import { onBoardAction } from "./board-action";
import { saveFeedback } from "./save-feedback";
import { useJoinedLibrary } from "./work-session";
import { JoinedMatrices } from "./studio/_matrix/joined-matrices";
import { MATRIX_PRESETS } from "./studio/_matrix/matrix-documents";
import { useMatrixDocuments } from "./studio/_matrix/studio-matrix-documents";
import { MatrixImageNoticeRef } from "./studio/_matrix/matrix-image-notice";
import { MatrixGalleryCopyControl } from "./studio/_matrix/matrix-gallery-copy-control";
import { MatrixSchemePanel } from "./studio/_matrix/matrix-scheme-panel";
import { StudioMatrixPublish } from "./studio/_matrix/studio-matrix-publish";
import { matrixColumnActions } from "./studio/_matrix/studio-matrix-columns";
import { useMatrixEditing } from "./studio/_matrix/studio-matrix-editing";
import { MatrixRecordEditor } from "./studio/_matrix/studio-matrix-record-editor";
import { type MatrixWrite, useMatrixSession } from "./studio/_matrix/studio-matrix-session";
import { serializeMatrixDraft } from "./matrix-store";
import { downloadJson } from "./download-json";
import { useStudioDrawer } from "./use-studio-drawer";
import { useModelColors } from "./model-colors";
import { ModelLibraryPicker } from "./model-library-picker";
import { StudioHiddenRows } from "./studio-table-controls";
import { MIN_SPLIT_WIDTH, type useStudioSplitWidth } from "./use-studio-split";
import type { useMatrixPasteDrafts } from "./studio/_matrix/studio-matrix-paste-drafts";
import { MatrixRectPasteControl } from "./studio/_matrix/matrix-rect-paste-control";
import { MatrixBatchTable, useBatchPartials } from "./studio/_matrix/studio-matrix-batch-table";
import { PendingFigureNotice } from "./studio/studio-figure-recovery";
import { MatrixColumnInspector, MatrixStyleInspector } from "./studio/_matrix/studio-matrix-inspectors";
import { MatrixFigurePreview, StudioMatrixPreview } from "./studio/_matrix/studio-matrix-preview";
import { useMatrixVisuals } from "./studio/_matrix/studio-matrix-visuals";
import styles from "./builder.module.css";
import toolbar from "./studio-toolbar.module.css";
import { navigateChartTabs } from "./chart-tab-navigation";
import motion from "./motion.module.css";

const MATRIX_INSPECTOR_TABS = [["data", "数据表"], ["columns", "基准与权重"], ["style", "标题与样式"]] as const;

interface MatrixModeProps {
  modeSwitch: ReactNode;
  split: ReturnType<typeof useStudioSplitWidth>;
  initialView: "poster" | "table";
  initialId?: string;
  writes: RefObject<Map<string | null, MatrixWrite>>;
  pasteDrafts: ReturnType<typeof useMatrixPasteDrafts>;
}

export function StudioMatrixMode(props: MatrixModeProps) {
  const library = useJoinedLibrary();
  if (!library) return <MatrixEditor {...props} />;
  return <JoinedMatrixEditor {...props} library={library.identity.id} />;
}

function JoinedMatrixEditor({ library, ...props }: MatrixModeProps & { library: string }) {
  const [attempt, retry] = useState(0);
  const initialId = props.initialId;
  const [result, setResult] = useState<{ joined?: JoinedMatrices; issue?: string }>({});
  useEffect(() => {
    let active = true;
    void JoinedMatrices.open(library, initialId).then(joined => {
      if (active) setResult({ joined });
    }, error => {
      if (active) setResult({ issue: error instanceof Error ? error.message : String(error) });
    });
    return () => { active = false; };
  }, [library, initialId, attempt]);
  if (result.joined) return <MatrixEditor joined={result.joined} {...props} />;
  return <div className={styles.boardSwitcherRow}>
    {props.modeSwitch}
    {result.issue ? <>
      <span role="alert" className={styles.error}>{result.issue}</span>
      <button type="button" className={styles.chipBtn} onClick={() => { setResult({}); retry(n => n + 1); }}>重新读取</button>
    </> : <span role="status">正在读取工作库矩阵…</span>}
  </div>;
}

function MatrixEditor({ modeSwitch, split, initialView, writes, pasteDrafts, joined }: MatrixModeProps & { joined?: JoinedMatrices }) {
  const { separatorRef } = split;
  const [inspectorTab, setInspectorTab] = useState<typeof MATRIX_INSPECTOR_TABS[number][0]>("data");
  const { colors: savedModelColors, error: modelColorsError } = useModelColors();
  const session = useMatrixSession(writes, initialView, joined);
  const { cellFiles, cells, review, openCell, discardCell, retryCell } = session;
  const { draftId, saved, error, setError, recovery, conflict, saveStatus, currentDraft, commitDraft, presentation } = session;
  const unreadableList = recovery.unreadable?.raw;
  const { spec, presetId } = saved.draft;
  const [modelLibOpen, setModelLibOpen] = useState(false);
  const [batchTableOpen, setBatchTableOpen] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const partials = useBatchPartials(session);
  const previewRef = useRef<HTMLElement>(null);
  const originalCellAction = useRef<HTMLButtonElement>(null);
  const [retryingOperation, setRetryingOperation] = useState<string>();
  const [imageUnavailable, setImageUnavailable] = useState(false);
  const reportImageNotice = useCallback((notice: HTMLParagraphElement | null) => setImageUnavailable(notice !== null), []);

  const visuals = useMatrixVisuals(saved.draft, presentation, savedModelColors);
  const { hiddenCount, publication: { visibleIndices } } = visuals;
  const figure = matrixFigureOptions(presentation, visuals.comparisonProps.dark);
  const markers = matrixMarkerRows(presentation.viewMode, visibleIndices, saved.draft.appearance, visuals.publication.rankedRows);
  const {
    commitSpec, updatePresentation, updateAppearance, selectHighlight,
    savePosterSettings, saveMetricParticipation, addMetricParticipant, setRowColor, updateRow, updateCellValue,
    addRow, addPresetModel, editStableRow,
  } = useMatrixEditing(session, visibleIndices);
  const { updateMeasure, editMeasureLabel, addMeasure, removeMeasure, updateWeight, resetWeights } = matrixColumnActions(session);
  const {
    directory, documents, activeTemplate, missing, removed, creating, restoringDraft,
    notice, setNotice, matrixPasteWarnings, paste, pastePending, applyPaste, directionReview, chooseDirection,
    openMatrix, refreshDocuments, loadPreset, applyMatrixPreset, createDocument, changeJoined,
    createBlankTable, discardRecovery, restoreMatrixCopy,
  } = useMatrixDocuments(session, pasteDrafts, () => setRecordOpen(false));
  const { open: pasteOpen, text: pasteText, keepMeasures: keepPasteMeasures } = paste;
  const switching = Boolean(joined && (creating || saveStatus.state === "saving" || pastePending));
  const drawer = useStudioDrawer(undefined, joined ? {
    library: joined.library, id: joined.id, version: joined.version, sessionKey: session.sessionKey,
    draft: saved.draft, paste, review: directionReview,
    active: joined.id === draftId && inspectorTab === "data" && pasteOpen && !switching && !missing && !removed,
    batchActive: joined.id === draftId && inspectorTab === "data" && batchTableOpen && !switching &&
      !missing && !removed && saveStatus.state === "saved" && !review,
  } : undefined);
  const collapsed = drawer.collapsed;
  // A cell may publish a notice on blur between pointer down and click.
  // Keep a stable space for notices so both the toolbar and preview stay put.
  const noticesInTable = !collapsed && inspectorTab === "data" && batchTableOpen && !missing && !removed && !(joined && creating);
  const operation = review?.entry.operation;
  const failedCell = noticesInTable && !switching && !saved.issue && saveStatus.state === "failed" &&
    joined && review && operation && draftId === joined.id && operation.id === joined.id &&
    operation.library === joined.library
    ? { row: review.entry.row, column: review.entry.column, operationId: operation.operationId, action: originalCellAction }
    : undefined;
  const unpublished = Boolean(joined && (switching || recovery.files.length || cellFiles.length || saveStatus.state === "failed" || pasteText.trim()));
  // The session-wide file list may belong to another document. Cell records
  // are scoped to this library and matrix, including unmatched original axes.
  const feedback = saveFeedback(removed || saved.issue ? "failed" : saveStatus.state === "saving" ? "saving" :
    creating || pastePending ? "busy" : conflict ? "conflict" : saveStatus.state === "failed" ? "failed" :
    (joined ? joined.version : saved.raw) ? "saved" : "idle", {
    draft: partials.hasDraft || Boolean(pasteText.trim()),
    review: Boolean(joined && joined.id === draftId && (cellFiles.length || cells.unmatched.length || session.figures.items.length)),
  });

  return (
    <MatrixChartChoices visuals={visuals} library={joined?.library} work={draftId} session={session.sessionKey}>
      <div className={`${styles.studioTopBar} ${toolbar.bar}`} data-format="matrix" id="studio-matrix-toolbar">
        <div className={styles.boardSwitcherRow}>
          <div className={toolbar.mode}>
            <button
              type="button"
              id="studio-matrix-toggle-drawer"
              title={collapsed ? "展开编辑区" : "收起编辑区"}
              aria-expanded={!collapsed}
              className={styles.iconBtn}
              onClick={() => drawer.toggle(previewRef)}
            >
              {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
              <span className={styles.mobileDrawerLabel}>{collapsed ? "编辑" : "预览"}</span>
            </button>
            {modeSwitch}
            <small id="studio-matrix-save-status" role="status" className={toolbar.status}
              data-id={joined?.id} data-version={joined?.version}
              data-state={removed || saved.issue ? "failed" : saveStatus.state} {...feedback.attributes}>
              {joined && (joined.version ? "v" + joined.version + " " : "未入库 · ")}
              {removed ? "原稿已删除" : feedback.phase === "saved" ? saveStatus.label || feedback.caption :
                feedback.caption || (joined && "编辑后保存")}
            </small>
          </div>
          <select id="studio-matrix-document" aria-label="打开矩阵作品" className={styles.boardSelect}
            value={draftId ?? ""} disabled={switching} onFocus={refreshDocuments} onPointerDown={refreshDocuments}
            onChange={(event) => openMatrix(event.target.value || null)}>
            {documents.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
          {joined && <>
            <button type="button" id="studio-matrix-refresh" disabled={switching}
              className={styles.chipBtn} onClick={() => void changeJoined(() => joined.refresh())}>刷新矩阵</button>
            <button type="button" id="studio-matrix-undo" disabled={unpublished || !joined.canUndo}
              className={styles.chipBtn} onClick={() => void changeJoined(() => joined.undo())}>撤销</button>
            <button type="button" id="studio-matrix-redo" disabled={unpublished || !joined.canRedo}
              className={styles.chipBtn} onClick={() => void changeJoined(() => joined.redo())}>重做</button>
          </>}
          <select
            id="studio-matrix-preset-select" disabled={switching || missing || Boolean(removed)}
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
          <button type="button" id="studio-matrix-reset-preset" disabled={switching || missing || Boolean(removed)} className={styles.chipBtn}
            onClick={() => applyMatrixPreset(activeTemplate?.id ?? (presetId.startsWith("custom-") ? MATRIX_PRESETS[0].id : presetId))}>
            <RotateCcw size={13} /> 重置
          </button>
          <button type="button" id="studio-matrix-new" className={styles.chipBtn} onClick={event => { if (event.detail <= 1) void createBlankTable(); }} disabled={creating || switching}>
            <Plus size={13} /> 新建
          </button>
        </div>
        <div className={styles.toolRow}>
          {/* Keep the action hosts mounted when a new matrix session replaces the current draft. */}
          <StudioMatrixPublish imageUnavailable={imageUnavailable} visuals={visuals} previewRef={previewRef} colors={savedModelColors}
            source={joined && { library: joined.library, kind: "matrix", id: joined.id, version: joined.version }}
            current={source => joined?.library === source.library && joined.id === source.id && draftId === source.id &&
              joined.version === source.version && currentDraft() === saved.draft}
            issue={saved.issue} onError={setError} creating={creating || switching} blocked={unpublished} createCopy={createDocument} />
          {joined && <MatrixGalleryCopyControl draft={saved.draft}
            origin={{library:joined.library,id:joined.id,version:joined.version}}
            disabled={Boolean(!joined.version || joined.id!==draftId || !saved.raw || saved.issue || missing || removed ||
              unpublished || partials.hasDraft || cells.unmatched.length || cells.issue || review || directionReview ||
              restoringDraft || pasteText || saveStatus.state!=="saved")}
            matches={source=>joined.library===source.library&&joined.id===source.id&&draftId===source.id&&
              joined.version===source.version&&currentDraft()===saved.draft} />}
        </div>
      </div>

      {joined && <MatrixSchemePanel key={session.sessionKey} visuals={visuals}
        source={{ library: joined.library, id: joined.id, version: joined.version, raw: saved.raw ?? "" }}
        blocked={Boolean(!joined.version || joined.id !== draftId || !saved.raw || saved.issue || missing || removed ||
          unpublished || partials.hasDraft || cells.unmatched.length ||
          cells.issue || review || restoringDraft || directionReview || pasteText || saveStatus.state !== "saved")}
        current={source => joined.library === source.library && joined.id === source.id && joined.version === source.version &&
          currentDraft() === saved.draft} />}
      {partials.shelf(Boolean(switching || review || cellFiles.length || saveStatus.state !== "saved" || missing || removed || saved.issue),
        (r, c) => {
          drawer.expand();
          setInspectorTab("data");
          setBatchTableOpen(true);
          requestAnimationFrame(() => document.getElementById(`studio-matrix-score-${r}-${c}`)?.focus());
        })}
      {!noticesInTable && partials.notices}
      {error && <p id="studio-matrix-error" className={styles.error} role="alert">{error}</p>}
      {directory.issue && <p className={styles.error} role="alert">读取矩阵作品列表失败。{directory.issue}</p>}
      {modelColorsError && <p id="studio-matrix-model-colors-error" className={styles.error} role="alert">{modelColorsError}</p>}
      {conflict && !removed && (
        <button type="button" id="studio-matrix-reload-draft" className={styles.chipBtn} onClick={() => openMatrix(draftId)}>
          读取最新草稿
        </button>
      )}
      {recovery.issue && <p id="studio-matrix-recovery-warning" className={styles.error} role="alert">
        {recovery.issue}
        {recovery.unreadable && "新待保存稿仅保留在当前页面内存中，刷新或关闭前请及时下载或保存为独立副本。"}
        {typeof unreadableList === "string" && (
          <button type="button" id="studio-matrix-export-recovery-list" className={styles.chipBtn}
            onClick={() => downloadJson(unreadableList, "matrix-recovery-list.json")}>
            下载清单原文
          </button>
        )}
      </p>}
      <PendingFigureNotice recovery={session.figures} saved={saved.draft.presentation?.figureStyle}
        busy={Boolean(switching || missing || removed || saved.issue || partials.hasDraft || cellFiles.length ||
          recovery.files.length || pasteText.trim() || (saveStatus.state === "failed" && !session.failedFigure))}
        retry={item => session.applyFigure(item.intent.after ?? undefined, item)} clear={session.clearFigure} />
      {cells.issue && <div className={styles.error} role="alert" id="studio-matrix-cell-warning">
        {cells.issue}
        {cells.unmatched.map((text, i) => <button type="button" className={styles.chipBtn} key={i}
          onClick={() => downloadJson(text, "matrix-cell-change.json")}>下载未匹配的数值记录 {i + 1}</button>)}
      </div>}
      {cellFiles.map((file, index) => {
        const { row, column, original, target, operation } = file.entry;
        const retryingHere = retryingOperation === operation.operationId;
        const r = file.draft.rowIds!.indexOf(row);
        const c = file.draft.columnIds!.indexOf(column);
        return <div key={operation.operationId} className={styles.error} id={`studio-matrix-pending-${index}`}
          data-work-id={operation.id} data-version={operation.baseVersion} data-row-id={row} data-column-id={column}>
          <span>待核对 · v{operation.baseVersion} · {file.draft.spec.rows[r].name} / {file.draft.spec.measures[c].label}：
            原值 {original ?? "缺测"}，待保存 {target ?? "缺测"}。{file.issue}</span>
          <button type="button" id={`studio-matrix-export-unsaved-${index}`} className={styles.chipBtn}
            onClick={() => downloadJson(serializeMatrixDraft(file.draft), "matrix-draft-unsaved.json")}>下载未保存稿</button>
          {/* Restoring the second row can put Retry under the same pointer. */}
          {review === file ?
            <button type="button" id={`studio-matrix-retry-unsaved-${index}`} className={styles.chipBtn}
              disabled={switching && !retryingHere} aria-disabled={retryingHere || undefined} aria-busy={retryingHere || undefined}
              style={retryingHere ? { cursor: "progress" } : undefined}
              ref={originalCellAction} data-operation-id={operation.operationId}
              onKeyDown={event => {
                if ((event.key === "Enter" || event.key === " ") && (retryingHere || event.repeat)) event.preventDefault();
              }}
              onClick={onBoardAction(() => {
                // Keep the initiating control focused while checking its own
                // operation, without admitting another activation before render.
                if (switching || retryingHere || writes.current.has(operation.id)) return;
                setRetryingOperation(operation.operationId);
                void retryCell(file).finally(() => {
                  setRetryingOperation(current => current === operation.operationId ? undefined : current);
                });
              })}>{retryingHere ? "核对中…" : "核对并重试原表"}</button> :
            <button type="button" id={`studio-matrix-open-unsaved-${index}`} className={styles.chipBtn} disabled={switching}
              onClick={onBoardAction(() => openCell(file))}>恢复到编辑区</button>}
          <button type="button" id={`studio-matrix-discard-unsaved-${index}`} className={styles.chipBtn} disabled={switching}
            onClick={event => { if (event.detail <= 1) discardCell(file); }}>清除本条暂存</button>
        </div>;
      })}
      {recovery.files.map((file, index) => (
        <div key={index} className={styles.error}>
          {file.deletedId
            ? <span id={file.deletedId === draftId ? "studio-matrix-deleted" : undefined}>「{file.title}」已在其他标签页删除。可将本页内容保存为副本。</span>
            : <span>「{file.title}」有待保存的更改。</span>}
          <button type="button" id={`studio-matrix-export-unsaved-${index + cellFiles.length}`} className={styles.chipBtn}
            onClick={() => downloadJson(file.text, "matrix-draft-unsaved.json")}>
            下载未保存稿
          </button>
          <button type="button" id={`studio-matrix-restore-unsaved-${index + cellFiles.length}`} className={styles.chipBtn}
            disabled={creating || restoringDraft !== null} onClick={() => void restoreMatrixCopy(file)}>
            {restoringDraft === file ? "正在保存…" : "保存为独立副本"}
          </button>
          <button type="button" id={`studio-matrix-discard-unsaved-${index + cellFiles.length}`} className={styles.chipBtn}
            disabled={creating || restoringDraft !== null} onClick={event => { if (event.detail <= 1) discardRecovery(file); }}>
            {file.deletedId && pasteDrafts.read(file.deletedId).text.trim() ? "清除待保存稿和粘贴内容" : "清除待保存稿"}
          </button>
        </div>
      ))}
      {saved.issue !== null && !removed && (
        <div className={styles.error} role="alert">
          <p>{!missing && "本地草稿无法读取，原稿已保留。"}{saved.issue}</p>
          {saved.raw !== null && <button type="button" id="studio-matrix-export-recovery" className={styles.chipBtn}
            onClick={() => { if (saved.raw !== null) downloadJson(saved.raw, "matrix-draft-recovery.json"); }}>
            下载原稿
          </button>}
        </div>
      )}
      {notice && (
        <div className={styles.notice}>
          <span>{notice}</span>
          {matrixPasteWarnings.length > 0 && <details id="studio-matrix-paste-warnings">
            <summary>{matrixPasteWarnings.length} 条粘贴提示</summary>
            <ul>{matrixPasteWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
          </details>}
          <button type="button" className={styles.chipBtn} onClick={() => setNotice("")}>知道了</button>
        </div>
      )}

      <div hidden={missing} inert={Boolean(removed || (joined && creating))}
        className={`${styles.studioGrid} ${motion.panelSwitch} ${collapsed ? styles.studioGridCollapsed : ""}`}
        style={!collapsed ? ({ "--studio-left-width": `${split.width}px` } as CSSProperties) : undefined}
      >
        {!collapsed && (
          <div className={`${styles.studioEditorPane} ${motion.detailReveal}`} onFocusCapture={drawer.remember}>
            <div className={styles.studioInspectorTabs} role="tablist" aria-label="对比表编辑面板" onKeyDown={navigateChartTabs}>
              {MATRIX_INSPECTOR_TABS.map(([id, label]) => (
                <button key={id} id={`studio-matrix-inspector-${id}`} type="button" role="tab" className={motion.interactivePill}
                  aria-selected={inspectorTab === id} tabIndex={inspectorTab === id ? 0 : -1} onClick={() => setInspectorTab(id)}>{label}</button>
              ))}
            </div>
            {inspectorTab === "data" && (
              <section className={`${styles.editorSection} ${motion.panelSwitch}`}>
                <div className={styles.editorActionHeader}>
                  <h3>数据表 · {spec.rows.length} 行</h3>
                  <div className={styles.toolRow}>
                    <StudioHiddenRows id="studio-matrix-show-all" count={hiddenCount} onShowAll={() => commitSpec(current => ({
                      ...current, rows: current.rows.map(row => row.hidden ? { ...row, hidden: undefined } : row),
                    }))} />
                    <button type="button" id="studio-matrix-edit-models" className={styles.presetApplyBtn}
                      aria-haspopup="dialog" onClick={() => setRecordOpen(true)}>编辑模型 / Agent</button>
                    <button type="button" id="studio-matrix-toggle-batch-table" className={styles.chipBtn}
                      aria-expanded={batchTableOpen} aria-controls={batchTableOpen ? "studio-matrix-batch-table" : undefined}
                      onClick={() => setBatchTableOpen(open => !open)}>
                      {batchTableOpen ? "收起批量表格" : "批量表格"}
                    </button>
                    <button type="button" id="studio-matrix-add-row" className={styles.chipBtn} onClick={addRow}>
                      <Plus size={13} /> 添加模型行
                    </button>
                    <button type="button" id="studio-matrix-open-model-library" className={styles.chipBtn} onClick={() => setModelLibOpen(true)}>
                      模型库
                    </button>
                    <button type="button" id="studio-matrix-toggle-paste" className={styles.chipBtn} aria-expanded={pasteOpen} onClick={() => pasteDrafts.change(draftId, { open: !pasteOpen })}>
                      <ClipboardPaste size={13} /> {pasteOpen ? "收起粘贴" : "批量粘贴"}
                    </button>
                  </div>
                </div>
                {pasteOpen && (
                  <div className={`${motion.stackedContent} ${motion.detailReveal}`}>
                    <textarea
                      id="studio-matrix-paste-input"
                      className={styles.pasteBox}
                      value={pasteText}
                      onChange={(e) => pasteDrafts.change(draftId, { text: e.target.value })}
                      placeholder={"直接粘贴论文表格或 Excel（首行为表头，如：模型, 厂商, AIME 2025, GPQA, SWE-bench）"}
                    />
                    {directionReview && <fieldset id="studio-matrix-paste-review" disabled={pastePending}>
                      <legend>请先确认以下指标的计分方向，原表尚未替换</legend>
                      <div className={styles.toolRow}>
                        {directionReview.parsed.reviewColumns?.map(i => <label key={i}>
                          {directionReview.parsed.measures[i].label}
                          <select id={"studio-matrix-paste-direction-" + i} value={directionReview.choices[i] ?? ""}
                            onChange={e => chooseDirection(i, e.target.value)}>
                            <option value="" disabled>请选择方向</option>
                            <option value="higher">越高越好</option>
                            <option value="lower">越低越好</option>
                          </select>
                        </label>)}
                      </div>
                    </fieldset>}
                    <div className={styles.toolRow}>
                      <label className={styles.chipBtn}>
                        <input id="studio-matrix-paste-keep-measures" type="checkbox" checked={keepPasteMeasures}
                          onChange={event => pasteDrafts.change(draftId, { keepMeasures: event.target.checked })} /> 保留同名指标的单位、方向和权重
                      </label>
                      <button type="button" id="studio-matrix-paste-apply" className={styles.presetApplyBtn} onClick={applyPaste}
                        disabled={pastePending || directionReview?.parsed.reviewColumns?.some(i => !directionReview.choices[i])}>
                        {pastePending ? "正在导入…" : directionReview ? "确认方向并替换当前对比表" : "解析并替换当前对比表"}
                      </button>
                    </div>
                    <small>表头明示的列设置优先。其余列按勾选项沿用同名设置，或按列名和数值识别；无法判定时请先选择方向。计分列默认权重 50。</small>
                  </div>
                )}
                {batchTableOpen && <MatrixRectPasteControl key={session.sessionKey} draft={saved.draft}
                  scope={{ library: joined?.library, work: draftId, version: joined?.version }}
                  disabled={Boolean(switching || missing || removed || review || partials.hasDraft || saved.issue || saveStatus.state !== "saved")}
                  commit={(next, expected) => {
                    if (!joined || joined.library !== expected.library || joined.id !== expected.work ||
                        joined.version !== expected.version || currentDraft() !== saved.draft) return Promise.resolve(false);
                    return commitDraft(next);
                  }}>
                  <MatrixBatchTable partial={partials.cell} visuals={visuals} colorKey={draftId ?? presetId}
                  failedCell={failedCell}
                  actions={{ editMeasureLabel, updateRow, setRowColor, updateCellValue, editStableRow,
                    currentProvider: index => currentDraft().spec.rows[index]?.provider }} />
                </MatrixRectPasteControl>}
                {noticesInTable && joined && (
                  <div role="region" aria-label="批量表格输入提示" tabIndex={0}
                    style={{ blockSize: "4.5em", minInlineSize: 0, overflow: "auto", overflowWrap: "anywhere",
                      display: "grid", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "start" }}>
                    {partials.notices.length ? partials.notices :
                      <small>离开单元格时保存有效数值。清空表示缺测；按 Esc 放弃当前输入。</small>}
                  </div>
                )}
              </section>
            )}
            {inspectorTab === "columns" && <MatrixColumnInspector key={session.sessionKey} visuals={visuals} draftId={draftId}
              actions={{ addMeasure, removeMeasure, editMeasureLabel, updateMeasure, resetWeights, updateWeight,
                updatePresentation, setError, updateScoring: patch => commitDraft({ ...currentDraft(), ...patch }) }} />}
            {inspectorTab === "style" && <section className={styles.editorSection}>
              <h3>颜色与样式</h3>
              <FigureFrameEditor owner={`matrix:${draftId ?? presetId}`} libraryId={joined?.library} revision={joined?.version}
                value={presentation.figureStyle?.frame}
                slotExportHead={joined?.version && joined.id === draftId ? {
                  library: joined.library, kind: "matrix", id: joined.id, version: joined.version,
                } : undefined}
                nativeMatrixTable={presentation.viewMode === "table"}
                readAspectInk={presentation.viewMode === "table" ? () => readFigureAspectGeometry(previewRef.current) : undefined}
                readAspectViewport={presentation.viewMode === "table" ? () => readFigureViewport(previewRef.current) : undefined}
                tableRows={presentation.viewMode === "table" ? saved.draft.spec.rows.flatMap((row, index) => {
                  const key = nativeFigureTableRowKey(saved.draft.rowIds?.[index]);
                  return key ? [{ key, label: row.name + " · " + row.provider }] : [];
                }) : undefined}
                rankMeasures={presentation.viewMode === "table" ? saved.draft.spec.measures.flatMap((m, i) => {
                  const key = nativeMatrixFigureColumnKey(saved.draft.columnIds?.[i], m);
                  return key ? [{ key, label: m.label, unit: nativeMatrixFigureUnit(m), numeric: m.format !== "date" }] : [];
                }) : undefined}
                renderPreview={presentation.viewMode === "table" ?
                  (frame, placement, referenceWidth) => <MatrixFigurePreview source={visuals} style={withFigureFrame(presentation.figureStyle, frame)} placement={placement} referenceWidth={referenceWidth} /> : undefined}
                disabled={Boolean(unpublished || missing || removed || conflict || saved.issue || partials.hasDraft)}
                onApply={frame => {
                  if (session.applyFigure(withFigureFrame(presentation.figureStyle, frame)) === false) {
                    throw new Error("矩阵仍有未完成的保存，请确认后再应用外框。");
                  }
                }} />
              <MatrixStyleEditor onOpen={drawer.expand} groups={presentation.viewMode === "group" ? saved.draft.spec.measures : undefined}
                workKey={`matrix:${draftId ?? presetId}`} workTitle={saved.draft.spec.title} libraryId={joined?.library}
                revision={joined?.version} confirmedUndo={session.figures.confirmedUndo}
                {...figure} value={presentation.figureStyle}
                mode={matrixFigureMode(presentation.viewMode, visuals.publication.rankedRows.length)}
                rows={figure.mode !== "matrix" ? undefined : saved.draft.rowIds?.map((id, i) => {
                  const pinnedColor = saved.draft.appearance.rowColorOverrides[`row-${i}`];
                  const offPlot = markers.has(i) ? undefined : saved.draft.spec.rows[i].hidden
                    ? "请先在批量表格显示此行，再选择它改色。"
                    : "请先切换到「论文对比大表」，再选择它改色。";
                  return { id, label: visuals.rowLabels[i], offPlot, pinnedColor, originalColor: pinnedColor ?? visuals.baseRowColors[i] };
                })}
                renderPreview={style => <MatrixFigurePreview source={visuals} style={style} />}
                disabled={Boolean(unpublished || missing || removed || conflict || saved.issue || partials.hasDraft)}
                onApply={next => session.applyFigure(next)} />
              {figure.mode === "ink" && <small>强调色用于最高分曲线。曲线随权重显示当时的最高分，并不固定代表某个模型。</small>}
              {figure.mode === "palette" && <small>色板在本图中表示{presentation.viewMode === "coverage" ? "参评状态" : "名次区间"}，单行颜色仅在按模型着色的图中显示。</small>}
              {presentation.figureStyle?.localOnly && <small>只覆盖指定行，其余模型沿用原皮肤与配色。</small>}
              {presentation.figureStyle?.applied && <small>只应用手动调整的样式，其余沿用原皮肤与配色。</small>}
              {presentation.figureStyle && !presentation.figureStyle.localOnly && !presentation.figureStyle.applied && <small>作品样式优先于皮肤。单行覆盖优先于原行色和色板。恢复默认可重新使用原设置。</small>}
            </section>}
            {inspectorTab === "style" && <MatrixStyleInspector key={session.sessionKey} visuals={visuals}
              actions={{ updatePresentation, updateAppearance, selectHighlight,
                updateMetadata: patch => commitSpec(current => ({ ...current, ...patch })) }} />}
          </div>
        )}

        {!collapsed && (
          <div
            id="studio-matrix-split-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整左右分区宽度（双击恢复默认）"
            aria-valuenow={split.width}
            aria-valuemin={MIN_SPLIT_WIDTH}
            aria-valuemax={split.maximum}
            ref={separatorRef}
            tabIndex={0}
            className={styles.studioResizer}
            data-dragging={split.isDragging}
            title="左右拖动调节编辑区宽度，双击恢复默认"
            onPointerDown={split.handlePointerDown}
            onDoubleClick={split.handleDoubleClick}
            onKeyDown={split.handleKeyDown}
          />
        )}
        <MatrixImageNoticeRef.Provider value={reportImageNotice}>
          <StudioMatrixPreview visuals={visuals} previewRef={previewRef} library={joined?.library} work={draftId}
            actions={{ updatePresentation, updateAppearance, savePosterSettings, saveMetricParticipation,
              addMetricParticipant, updateCellValue }} />
        </MatrixImageNoticeRef.Provider>
      </div>
      {modelLibOpen && <ModelLibraryPicker mode="matrix" onAdd={addPresetModel} onClose={() => setModelLibOpen(false)} />}
      {recordOpen && spec.rows.length > 0 && <MatrixRecordEditor key={session.sessionKey} session={session}
        updateRow={updateRow} onClose={() => setRecordOpen(false)} />}
    </MatrixChartChoices>
  );
}
