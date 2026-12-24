"use client";

import dynamic from "next/dynamic";
import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LayoutGrid, Palette } from "lucide-react";
import { presetPresentation } from "./studio/_ranking/ranking-appearance";
import { useRankingAppearance } from "./studio/_ranking/use-ranking-appearance";
import { presetTarget, type PresetTarget } from "./_leaderboards/ranking-input";
import { RankingFileInput } from "./_leaderboards/ranking-file-input";
import { StudioRankingToolbar } from "./studio/_ranking/studio-ranking-toolbar";
import { RankingRemovalNotice } from "./_leaderboards/ranking-board-controls";
import { LeaderboardRecovery } from "./_leaderboards/leaderboard-recovery";
import { datedIntelligencePreset, type LeaderboardPreset } from "./leaderboard-presets";
import { HISTORICAL_EXAMPLE_WORK } from "./ranking-snapshot-data";
import { createBlankDataset } from "./leaderboard-store";
import { useStudioRankingEditor } from "./studio/_ranking/studio-ranking-editor";
import { useStudioRankingRows } from "./studio/_ranking/studio-ranking-rows";
import { useRankingPasteDraft } from "./ranking-paste";
import { type RankingDataset } from "./model-ranking";
import { ModelLibraryPicker } from "./model-library-picker";
import { RowDraftWarning } from "./_leaderboards/row-draft-store";
import { ModelLabelEditor } from "./model-label-editor";
import { ModelCapsuleEditor } from "./model-capsule-editor";
import { StudioRowProvider } from "./studio/_ranking/studio-row-provider";
import { PresetGallery } from "./preset-gallery";
import { ProviderLibraryModal } from "./provider-library-modal";
import { useMatrixPasteDrafts } from "./studio/_matrix/studio-matrix-paste-drafts";
import type { MatrixWrite } from "./studio/_matrix/studio-matrix-session";
import { useStudioModeSwitch, type StudioMode } from "./studio-tabs";
import { navigateChartTabs } from "./chart-tab-navigation";
import { useStudioDrawer } from "./use-studio-drawer";
import { hasUnsavedChanges } from "./use-unsaved-warning";
import { WorkspaceHeader, WorkspaceMain } from "./workspace-header";
import { RankingNumberInput } from "./studio-number-drafts";
import { MIN_SPLIT_WIDTH, useStudioSplitWidth } from "./use-studio-split";
import styles from "./builder.module.css";
import dialogs from "./editor-dialog.module.css";
import motion from "./motion.module.css";
import { useStudioPublication } from "./studio/_ranking/use-studio-publication";
import { StudioRankingPreview } from "./studio/_ranking/studio-ranking-preview";
import { StudioRankingStyle, StudioRankingAxes } from "./studio/_ranking/studio-ranking-settings";
import { EntrantJump } from "./studio/entrant-navigation";
import { StudioRankingData } from "./studio/_ranking/studio-ranking-data";
import type { SampleLibrary } from "./studio/sample-library";
import { useJoinedLibrary } from "./work-session";
import { SampleActions } from "./studio/sample-actions";
import { StudioRankingStatus } from "./studio/_ranking/studio-ranking-status";

type InspectorTab = "data" | "style" | "axes";
const StudioMatrixMode = dynamic(() => import("./studio-matrix-mode").then(module => module.StudioMatrixMode), { ssr: false });

function subscribeBrowserLocation(update: () => void) {
  window.addEventListener("popstate", update);
  return () => window.removeEventListener("popstate", update);
}

function hasMatrixLink() {
  return new URLSearchParams(window.location.search).has("matrix");
}

function noMatrixLink() {
  return false;
}

