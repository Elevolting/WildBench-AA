"use client";

import { nativeFigureTableRowKey, nativeMatrixFigureColumnKey, nativeMatrixFigureUnit } from "../../shared/figure-frame";
import { withFigureFrame } from "../../shared/figure-style";
import { FigureFrameEditor } from "./figure-frame-editor";
import { readFigureAspectGeometry, readFigureViewport } from "./figure-frame-content";
import { MatrixChartChoices, MatrixStyleEditor } from "./studio/_matrix/matrix-chart-choices";
import { matrixFigureMode, matrixFigureOptions, matrixMarkerRows } from "./studio/_matrix/matrix-figure-roles";
import { type CSSProperties, type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ClipboardPaste, Plus, RefreshCw, RotateCcw } from "lucide-react";
import { StudioHistoryButtons, StudioModeControls } from "./studio-toolbar";

import { pinWorkDestination } from "./work-session-headers";
import { onBoardAction } from "./board-action";
import { saveFeedback } from "./save-feedback";
import { useJoinedLibrary } from "./work-session";
import { JoinedMatrices } from "./studio/_matrix/joined-matrices";
import { IntervalReceiptNotice } from "./studio/_matrix/studio-interval-receipt-notice";
import { MATRIX_PRESETS } from "./studio/_matrix/matrix-documents";
import { useMatrixDocuments } from "./studio/_matrix/studio-matrix-documents";
import { MatrixImageNoticeRef } from "./studio/_matrix/matrix-image-notice";
import { MatrixGalleryCopyControl } from "./studio/_matrix/matrix-gallery-copy-control";
import { derivedMatrixGalleryNotice } from "../../shared/charts/matrix-chart-projection";
import { NativeTableGalleryCreateControl } from "./studio/_matrix/native-table-gallery-create-control";
import { MatrixIntervalGalleryCopyControl } from "./studio/_matrix/matrix-interval-gallery-copy-control";
import { MatrixSchemePanel } from "./studio/_matrix/matrix-scheme-panel";
import { StudioMatrixPublish } from "./studio/_matrix/studio-matrix-publish";
import { matrixColumnActions } from "./studio/_matrix/studio-matrix-columns";
import { useMatrixEditing } from "./studio/_matrix/studio-matrix-editing";
import { FixedSideFrozenPanel } from "./studio/fixed-side-frozen-panel";
import {FrozenGainOriginDetails} from "./studio/gain-work-controls";
import {matrixGainTarget} from "./studio/participant-gain-target";
import { fixedMatrixTarget } from "./studio/fixed-side-source-target";
import { ParticipantTools } from "./studio/participant-add-control";
import { matrixParticipantTarget } from "./studio/participant-add-target";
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
import { EntrantJump, useEntrantNavigation } from "./studio/entrant-navigation";
import { MatrixBatchTable, useBatchPartials } from "./studio/_matrix/studio-matrix-batch-table";
import { PendingFigureNotice } from "./studio/studio-figure-recovery";
import { MatrixColumnInspector, MatrixStyleInspector } from "./studio/_matrix/studio-matrix-inspectors";
import { MatrixFigurePreview, StudioMatrixPreview } from "./studio/_matrix/studio-matrix-preview";
import { matrixPreviewPropertyScope, type MatrixPreviewPropertiesTarget } from "./studio/_matrix/matrix-preview-context";
import contextStyle from "./studio/_matrix/matrix-preview-properties.module.css";
import { StudioIntervalMatrixView } from "./studio/_matrix/studio-interval-matrix-view";
import { MatrixNativeEditor } from "./studio/_matrix/studio-matrix-native-source";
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
  return <JoinedMatrixEditor key={JSON.stringify([library.identity.id, props.initialId])} {...props} library={library.identity.id} />;
}

function JoinedMatrixEditor({ library, ...props }: MatrixModeProps & { library: string }) {
  const [attempt, retry] = useState(0);
  const [directoryId, setDirectoryId] = useState("");
  const [directoryBusy, setDirectoryBusy] = useState(false);
  const directoryAction = useRef(false);
  const directoryLifetime = useRef({ active: false });
  const initialId = props.initialId;
  const [result, setResult] = useState<{ joined?: JoinedMatrices; issue?: string }>({});
  useEffect(() => {
    const lifetime = { active: true };
    directoryLifetime.current = lifetime;
    void JoinedMatrices.open(library, initialId, () => lifetime.active).then(joined => {
      if (lifetime.active) setResult({ joined });
    }, error => {
      if (lifetime.active) setResult({ issue: error instanceof Error ? error.message : String(error) });
    });
    return () => { lifetime.active = false; };
  }, [library, initialId, attempt]);
  const joined = result.joined;
  async function browse(action: (stillCurrent: () => boolean) => Promise<void> | void) {
    if (!joined || directoryAction.current) return;
    directoryAction.current = true;
    setDirectoryBusy(true);
    const lifetime = directoryLifetime.current;
    const stillCurrent = () => lifetime.active && directoryLifetime.current === lifetime;
    try {
      await action(stillCurrent);
      if (stillCurrent()) setResult({ joined });
    } catch (error) {
      if (stillCurrent()) setResult({ joined, issue: error instanceof Error ? error.message : String(error) });
    } finally {
      directoryAction.current = false;
      if (stillCurrent()) setDirectoryBusy(false);
    }
  }
  if (joined?.entryIssue) return <section className={styles.toolRow} aria-label="工作库矩阵目录" id="studio-matrix-initial-directory">
    {props.modeSwitch}
    <p role="alert" className={styles.error}>{result.issue ?? joined.entryIssue}</p>
    <label>选择工作库矩阵 <select className={styles.boardSelect} value={directoryId}
      disabled={directoryBusy} onChange={event => setDirectoryId(event.target.value)}>
      <option value="">未打开任何矩阵</option>
      {joined.documents.map(item => <option key={item.id} value={item.id}>{item.title} · {item.id.slice(-12)}</option>)}
    </select></label>
    <button type="button" className={styles.chipBtn} disabled={directoryBusy || !joined.documents.some(item => item.id === directoryId)}
      onClick={() => void browse(stillCurrent => joined.select(directoryId, stillCurrent))}>打开所选普通矩阵</button>
    <button type="button" className={styles.chipBtn} disabled={directoryBusy}
      onClick={() => void browse(() => joined.refresh())}>刷新目录</button>
    <button type="button" className={styles.chipBtn} disabled={directoryBusy}
      onClick={() => void browse(() => joined.startOrdinaryDraft())}>准备新普通矩阵</button>
  </section>;
  if (joined) return <MatrixEditor joined={joined} {...props} />;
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
  const [propertyChoice,setPropertyChoice]=useState<{
    library:string;id:string;session:number;target:MatrixPreviewPropertiesTarget;returnTab:typeof inspectorTab;returnCollapsed:boolean;
  }>();
  const propertyTrigger=useRef<HTMLButtonElement|null>(null);
  const propertyEpoch=useRef(0);
  const { colors: savedModelColors, error: modelColorsError } = useModelColors();
  const session = useMatrixSession(writes, initialView, joined);
  const { cellFiles, cells, review, openCell, discardCell, retryCell } = session;
  const { draftId, saved, error, setError, recovery, conflict, saveStatus, currentDraft, commitDraft, presentation } = session;
  const unreadableList = recovery.unreadable?.raw;
  const { spec, presetId } = saved.draft;
  const privateInterval = saved.draft.intervalTransfer !== undefined;
  const intervalReceipt = joined?.pendingIntervalReceipt;
  const nativeRaw = spec.kind === "baseline" || spec.kind === "cumulative";
  const rawOnly = privateInterval || nativeRaw;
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
    if (!target || document.activeElement !== document.body || !target.current() ||
        draftId !== target.work || !target.button.isConnected) return;
    const sibling = document.getElementById(target.button.id === "studio-matrix-undo" ? "studio-matrix-redo" : "studio-matrix-undo");
    if (!target.button.disabled) target.button.focus();
    else if (sibling instanceof HTMLButtonElement && !sibling.disabled) sibling.focus();
    else document.getElementById("studio-matrix-document")?.focus();
  }, [draftId, switching]);
  const drawer = useStudioDrawer(undefined, joined ? {
    library: joined.library, id: joined.id, version: joined.version, sessionKey: session.sessionKey,
    draft: saved.draft, paste, review: directionReview,
    active: !rawOnly && joined.id === draftId && inspectorTab === "data" && pasteOpen && !switching && !missing && !removed,
    batchActive: !rawOnly && joined.id === draftId && inspectorTab === "data" && batchTableOpen && !switching &&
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
  const unpublished = Boolean(joined && (switching || intervalReceipt || recovery.files.length || cellFiles.length ||
    saveStatus.state === "failed" || pasteText.trim()));
  const entrants = new Map<string, string>();
  if (batchTableOpen && joined && draftId === joined.id && spec.rows.some(row => row.participant)) {
    spec.rows.forEach((row, index) => {
      const id = saved.draft.rowIds?.[index];
      if (id && row.participant) entrants.set(id, visuals.rowLabels[index]);
    });
  }
  const navigation = useEntrantNavigation({
    prefix: "studio-matrix", board: draftId, library: () => joined?.library, rows: saved.draft.rowIds ?? [],
    entrants, firstField: saved.draft.columnIds?.[0], busy: switching,
    hasDraft: () => Boolean(unpublished || missing || removed || saved.issue || conflict || review || partials.hasDraft ||
      directionReview || saveStatus.state !== "saved" || currentDraft() !== saved.draft),
    move: (row, delta) => { void editStableRow(row, delta < 0 ? "up" : "down"); }, setNotice,
  });
  // The session-wide file list may belong to another document. Cell records
  // are scoped to this library and matrix, including unmatched original axes.
  const feedback = saveFeedback(removed || saved.issue ? "failed" : saveStatus.state === "saving" ? "saving" :
    creating || pastePending ? "busy" : conflict ? "conflict" : saveStatus.state === "failed" ? "failed" :
    (joined ? joined.version : saved.raw) ? "saved" : "idle", {
    draft: partials.hasDraft || Boolean(pasteText.trim()),
    review: Boolean(joined && joined.id === draftId && (cellFiles.length || cells.unmatched.length || session.figures.items.length)),
  });

  const sameProperties=Boolean(propertyChoice&&joined&&propertyChoice.library===joined.library&&propertyChoice.id===joined.id&&
    joined.id===draftId&&propertyChoice.session===session.sessionKey);
  const selectedProperties=propertyChoice&&sameProperties?matrixPreviewPropertyScope(saved.draft,presentation,propertyChoice.target):null;
  const allowProperties=Boolean(joined&&joined.id===draftId&&joined.version&&!rawOnly&&!saved.draft.boxTransfer&&
    presentation.viewMode==="table"&&!unpublished&&!partials.hasDraft&&!cells.unmatched.length&&!review&&!directionReview&&
    !missing&&!removed&&!conflict&&!saved.issue&&saveStatus.state==="saved");

  function chooseProperties(target:MatrixPreviewPropertiesTarget,trigger:HTMLButtonElement){
    if(!joined||!allowProperties||currentDraft()!==saved.draft||!matrixPreviewPropertyScope(saved.draft,presentation,target))return;
    const epoch=++propertyEpoch.current;
    propertyTrigger.current=trigger;
    const prior=sameProperties?propertyChoice:undefined;
    setPropertyChoice({library:joined.library,id:joined.id,session:session.sessionKey,target,
      returnTab:prior?.returnTab??inspectorTab,returnCollapsed:prior?.returnCollapsed??collapsed});
    setInspectorTab("style");
    drawer.expand();
    requestAnimationFrame(()=>{
      if(propertyEpoch.current===epoch)document.getElementById("studio-matrix-context-heading")?.focus({preventScroll:true});
    });
  }
  function closeProperties(){
    if(!selectedProperties||!propertyChoice)return;
    const epoch=++propertyEpoch.current, trigger=propertyTrigger.current;
    propertyTrigger.current=null;
    setPropertyChoice(undefined);
    setInspectorTab(propertyChoice.returnTab);
    if(propertyChoice.returnCollapsed)drawer.collapse();
    requestAnimationFrame(()=>{
      if(propertyEpoch.current!==epoch)return;
      (trigger?.isConnected?trigger:document.getElementById("studio-matrix-toggle-drawer"))?.focus({preventScroll:true});
    });
  }

  function editNativeValue(rowId: string, value: number | null) {
    const current = currentDraft();
    if ((current.spec.kind !== "baseline" && current.spec.kind !== "cumulative") ||
        current !== saved.draft || switching || missing || removed || saved.issue || saveStatus.state !== "saved") {
      setError("原记录或版本已变化，未写入，请刷新核对。"); return;
    }
    const row = current.rowIds?.indexOf(rowId) ?? -1;
    if (row < 0 || current.spec.measures.length !== 1) { setError("未核实原始行列，未写入。"); return; }
    if (Object.is(current.spec.rows[row].values[0], value)) return;
    const rows = current.spec.rows.map((item, index) => index === row ? { ...item, values: [value] } : item);
    void commitDraft({ ...current, spec: { ...current.spec, rows,
      ...(current.spec.kind === "cumulative" && { valuesEdited: true }) } });
  }

  function editIntervalValue(rowId: string, columnId: string, value: number | null) {
    const current = currentDraft();
    if (!current.intervalTransfer || current !== saved.draft || switching || intervalReceipt ||
        missing || removed || saved.issue || saveStatus.state !== "saved") {
      setError("区间记录或版本已变化，没有写入；请刷新核对原值。");
      return;
    }
    const row = current.rowIds?.indexOf(rowId) ?? -1, column = current.columnIds?.indexOf(columnId) ?? -1;
    if (row < 0 || column < 0) { setError("未找到原区间行或列，没有写入。"); return; }
    if (Object.is(current.spec.rows[row].values[column], value)) return;
    const rows = current.spec.rows.map((item, i) => i === row ? { ...item,
      values: item.values.map((n, j) => j === column ? value : n),
    } : item);
    void commitDraft({ ...current, spec: { ...current.spec, rows } });
  }

  const GalleryCopyControl = privateInterval ? MatrixIntervalGalleryCopyControl : MatrixGalleryCopyControl;
  const derivedGallery = derivedMatrixGalleryNotice(saved.draft);
  const galleryCopyProps = joined && {
    origin:{library:joined.library,id:joined.id,version:joined.version},
    disabled:Boolean(derivedGallery || !joined.version || joined.id!==draftId || !saved.raw || saved.issue || missing || removed ||
      unpublished || partials.hasDraft || cells.unmatched.length || cells.issue || review || directionReview ||
      restoringDraft || pasteText || saveStatus.state!=="saved"),
    matches:(source:{library:string;id:string;version:number})=>joined.library===source.library&&joined.id===source.id&&draftId===source.id&&
      joined.version===source.version&&currentDraft()===saved.draft,
  };

  return (
    <MatrixChartChoices visuals={visuals} library={joined?.library} work={draftId} session={session.sessionKey}>
      {joined && joined.id === draftId && !rawOnly && !selectedProperties && !switching && !missing && !removed &&
        spec.rows.some(row => row.participant) && <EntrantJump key={draftId} prefix="studio-matrix"
          reveal={() => { drawer.expand(); setInspectorTab("data"); setBatchTableOpen(true); }} />}
      <div className={styles.studioTopBar} data-format="matrix" id="studio-matrix-toolbar">
        <div className={toolbar.board}>
          <StudioModeControls id="studio-matrix-toggle-drawer" collapsed={collapsed} modeSwitch={modeSwitch}
            toggle={() => selectedProperties ? closeProperties() : drawer.toggle(previewRef)}>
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
            id="studio-matrix-preset-select" disabled={rawOnly || switching || missing || Boolean(removed)}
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
          <button type="button" id="studio-matrix-reset-preset" disabled={rawOnly || switching || missing || Boolean(removed)} className={styles.chipBtn}
            onClick={() => applyMatrixPreset(activeTemplate?.id ?? (presetId.startsWith("custom-") ? MATRIX_PRESETS[0].id : presetId))}>
            <RotateCcw size={13} /> 重置
          </button>
          <button type="button" id="studio-matrix-new" className={styles.chipBtn} onClick={event => { if (event.detail <= 1) void createBlankTable(); }} disabled={creating || switching}>
            <Plus size={13} /> 新建
          </button>
          {joined && !rawOnly && <MatrixSchemePanel key={session.sessionKey} visuals={visuals}
            source={{ library: joined.library, id: joined.id, version: joined.version, raw: saved.raw ?? "" }}
            blocked={Boolean(!joined.version || joined.id !== draftId || !saved.raw || saved.issue || missing || removed ||
              unpublished || partials.hasDraft || cells.unmatched.length ||
              cells.issue || review || restoringDraft || directionReview || pasteText || saveStatus.state !== "saved")}
            current={source => joined.library === source.library && joined.id === source.id && joined.version === source.version &&
              currentDraft() === saved.draft} />}
        </div>
        <div className={toolbar.publish}>
          {/* Keep the action hosts mounted when a new matrix session replaces the current draft. */}
          <StudioMatrixPublish handoffSession={saved.draft.privateHandoff && joined ? session : undefined} imageUnavailable={imageUnavailable} visuals={visuals} previewRef={previewRef} colors={savedModelColors}
            source={joined && { library: joined.library, kind: "matrix", id: joined.id, version: joined.version }}
            current={source => joined?.library === source.library && joined.id === source.id && draftId === source.id &&
              joined.version === source.version && currentDraft() === saved.draft}
            issue={saved.issue} onError={setError} creating={creating || switching} blocked={unpublished} createCopy={createDocument}>
            {galleryCopyProps && <GalleryCopyControl draft={saved.draft} {...galleryCopyProps} />}
            {galleryCopyProps && !privateInterval && saved.draft.spec.kind==="matrix" && !saved.draft.boxTransfer && !saved.draft.intervalTransfer &&
              <NativeTableGalleryCreateControl {...galleryCopyProps} />}
            {galleryCopyProps && derivedGallery && <small role="note" id="studio-derived-gallery-notice">{derivedGallery}</small>}
          </StudioMatrixPublish>
        </div>
      </div>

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
      {joined && intervalReceipt && <IntervalReceiptNotice pending={intervalReceipt} busy={switching}
        verify={() => changeJoined(() => joined.verifyPendingIntervalReceipt())}
        download={() => downloadJson(intervalReceipt.wire, "interval-pending-v3.json")}
        abandon={() => {
          if (window.confirm("可能已保存了这次操作。放弃此页待核对记录，只重新读取工作库中的活动版本吗？")) {
            void changeJoined(() => joined.abandonPendingIntervalReceipt());
          }
        }} />}
      {conflict && !removed && !intervalReceipt && (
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
          <span role="status">{notice}</span>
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
          <div className={`${styles.studioEditorPane} ${motion.detailReveal}${selectedProperties?" "+contextStyle.sheet:""}`}
            data-matrix-properties={selectedProperties?.focus.kind} role={selectedProperties?"region":undefined}
            aria-labelledby={selectedProperties?"studio-matrix-context-heading":undefined} onFocusCapture={drawer.remember}
            onKeyDown={event=>{
              if(selectedProperties&&event.key==="Escape"&&!event.defaultPrevented){
                event.stopPropagation();closeProperties();
              }
            }}>
            <h2 className="sr-only">矩阵编辑</h2>
            {privateInterval ? <StudioIntervalMatrixView key={session.sessionKey} draft={saved.draft}
              editor={{ write: editIntervalValue, blocked: Boolean(switching || intervalReceipt || missing || removed || saved.issue || saveStatus.state !== "saved") }} /> :
              nativeRaw ? <MatrixNativeEditor key={session.sessionKey} draft={saved.draft}
                write={editNativeValue} blocked={Boolean(switching || missing || removed || saved.issue || saveStatus.state !== "saved")} /> : <>
            {selectedProperties ? <header className={contextStyle.head}>
              <h3 id="studio-matrix-context-heading" tabIndex={-1}>所选属性：{selectedProperties.label}</h3>
              <button type="button" className={styles.chipBtn} onClick={closeProperties}>收起属性</button>
            </header> : <div className={styles.studioInspectorTabs} role="tablist" aria-label="对比表编辑面板" onKeyDown={navigateChartTabs}>
              {MATRIX_INSPECTOR_TABS.map(([id, label]) => (
                <button key={id} id={`studio-matrix-inspector-${id}`} type="button" role="tab" className={motion.interactivePill}
                  aria-selected={inspectorTab === id} tabIndex={inspectorTab === id ? 0 : -1} onClick={() => setInspectorTab(id)}>{label}</button>
              ))}
            </div>}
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
                    <button type="button" id="studio-matrix-open-model-library" aria-haspopup="dialog" aria-expanded={modelLibOpen} className={styles.chipBtn} onClick={() => setModelLibOpen(true)}>
                      模型库
                    </button>
                    <button type="button" id="studio-matrix-toggle-paste" className={styles.chipBtn} aria-expanded={pasteOpen} onClick={() => pasteDrafts.change(draftId, { open: !pasteOpen })}>
                      <ClipboardPaste size={13} /> {pasteOpen ? "收起粘贴" : "批量粘贴"}
                    </button>
                  </div>
                </div>
                {saved.draft.gainOrigin&&<FrozenGainOriginDetails draft={saved.draft} library={joined?.library} workId={draftId??undefined}/>}
                {saved.draft.fixedSideOrigin && <FixedSideFrozenPanel draft={saved.draft} library={joined?.library} />}
                {spec.kind === "matrix" && !privateInterval && !saved.draft.boxTransfer &&
                  <ParticipantTools key={"entrant-" + session.sessionKey + "-" + draftId} kind="matrix" rows={spec.rows}
                    begin={derive => matrixParticipantTarget(session, derive)}
                    source={saved.draft.fixedSideOrigin || saved.draft.gainOrigin ? undefined : {
                      stored: Boolean(joined?.version), fixed: () => fixedMatrixTarget(session), gain: () => matrixGainTarget(session),
                    }} />}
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
                {navigation.controls}
                {batchTableOpen && <MatrixRectPasteControl key={session.sessionKey} draft={saved.draft}
                  scope={{ library: joined?.library, work: draftId, version: joined?.version }}
                  disabled={Boolean(switching || missing || removed || review || partials.hasDraft || saved.issue || saveStatus.state !== "saved")}
                  commit={(next, expected) => {
                    if (!joined || joined.library !== expected.library || joined.id !== expected.work ||
                        joined.version !== expected.version || currentDraft() !== saved.draft) return Promise.resolve(false);
                    return commitDraft(next);
                  }}>
                  <MatrixBatchTable entrants={entrants} cellProps={navigation.cell} partial={partials.cell} visuals={visuals} colorKey={draftId ?? presetId}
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
              {selectedProperties?<p>{selectedProperties.focus.kind==="column"?
                "打开现有列排版，设置显示简称、列宽或小数位；不改原指标、单位、方向和实测值。":
                selectedProperties.focus.kind==="table"?"打开现有表格排版，设置密度、行高与内边距；不改原始数据。":
                "打开现有外框，设置成品比例和纸张内边距；不改原始数据或查看缩放。"}选择对象和收起不会保存。</p>:<h3>颜色与样式</h3>}
              <FigureFrameEditor initialMatrixFocus={selectedProperties?.focus} owner={`matrix:${draftId ?? presetId}`} libraryId={joined?.library} revision={joined?.version}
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
              {!selectedProperties && <><MatrixStyleEditor onOpen={drawer.expand} groups={presentation.viewMode === "group" ? saved.draft.spec.measures : undefined}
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
              </>}
            </section>}
            {inspectorTab === "style" && !selectedProperties && <MatrixStyleInspector key={session.sessionKey} visuals={visuals}
              actions={{ updatePresentation, updateAppearance, selectHighlight,
                updateMetadata: patch => commitSpec(current => ({ ...current, ...patch })) }} />}
            </>}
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
            properties={allowProperties?{open:chooseProperties,selected:selectedProperties?propertyChoice?.target:undefined}:undefined}
            actions={{ updatePresentation, updateAppearance, savePosterSettings, saveMetricParticipation,
              addMetricParticipant, updateCellValue }} />
        </MatrixImageNoticeRef.Provider>
      </div>
      {!rawOnly && modelLibOpen && <ModelLibraryPicker mode="matrix" onAdd={addPresetModel} onClose={() => setModelLibOpen(false)} />}
      {!rawOnly && recordOpen && spec.rows.length > 0 && <MatrixRecordEditor key={session.sessionKey} session={session}
        updateRow={updateRow} onClose={() => setRecordOpen(false)} />}
    </MatrixChartChoices>
  );
}