export function StudioWorkspace({ example, entry, library: supplied }: { example: RankingDataset; library?: SampleLibrary; entry?: "progression" | "poster" }) {
  const joined = useJoinedLibrary();
  const library = supplied ?? joined;
  const split = useStudioSplitWidth();
  const matrixPaste = useMatrixPasteDrafts(Boolean(library));
  const matrixWrites = useRef(new Map<string | null, MatrixWrite>());
  const editor = useStudioRankingEditor(example, library);
  const { store, activeBoard, dataset, activeSave, setError, undo } = editor;
  const rows = useStudioRankingRows(editor);
  const { newRows, numericDrafts, numberInputProps, updateRow, addPresetModel } = rows;
  const error = editor.error || (activeSave?.status === "failed" ? activeSave.message : "");

  const matrixLink = useSyncExternalStore(subscribeBrowserLocation, hasMatrixLink, noMatrixLink);
  const [initialMatrixId, setInitialMatrixId] = useState(() => library?.identity.id && library.startup?.current?.body.kind === "matrix" ? library.startup.current.id : undefined);
  const [selectedStudioMode, setStudioMode] = useState<StudioMode | null>(() =>
    library?.identity.id && library.startup?.current?.body.kind === "matrix" ? "matrix" : null);
  useEffect(() => { library?.finishOpening(); }, [library]);
  const legacy = Boolean(library && !library.identity.id);
  const studioMode = legacy ? "ranking" : selectedStudioMode ?? (entry === "poster" || (!library && matrixLink) ? "matrix" : "ranking");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(entry === "progression" ? "style" : "data");
  const drawer = useStudioDrawer(studioMode === "ranking" ? {
    library: library?.identity.id ?? null, id: activeBoard.id, updatedAt: activeBoard.updatedAt, rows: dataset.models,
  } : undefined);
  const editorCollapsed = drawer.collapsed;

  const appearance = useRankingAppearance(editor);
  const publication = useStudioPublication(editor, appearance);
  const { customEfforts, coloredRows, modelColorsError } = publication;
  const [batchRowsOpen, setBatchRowsOpen] = useState(false);
  const [capsule, setCapsule] = useState<{ boardId: string; rowId: string | null } | null>(null);
  const [presetOpen, setPresetOpen] = useState(false);
  const [providerLibOpen, setProviderLibOpen] = useState(false);
  const [libraryTarget, setLibraryTarget] = useState<PresetTarget | null>(null);
  const [notices, setNotices] = useState<ReadonlyMap<string, string>>(() => new Map());
  const notice = notices.get(activeBoard.id) ?? "";

  function notifyBoard(id: string, message: string) {
    setNotices(previous => {
      const next = new Map(previous);
      if (message) next.set(id, message);
      else next.delete(id);
      return next;
    });
  }

  const setNotice = (message: string) => notifyBoard(activeBoard.id, message);
  const previewCardRef = useRef<HTMLElement>(null);
  const paste = useRankingPasteDraft(activeBoard.id);
  const changingView = undo.applying || editor.changingBoard;
  const boardBusy = Boolean(editor.logoWrites.pending || appearance.saving || appearance.failed || appearance.invalidNumber || activeSave || changingView || paste.pending);
  const capsuleRows = dataset.models.flatMap((row) => row.rowId ? [{ key: row.rowId, name: row.name, provider: row.provider }] : []);
  const capsuleIndex = dataset.models.findIndex((row) => row.rowId !== undefined && row.rowId === capsule?.rowId);
  const capsuleRow = capsuleIndex < 0 ? undefined : dataset.models[capsuleIndex];
  const capsuleRowId = capsuleRow?.rowId;
  const capsuleOverride = capsuleRowId && appearance.presentation.figureStyle?.rowColors?.find(row => row.id === capsuleRowId)?.color;
  function openSubtitleEditor() {
    drawer.expand();
    setInspectorTab("data");
    requestAnimationFrame(() => document.getElementById("studio-subtitle-primary-preset")?.focus());
  }

  function addModelRow() {
    revealData();
    newRows.open();
  }

  async function handleCreateBlank() {
    setPresetOpen(false);
    const nextDataset = createBlankDataset(`自定义榜单 ${(store.directory ?? store.boards).length + 1}`, "综合指数");
    if (!await editor.createRanking({ dataset: nextDataset, customColors: {} }, undefined, "blank")) return;
    setStudioMode("ranking");
    setError("");
  }

  async function handleApplyPreset(preset: LeaderboardPreset) {
    setPresetOpen(false);
    const trajectory = preset.id === "aa-index-vs-tokens-202611";
    const nextDataset: RankingDataset = trajectory ? { ...preset.dataset, studioPreview: { view: "cost" } } : preset.dataset;
    if (!await editor.createRanking({ dataset: nextDataset, customColors: preset.customColors, studioPresentation: presetPresentation(preset.id) })) return;
    setStudioMode("ranking");
    setError("");
  }

  function revealData() {
    drawer.expand();
    setInspectorTab("data");
  }

  function openPaste() {
    revealData();
    paste.change({ open: true });
    requestAnimationFrame(() => document.getElementById("studio-paste-input")?.focus());
  }
  const viewingHistoricalExample = !legacy && activeBoard.id === HISTORICAL_EXAMPLE_WORK;
  const hasOtherRankings = (store.directory ?? store.boards).some(board => board.id !== HISTORICAL_EXAMPLE_WORK);
  const datedCopyDialog = useRef<HTMLDialogElement>(null);
  const datedCopyInFlight = useRef(false);

  function chooseExistingRanking() {
    const picker = document.querySelector<HTMLSelectElement>("#studio-board-select");
    if (!picker || picker.disabled) return;
    picker.focus();
    try { picker.showPicker?.(); } catch { /* The focused native picker remains operable. */ }
  }

  async function saveNewDatedCopy() {
    if (datedCopyInFlight.current || changingView) return;
    datedCopyInFlight.current = true;
    datedCopyDialog.current?.close();
    try { await handleApplyPreset(datedIntelligencePreset); }
    finally { datedCopyInFlight.current = false; }
  }

  function requestDatedCopy(clickCount: number) {
    if (clickCount > 1 || datedCopyInFlight.current || changingView) return;
    const dialog = datedCopyDialog.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
  }
  const modeSwitch = useStudioModeSwitch(studioMode, next => {
    if (!library || !hasUnsavedChanges()) {
      if (next !== studioMode) setInitialMatrixId(undefined);
      setStudioMode(next);
    }
  });

  return (
    <WorkspaceMain className={`${styles.workspace} ${styles.studioWorkspace}`}>
      <h1 className="sr-only">自定义工作台 · {studioMode === "ranking" ? "单榜" : "矩阵"}</h1>
      {studioMode === "ranking" && !boardBusy && !viewingHistoricalExample &&
        dataset.models.some(row => row.rowId && row.participant) &&
        <EntrantJump key={activeBoard.id} prefix="studio" reveal={() => { revealData(); setBatchRowsOpen(true); }} />}
      <RowDraftWarning store={rows.labels.drafts} />
      <RowDraftWarning store={numericDrafts} />
      <WorkspaceHeader
        commandBusyAction={() => boardBusy || editor.hasPendingWrites() || matrixWrites.current.size > 0}
        pendingWritesAction={() => {
          appearance.flushAllText();
          const matrix = Array.from(matrixWrites.current.values(), ({ result }) => result.then(saved => !saved.issue));
          return [...editor.pendingSaves(), ...matrix];
        }}
        hasUnsavedChangesAction={() => appearance.hasUnsavedAppearance() || editor.hasUnsavedData() ||
          numericDrafts.dirty() || newRows.dirty || paste.dirty || rows.labels.drafts.dirty() ||
          matrixPaste.dirty || matrixWrites.current.size > 0 || (Boolean(library) && hasUnsavedChanges())}
        current="studio" guardStudioExit={Boolean(library)} legacyLibrary={legacy} showWorkVersion={studioMode === "ranking"}
        actions={<>
          {library && studioMode === "ranking" && <SampleActions library={library} onError={setError} notify={setNotice}
            blocked={boardBusy || rows.invalidRow || Boolean(newRows.active) || paste.dirty} />}
          {!legacy && (!library || studioMode === "ranking") && <>
            <button id="studio-preset-btn" type="button" disabled={changingView} onClick={() => setPresetOpen(true)}>
              <LayoutGrid size={15} /> 预设模板 / 新建
            </button>
            {studioMode === "ranking" && !viewingHistoricalExample &&
              (store.directory ?? store.boards).some(board => board.id === HISTORICAL_EXAMPLE_WORK) &&
              <button id="studio-open-dated-copy" type="button" disabled={changingView}
                onClick={event => requestDatedCopy(event.detail)}>另存新版副本…</button>}
            {studioMode === "ranking" && <RankingFileInput buttonId="studio-ranking-import" inputId="studio-ranking-file"
              boardId={activeBoard.id} disabled={boardBusy} saveError={editor.error} onError={setError}
              onImport={async (project, candidate) => {
                const saved = await editor.createRanking(project, candidate, "archive");
                if (saved) notifyBoard(saved.activeId, "已将榜单导入为独立副本。");
                return saved !== null;
              }} />}
            <button id="studio-provider-lib" type="button" aria-haspopup="dialog" aria-expanded={providerLibOpen} onClick={() => setProviderLibOpen(true)}>
              <Palette size={15} /> 厂商库
            </button>
          </>}
        </>}
      />

      <div className={styles.studioContent}>
        {studioMode === "matrix" ? (
          <StudioMatrixMode pasteDrafts={matrixPaste} modeSwitch={modeSwitch} split={split} writes={matrixWrites} initialId={initialMatrixId} initialView={entry === "poster" && selectedStudioMode === null ? "poster" : "table"} />
        ) : (
        <>
        {viewingHistoricalExample && (
          <aside className={`${styles.notice} ${styles.historicalRankingNotice}`} aria-label="历史快照说明">
            <div>
              <strong>历史快照 · 2026-11-29</strong>
              <span>新版（2026-12-16）另存为新榜，不会覆盖此榜。</span>
            </div>
            <div className={styles.historicalRankingActions}>
              {hasOtherRankings && <button id="studio-choose-existing-ranking" className={styles.chipBtn} type="button"
                disabled={changingView} onClick={chooseExistingRanking}>选择已有榜单</button>}
              <button id="studio-open-dated-copy" className={styles.chipBtn} type="button" disabled={changingView}
                onClick={event => {
                  if (hasOtherRankings) requestDatedCopy(event.detail);
                  else if (event.detail <= 1) void saveNewDatedCopy();
                }}>{hasOtherRankings ? "另存新版副本…" : "另存新版副本"}</button>
            </div>
          </aside>
        )}
        {!legacy && <dialog className={dialogs.confirm} ref={datedCopyDialog}
          aria-labelledby="studio-dated-copy-title" aria-describedby="studio-dated-copy-description"
          onCancel={event => event.stopPropagation()}>
          <h2 id="studio-dated-copy-title">另存一份新的榜单？</h2>
          <p id="studio-dated-copy-description">会创建一份独立的 2026-12-16 榜单，不会打开或覆盖已有副本。要继续上次的编辑，请回到榜单选择器选原来的作品。</p>
          <div className={`${styles.actions} ${dialogs.actions}`}>
            <button type="button" autoFocus onClick={() => datedCopyDialog.current?.close()}>取消</button>
            <button type="button" className={styles.darkBtn}
              onKeyDown={event => { if (event.repeat) event.preventDefault(); }}
              onClick={event => { if (event.detail <= 1) void saveNewDatedCopy(); }}>确认另存新榜</button>
          </div>
        </dialog>}
        <StudioRankingToolbar editor={editor} appearance={appearance} publication={publication} rows={rows}
          paste={paste} drawer={drawer} previewCardRef={previewCardRef} joined={Boolean(library)}
          modeSwitch={legacy && library ? <small id="sample-version">共享样例 · v{library.snapshot().version}</small> : modeSwitch} boardBusy={boardBusy} />

        <RankingRemovalNotice commands={editor} blocked={boardBusy} />
        <LeaderboardRecovery prefix="studio-ranking" example={example} recovery={store.recovery} />
        <StudioRankingStatus editor={editor} rows={rows} appearance={appearance} paste={paste} boardBusy={boardBusy}
          onEditField={(index, field) => {
            revealData();
            setBatchRowsOpen(true);
            requestAnimationFrame(() => document.getElementById(`studio-model-${field}-${index}`)?.focus());
          }}
          onReveal={revealData} error={error} modelColorsError={modelColorsError} notice={notice} notifyBoard={notifyBoard} />

        <div
          inert={changingView} aria-busy={changingView}
          className={`${styles.studioGrid} ${motion.panelSwitch} ${editorCollapsed ? styles.studioGridCollapsed : ""}`}
          style={!editorCollapsed ? ({ "--studio-left-width": `${split.width}px` } as CSSProperties) : undefined}
        >
          {!editorCollapsed && (
          <div id="studio-ranking-editor" className={`${styles.studioEditorPane} ${motion.detailReveal}`} onFocusCapture={drawer.remember}>
            <h2 className="sr-only">单榜编辑</h2>
            <div className={styles.studioInspectorTabs} role="tablist" aria-label="编辑面板切换" onKeyDown={navigateChartTabs}>
              <button type="button" role="tab" id="inspector-tab-data" tabIndex={inspectorTab === "data" ? 0 : -1} className={motion.interactivePill} aria-selected={inspectorTab === "data"} onClick={() => setInspectorTab("data")}>
                1. 数据与排序
              </button>
              <button type="button" role="tab" id="inspector-tab-style" tabIndex={inspectorTab === "style" ? 0 : -1} className={motion.interactivePill} aria-selected={inspectorTab === "style"} onClick={() => setInspectorTab("style")}>
                2. 样式与画布
              </button>
              <button type="button" role="tab" id="inspector-tab-axes" tabIndex={inspectorTab === "axes" ? 0 : -1} className={motion.interactivePill} aria-selected={inspectorTab === "axes"} onClick={() => setInspectorTab("axes")}>
                3. 坐标与标注
              </button>
            </div>

            {inspectorTab === "data" && (
              <StudioRankingData editor={editor} rows={rows} appearance={appearance} publication={publication}
                batchRowsOpen={batchRowsOpen} toggleBatch={() => setBatchRowsOpen(open => !open)}
                paste={paste} setNotice={setNotice} openModels={() => {
                  setLibraryTarget(presetTarget({ id: activeBoard.id, dataset: editor.currentDataset() }));
                  editor.flushText();
                }}
                openCapsules={() => setCapsule({ boardId: activeBoard.id, rowId: capsuleRows[0]?.key ?? null })} />
            )}
            {inspectorTab === "style" && (
              <StudioRankingStyle editor={editor} appearance={appearance} publication={publication}
                resetRowColors={rows.resetRowColors} onStyleOpen={drawer.expand} />
            )}
            {inspectorTab === "axes" && (
              <StudioRankingAxes editor={editor} appearance={appearance} publication={publication}
                openProviders={legacy ? undefined : () => setProviderLibOpen(true)} />
            )}
          </div>
          )}

          {!editorCollapsed && (
            <div
              id="studio-split-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整左右分区宽度（双击恢复默认）"
              aria-valuenow={split.width}
              aria-valuemin={MIN_SPLIT_WIDTH}
              aria-valuemax={split.maximum}
              ref={split.separatorRef}
              tabIndex={0}
              className={styles.studioResizer}
              data-dragging={split.isDragging}
              title="左右拖动调节编辑区宽度，双击恢复默认"
              onPointerDown={split.handlePointerDown}
              onDoubleClick={split.handleDoubleClick}
              onKeyDown={split.handleKeyDown}
            />
          )}
          <StudioRankingPreview editor={editor} appearance={appearance} publication={publication}
            movePreviewRows={rows.movePreviewRows} previewCardRef={previewCardRef}
            openSubtitleEditor={openSubtitleEditor} addModelRow={addModelRow} openPaste={openPaste} />
        </div>
        </>
        )}
      </div>

      {presetOpen && (
        <PresetGallery
          onSelectPreset={handleApplyPreset}
          onCreateBlank={handleCreateBlank}
          onClose={() => setPresetOpen(false)}
        />
      )}
      {providerLibOpen && <ProviderLibraryModal onClose={() => setProviderLibOpen(false)} />}
      {libraryTarget && <ModelLibraryPicker mode="ranking" target={libraryTarget} onAdd={addPresetModel} onClose={() => setLibraryTarget(null)} />}
      {studioMode === "ranking" && capsule?.boardId === activeBoard.id && (
        <ModelCapsuleEditor idPrefix="studio-ranking-capsule" title="编辑模型" models={capsuleRows} artwork={activeBoard.artwork}
          selectedKey={capsuleRow?.rowId ?? null} onSelect={rowId => setCapsule({ boardId: activeBoard.id, rowId })}
          onClose={() => setCapsule(null)}>
          {error && <p className={styles.error} role="alert">{error}</p>}
          {capsuleRow && capsuleRowId && (
            <div key={capsuleRowId} className={`${styles.metaGrid} ${motion.detailReveal}`}>
              <div className={styles.field}>
                <span>名称 / 思考档位</span>
                <ModelLabelEditor customEfforts={customEfforts} field={rows.labels.field(capsuleRowId, capsuleRow.name)} rowNumber={capsuleIndex + 1}
                  nameTestId="studio-ranking-capsule-name" effortTestId="studio-ranking-capsule-effort"
                  onCommit={name => updateRow(capsuleRowId, { name })} />
              </div>
              <div className={styles.field}>
                <label htmlFor="studio-ranking-capsule-provider">厂商</label>
                <StudioRowProvider id="studio-ranking-capsule-provider" field={rows.labels.field(capsuleRowId, capsuleRow.provider)}
                  onCommit={provider => updateRow(capsuleRowId, { provider })} />
              </div>
              <label className={styles.field}>分数
                <RankingNumberInput {...numberInputProps} row={capsuleRow} field="score" inputId="studio-ranking-capsule-score" ariaLabel="分数" />
              </label>
              <label className={styles.field}>{publication.costLabel}
                <RankingNumberInput {...numberInputProps} row={capsuleRow} field="cost" inputId="studio-ranking-capsule-cost" ariaLabel={publication.costLabel} />
              </label>
              <div className={styles.field}>
                <label htmlFor="studio-ranking-capsule-color">行色</label>
                <div className={styles.toolRow}>
                  <input id="studio-ranking-capsule-color" type="color" value={capsuleOverride || coloredRows[capsuleIndex].color}
                    disabled={Boolean(capsuleOverride)} aria-describedby={capsuleOverride ? "studio-capsule-color-note" : undefined}
                    onChange={event => updateRow(capsuleRowId, { customColor: event.currentTarget.value })} />
                  {capsuleOverride && <small id="studio-capsule-color-note">作品样式已覆盖。请在「图表样式 → 单行覆盖」中修改或复位。</small>}
                  {!capsuleOverride && capsuleRow.customColor !== undefined && <button type="button" id="studio-ranking-capsule-reset-color"
                    className={styles.chipBtn} onClick={() => updateRow(capsuleRowId, { customColor: undefined })}>恢复行色</button>}
                </div>
              </div>
            </div>
          )}
        </ModelCapsuleEditor>
      )}
    </WorkspaceMain>
  );
}
