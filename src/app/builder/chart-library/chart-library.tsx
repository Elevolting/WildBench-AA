"use client";

import { blankChartFrom } from "./blank-chart-spec";
import { asStaticChartTemplate, builtInChartCaption } from "./template-captions";
import { activeFigurePaper } from "../../../shared/figure-frame";
import { FigureCanvasViewport } from "../figure-canvas-viewport";
import { canvasRememberKey, type ViewOwner } from "../saved-work-view";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { Download, FileUp, Palette, SlidersHorizontal } from "lucide-react";
import { GalleryAppearance, GalleryToolbar, galleryImageActions } from "./gallery-toolbar";
import { GalleryRecoveryRecords } from "./gallery-recovery-records";
import builderStyles from "../builder.module.css";
import { LogoWriteFeedback, useProviderLogoWrites } from "../use-provider-logo-writes";
import { useCustomProviders } from "../custom-logos";
import { ProviderLibraryModal } from "../provider-library-modal";
import { WorkspaceHeader, WorkspaceHeading, WorkspaceMain } from "../workspace-header";
import { chartExamples } from "./examples";
import { GalleryEditableCopyControl } from "./gallery-editable-copy-control";
import type { Item } from "../../../shared/work-items";
import { ChartVisualEditor } from "./chart-visual-editor";
import { NativeChartTemplatePanel } from "./native-chart-template-panel";
import { NativeChartPublicationPanel } from "./native-chart-publication-panel";
import { isNativeObservationSpec } from "../../../shared/charts/native-observation-order";
import type { ChartDocument } from "../../../shared/charts/chart-document";
import { ProtectedBoxEditor } from "./protected-box-editor";
import { ProtectedIntervalEditor } from "./protected-interval-editor";
import { planGalleryVisualEdit } from "./gallery-visual-edit-plan";
import { defaultChartAppearance, type ChartAppearance } from "../../../shared/charts/chart-document";
import { useChartLibrarySession, type LibraryCard } from "./chart-library-session";
import { ChartLibraryNavigation } from "./chart-library-navigation";
import { separatesCumulativeControls } from "../../../shared/charts/cumulative-paper";
import { ChartExportPreflight } from "./chart-export-preflight";
import { useChartImage } from "./use-chart-image";
import { useJoinedLibrary } from "../work-session";
import { useUnsavedWarning } from "../use-unsaved-warning";
import motion from "../motion.module.css";
import type { ChartSpec } from "../../../shared/charts/chart-spec";
import { ChartChoiceNotice, ChartChoices, useChartChoices } from "./chart-preview";
import styles from "./library.module.css";
import { GalleryData } from "./chart-data";
import { chartDrawing, ChartSheet } from "./chart-library-artwork";
import { referenceProjection } from "./chart-png-render";
import { useGalleryQuickEdit, type GalleryOwner } from "./use-gallery-quick-edit";
import { GalleryFigureTools } from "./gallery-figure-tools";
import { GalleryJoinedToolbar } from "./gallery-joined-toolbar";
import { allBuiltInCharts, useGalleryDocuments } from "./use-gallery-documents";
import { createGalleryReader, newChartId } from "./gallery-file";
import { useGalleryPanel } from "./use-gallery-panel";

type BlankChartDraft={spec:ChartSpec;template?:{appearance:ChartAppearance;owner:GalleryOwner}};

function GalleryCanvas({ framed, library, work, children, savedOwner, ownerPending }: {
  framed: boolean; library?: string; work: string; children: ReactNode; savedOwner?: ViewOwner; ownerPending:boolean;
}) {
  if (!framed) return <div>{children}</div>;
  const remember = canvasRememberKey("gallery-chart", library, work);
  return <FigureCanvasViewport key={remember} rememberKey={remember} savedOwner={savedOwner} ownerPending={ownerPending} label="图表画布">{children}</FigureCanvasViewport>;
}

export function ChartLibrary() {
  const library = useJoinedLibrary();
  const joined = !!library;
  const { current, cards, save, select, issues, unsaved, shared } = useChartLibrarySession(allBuiltInCharts, joined);
  const work = shared?.read();
  const pendingEdit = !!work?.edits?.files.length;
  const retryCopy = work?.copying ?? work?.copies?.files.find(item => item.source === current.id);
  const busy = work?.status === "saving" || work?.status === "loading";
  // Keep commands locked without making the returning style trigger inert:
  // Firefox drops focus to BODY if its dialog closes inside an inert dashboard.
  const locked = busy || !!work?.copying || !!work?.templateDraft;
  const [error, setError] = useState("");
  const [reader] = useState(createGalleryReader);
  const choices = useChartChoices({ id: current.id, libraryId: library?.identity.id,
    previewOrigin: work?.previewOrigin, spec: current.spec });
  const builtInId = current.source === null ? current.id : undefined;
  const builtInGuide = builtInId ? builtInChartCaption(builtInId)?.guide : undefined;
  const spec = builtInGuide ? asStaticChartTemplate(current.id, current.spec) : current.spec;
  const drawing = chartDrawing(spec, current.appearance);
  const projection = referenceProjection(drawing, builtInId);
  const image = useChartImage(current, setError, choices.values, library?.identity.id, shared?.read, projection);
  const { card, styleDraft, exporting, deliveryStatus, savePng } = image;
  const [editor, setEditor] = useState<"open" | "collapsed" | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [blankDraft, updateBlankDraft] = useState<BlankChartDraft>();
  // The paper still shows the source while the editor holds an independent
  // blank. Guard already-rendered source callbacks as soon as that intent starts.
  const newDraftActive = useRef(false);
  const setBlankDraft = useCallback((next?: BlankChartDraft) => {
    // A file chosen before this new intent must not arrive after cancelling the blank.
    if (next) reader.cancel();
    newDraftActive.current = !!next;
    updateBlankDraft(next);
  }, [reader]);
  const imageWait = busy ? (work?.status === "saving" ? "保存中…" : "读取中…") : undefined;
  const pngLabel = imageWait ?? (choices.mismatch ? "请先核对视图" : blankDraft ? "导出原图 PNG" : styleDraft ? "导出待核稿 PNG" : editorDirty ? "导出已应用 PNG" : "导出 PNG");
  const jsonLabel = blankDraft ? "下载原图 JSON" : styleDraft ? "下载待核稿 JSON" : editorDirty ? "下载已应用 JSON" : "下载图表 JSON";
  const hasPendingDraft = useRef(false);
  const editorToggle = useRef<HTMLButtonElement>(null);
  const blankTrigger = useRef<HTMLButtonElement>(null);
  const editorOpen = editor === "open";
  const logoWrites = useProviderLogoWrites();
  const { pendingSaves } = logoWrites;
  const joinedId = library?.identity.id;
  const { xy } = drawing;
  const { figureStyle } = current.appearance;
  const frame = figureStyle?.frame;
  const protectedCard = Boolean(current.protectedBox || current.protectedInterval);
  const blockedActions = !!blankDraft || locked || pendingEdit || !!work?.dirty || editorDirty ||
    exporting || logoWrites.pending || (!work?.base && !!retryCopy);
  const quick = useGalleryQuickEdit({ current, spec, library: joinedId, shared, blocked: blockedActions || !!editor,
    card, pendingSaves, invalidateImport: reader.cancel, setError });
  const { isEditing: editingInline, active: inlineActive, titleTrigger, inlineTitle, canEditHead, returnFocus } = quick;
  const blocked = blockedActions || inlineActive;
  const genericBlocked = blocked || protectedCard;
  const { viewOwner, viewKey, ownerPending, effectivePanelMode, rememberPanel } = useGalleryPanel({
    current, library: joinedId, shared, blank: !!blankDraft, editor, setEditor,
    suspended: editorDirty || inlineActive || exporting || logoWrites.pending,
  });
  const imageDisabled = busy || choices.mismatch || logoWrites.pending || inlineActive;
  // Keep the source control in the tab order during each image attempt. The
  // existing useChartImage operation guard still rejects duplicate activation.
  const downloadingPng = image.pendingAction === "download";
  const imageExportState = galleryImageActions(image, imageDisabled);
  const reportDraftChange = useCallback((dirty: boolean) => {
    hasPendingDraft.current = dirty;
    setEditorDirty(dirty);
  }, [setEditorDirty]);
  const preventDraftReplacement = useCallback(() => {
    if (newDraftActive.current) {
      setEditor("open");
      setError("请先应用新图或取消新建，再切换图表或导入文件。");
      return true;
    }
    if (editingInline()) {
      setError("请先保存或取消当前编辑，再切换图表。");
      return true;
    }
    if (pendingSaves().length) return true;
    if (shared?.blocked()) {
      setError("请先等待保存完成或处理未保存的图表，再切换图表。");
      return true;
    }
    if (!hasPendingDraft.current) return false;
    setEditor("open");
    setError("请先应用或取消当前修改，再切换图表或导入文件。");
    return true;
  }, [setEditor, setError, pendingSaves, shared, editingInline]);
  const [providerLibOpen, setProviderLibOpen] = useState(false);
  const [galleryRangeControls, setGalleryRangeControls] = useState<HTMLDivElement | null>(null);
  useUnsavedWarning(editorDirty || inlineActive || unsaved.size > 0 || !!work?.dirty);
  // Subscribe so chart colors and logos follow provider edits.
  useCustomProviders();

  const reset = useCallback(() => {
    reader.cancel();
    setEditor(null);
    setBlankDraft(undefined);
    setError("");
  }, [reader, setBlankDraft]);
  const { input, loadFile, exportDocument, selectChart } = useGalleryDocuments({
    shared, current, select, save, library: joinedId, reader, image,
    preventDraftReplacement, editingInline, reset, setError,
  });

  function revise(patch: Partial<Pick<LibraryCard, "appearance" | "spec">>) {
    if (newDraftActive.current) return; // Includes in-paper appearance, selection and weights.
    reader.cancel();
    save({ ...current, ...patch, needsDownload: current.source !== null });
  }

  function updateAppearance(patch: Partial<ChartAppearance>) {
    if (current.protectedBox || current.protectedInterval) { setError("受保护图表请使用专用编辑；通用外观覆盖暂不可用。"); return; }
    revise({ appearance: { ...current.appearance, ...patch } });
  }

  function setSelection(selection: number[]) {
    if ("measures" in current.spec) revise({ spec: { ...current.spec, selection } });
  }

  function setWeights(weights: number[]) {
    if (current.spec.kind === "personality-ranking") revise({ spec: { ...current.spec, weights } });
  }

  function applyEditedSpec(nextSpec: ChartSpec) {
    // A borrowed structure can only create a new work in the original joined context.
    // Never quietly save it after A/B, library, head or pending-save changes.
    if(blankDraft?.template && !canEditHead(blankDraft.template.owner)) {
      setError("来源库、作品或版本已变化。模板新稿未保存，请先保留输入并重新核对。");return;
    }
    const seed = blankDraft ? blankDraft.template?.appearance ?? defaultChartAppearance : undefined;
    const { appearance: finalAppearance, confirmation } = planGalleryVisualEdit(current, nextSpec, seed);
    if (confirmation && !window.confirm(confirmation)) return;
    // A brand-new work is an allowlist, not a spread of the viewed card. This
    // also excludes any future source-bound metadata that LibraryCard may gain.
    const draft:LibraryCard=blankDraft ? {
      id:newChartId(),source:blankDraft.template?"个人模板新建":"空白新建",needsDownload:true,
      spec:nextSpec,appearance:finalAppearance,
    } : {
      ...current,id:current.source===null?newChartId():current.id,source:current.source??"可视化编辑",needsDownload:true,
      spec:nextSpec,appearance:finalAppearance,
    };
    if (shared) {
      if (!shared.applyVisual(draft)) return;
    } else save(draft);
    returnFocus(draft.id, () => editorToggle.current);
    if(!blankDraft) rememberPanel("closed");
    reportDraftChange(false);
    reset();
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }

  function collapseEditor() {
    if (!newDraftActive.current) rememberPanel("closed");
    setEditor(hasPendingDraft.current || newDraftActive.current ? "collapsed" : null);
    editorToggle.current?.focus();
  }

  function cancelEdit() {
    if(!blankDraft) rememberPanel("closed");
    const origin = blankDraft ? blankTrigger : editorToggle;
    reportDraftChange(false);
    setBlankDraft(undefined);
    setEditor(null);
    setError("");
    // Focus only after the initiating control is enabled again. In particular,
    // do not scroll a narrow page to the neighbouring regular edit control.
    requestAnimationFrame(() => origin.current?.focus({ preventScroll: true }));
  }

  const activePaper = activeFigurePaper(frame);
  const separateCumulativeTools = separatesCumulativeControls(spec, activePaper);
  const copyLibrary=library?.identity.id;
  const copyBase=work?.base?.id===current.id?work.base:undefined;
  const copyMatches=(base:Item)=>{
      const actual=shared?.read();
      return Boolean(!newDraftActive.current&&actual?.base===base&&actual.status==="saved"&&!actual.dirty&&
        !actual.copying&&!actual.templateDraft&&!actual.edits?.files.length&&
        !hasPendingDraft.current&&!pendingSaves().length);
  };
  const copyControlProps={library:copyLibrary,base:copyBase,disabled:genericBlocked,matches:copyMatches};
  const editing = <>
    {editor && (
      <div id="library-visual-editor" className={motion.editorDisclosure} data-open={editorOpen} inert={locked || !editorOpen}
        data-export-exclude="true" onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229 ||
              event.repeat || !editorOpen || logoWrites.pending || !(event.target instanceof Element) ||
              event.target.closest("dialog, select, [role=combobox], [popover]")) return;
          event.stopPropagation();
          event.preventDefault();
          collapseEditor();
        }}>
        {current.protectedInterval && !blankDraft
          ? <ProtectedIntervalEditor key={current.id + ":" + (work?.base?.version ?? 0)}
              initial={current.protectedInterval} onApply={next => shared?.saveProtectedInterval(current, work?.base, next) ?? Promise.resolve(false)}
              onClose={cancelEdit} onDraftChange={reportDraftChange} />
          : current.protectedBox && !blankDraft
          ? <ProtectedBoxEditor key={current.id + ":" + (work?.base?.version ?? 0)}
              initial={current.protectedBox} onApply={next => shared?.saveProtected(current, next) ?? Promise.resolve(false)}
              onClose={cancelEdit} onDraftChange={reportDraftChange} />
          : <ChartVisualEditor key={blankDraft?"blank":viewKey} logoWrites={logoWrites} spec={blankDraft?.spec??spec} active={editorOpen} initialMode={blankDraft?"visual":effectivePanelMode} onModeChange={mode=>{if (!blankDraft) rememberPanel(mode);}} onApply={applyEditedSpec} onClose={cancelEdit} onDraftChange={reportDraftChange} />}
      </div>
    )}
    {(xy || ["trait-elo", "fingerprint", "matrix"].includes(spec.kind) || choices.mismatch ||
      !!(choices.values.measureHighlight || choices.values.modelHighlight || choices.values.categoryHighlight)) &&
      <ChartChoiceNotice className={styles.inlineNote} disabled={locked || pendingEdit} />}
  </>;
  const edits = <>
    <GalleryFigureTools current={current} drawing={drawing} library={joinedId} shared={shared} card={card}
      choices={choices} builtInId={builtInId} disabled={genericBlocked} updateAppearance={updateAppearance}
      applyFigure={(next, intent) => {
        if (newDraftActive.current) return false;
        if (!shared) return updateAppearance({ figureStyle: next });
        if (shared.read() !== work || (work?.base && work.base.id !== current.id) ||
            hasPendingDraft.current || pendingSaves().length) return false;
        reader.cancel();
        return shared.setFigure(current, next, intent);
      }} />
    <button inert={locked} ref={editorToggle} type="button" id="library-toggle-editor" disabled={inlineActive || logoWrites.pending || (pendingEdit && !editorOpen && work?.review?.entry.field !== "title")} className={`${builderStyles.iconBtn} ${motion.interactivePill}`}
      aria-expanded={editorOpen} aria-controls={editor ? "library-visual-editor" : undefined}
      onClick={() => {
        if (editorOpen) collapseEditor();
        else { if (!editor) setBlankDraft(undefined); setEditor("open"); if(!blankDraft) rememberPanel(editor?effectivePanelMode:"visual"); }
      }}>
      <SlidersHorizontal size={14} /> {editorOpen ? "收起可视化编辑" : blankDraft ? "继续编辑新图" : editorDirty ? "继续编辑草稿" : current.protectedInterval ? "编辑受保护区间" : current.protectedBox ? "编辑受保护箱线" : <span>可视化编辑<span className={styles.editSuffix}> / 坐标轴</span></span>}
    </button>
  </>;
  const creation = <>
    <button type="button" id="library-new-blank-chart" ref={blankTrigger} className={builderStyles.iconBtn}
      disabled={genericBlocked || Boolean(editor)} onClick={() => {
        if (preventDraftReplacement()) return;
        const seed = blankChartFrom(spec);
        if (seed) { setBlankDraft({spec:seed}); setEditor("open"); }
      }}>按此图型新建</button>
    {viewOwner?.confirmed && <NativeChartTemplatePanel key={viewKey+":"+viewOwner.confirmed.version}
      library={viewOwner.confirmed.library} document={current} disabled={genericBlocked || Boolean(editor)}
      currentLibrary={()=>viewOwner.confirmed && canEditHead(viewOwner.confirmed) ? viewOwner.confirmed.library : undefined}
      begin={(blank:ChartDocument)=>{
        const owner=viewOwner.confirmed;
        if(!owner || !canEditHead(owner) || preventDraftReplacement())return;
        setBlankDraft({spec:blank.spec,template:{appearance:blank.appearance,owner:{...owner}}});
        setEditor("open");setError("");
      }} />}
    {viewOwner?.confirmed && <NativeChartPublicationPanel key={"native-publication-"+viewKey+":"+viewOwner.confirmed.version}
      owner={viewOwner.confirmed} disabled={genericBlocked||Boolean(editor)} canPublish={isNativeObservationSpec(spec)}
      alive={()=>Boolean(viewOwner.confirmed && canEditHead(viewOwner.confirmed))} />}
    <GalleryEditableCopyControl kind={spec.kind} {...copyControlProps} />
  </>;

  return (
    <WorkspaceMain className={`${builderStyles.workspace} ${styles.workspace}`}>
      <span className="sr-only" role="status" id="library-download-status">{deliveryStatus}</span>
      <WorkspaceHeader current="charts" pendingWritesAction={() => [...pendingSaves(), ...shared?.pending() ?? []]} hasUnsavedChangesAction={() => editingInline() || hasPendingDraft.current || unsaved.size > 0 || !!work?.dirty} actions={<>
        <button id="library-provider-lib" type="button" aria-haspopup="dialog" aria-expanded={providerLibOpen} onClick={() => setProviderLibOpen(true)}><Palette size={15} /> 厂商库</button>
        <button id="library-png" {...imageExportState} aria-busy={downloadingPng || undefined} onClick={savePng}><Download size={16} /> {downloadingPng ? "正在导出…" : pngLabel}</button>
        <button id="library-export" disabled={inlineActive || exporting && !!work?.base?.version && !work.dirty} onClick={exportDocument}><Download size={16} /> {jsonLabel}</button>
        <button id="library-import" disabled={Boolean(blankDraft) || busy || work?.dirty || Boolean(current.protectedInterval)} className={builderStyles.primary} onClick={() => { if (!preventDraftReplacement()) input.current?.click(); }}><FileUp size={16} /> 导入图表 JSON</button>
        <input id="library-file" type="file" ref={input} accept=".json,application/json" onChange={loadFile} hidden />
      </>} />
      <WorkspaceHeading title="榜单图表库">
        <span>{chartExamples.length} 种图型</span>
      </WorkspaceHeading>
      <div className={builderStyles.content}>
        <LogoWriteFeedback writes={logoWrites} />
        {error && <p className={builderStyles.error} id="library-import-error" role="alert">{error}</p>}
        {[...issues].map(([id, message]) => <p key={id} className={builderStyles.error} role="alert">{message}</p>)}
        {shared && <GalleryJoinedToolbar key={joinedId} shared={shared} current={current} library={joinedId}
          blocked={blocked} blank={!!blankDraft} editorDirty={editorDirty} logoWrites={logoWrites} quick={quick}
          preventDraftReplacement={preventDraftReplacement}
          hasInput={() => newDraftActive.current || editingInline() || hasPendingDraft.current}
          reset={reset}
          selectFirst={() => select(allBuiltInCharts[0].id)} />}
        <GalleryRecoveryRecords shared={shared} work={work} cards={cards}
          blocked={Boolean(blankDraft) || busy || editorDirty || logoWrites.pending}
          titleOpen={inlineActive} activeEditor={() => newDraftActive.current || editingInline()}
          pendingInput={() => hasPendingDraft.current || pendingSaves().length > 0}
          beginCopyRead={reset}
          closeEditor={() => setEditor(null)} setError={setError} />
        {!joined && current.source !== null && !unsaved.has(current.id) && <p id="library-custom-status" className={builderStyles.notice} role="status">
          {current.needsDownload ? "已应用，尚未下载 JSON。" : "自定义图表。"}当前标签页会保留此图，跨浏览器使用请下载 JSON。
        </p>}
        {blankDraft && <p id="library-new-draft-scope" className={builderStyles.notice} role="status" data-export-exclude="true">新图从空白开始。保存为独立作品，不会改当前图。应用前，预览、复制和导出仍是原图；原图外观已锁定。请先应用新稿，再调整新作的皮肤、样式或外框。</p>}
        {editorDirty && !blankDraft && <p id="library-pending-edit" className={builderStyles.notice} role="status">修改尚未应用。预览与下载使用已应用的图表。</p>}
        <div className={styles.dashboard}>
          <ChartLibraryNavigation cards={cards} current={current} spec={spec} joined={joined} locked={locked} selectChart={selectChart} />
          <ChartChoices.Provider value={choices}>
          <GalleryToolbar image={image} locked={locked} editorDirty={editorDirty} pngLabel={pngLabel}
            wait={imageWait} imageDisabled={imageDisabled} native={isNativeObservationSpec(spec)} edits={edits} creation={creation}
            appearance={<GalleryAppearance drawing={drawing} locked={locked} pendingEdit={pendingEdit}
              disabled={Boolean(blankDraft) || protectedCard} update={updateAppearance}
              themeBlocked={!!work?.base?.version && (editorDirty || !!work.review?.entry.field || (!work.review && pendingEdit))}
              setTheme={theme => {
                if (newDraftActive.current) return;
                if (!shared) return updateAppearance({ theme });
                reader.cancel();
                shared.setTheme(current, theme);
              }} />}
            preflight={<ChartExportPreflight card={card} source={current} work={work} library={joinedId}
              choices={choices.values} projection={projection} disabled={imageDisabled || exporting || !!work?.copying}
              dirty={editorDirty} pendingStyle={styleDraft} className={builderStyles.iconBtn}
              stillHere={() => !shared || shared.read() === work} />}>
            {protectedCard && <small className={styles.inlineNote}>普通 JSON 仅含图表数据。保留来源关联请使用整库备份。</small>}
            {builtInGuide && <small className={styles.inlineNote} data-export-exclude="true">{builtInGuide}</small>}
          </GalleryToolbar>
          {editing}
          {activePaper && spec.kind !== "cumulative" &&
            <div ref={setGalleryRangeControls} data-export-exclude="true" role="group"
              aria-label="图表编辑" className={styles.paperTools} inert={locked || pendingEdit} />}
          <GalleryCanvas framed={Boolean(activePaper)} library={library?.identity.id} work={current.id} savedOwner={viewOwner} ownerPending={ownerPending}>
            <ChartSheet drawing={drawing} place="gallery" cardRef={card} builtInId={builtInId}
              rangeControlHost={activePaper ? galleryRangeControls : undefined}
              locked={locked} pending={pendingEdit || inlineActive} origin={current.id} inlineTitle={inlineTitle} inlineTitleTrigger={titleTrigger}
              update={updateAppearance} protectedIntervalView={Boolean(current.protectedInterval)}
              selectionVisible={!blankDraft && !editorOpen && !editorDirty}
              onWeightsChange={setWeights} onSelect={setSelection} onGalleryColumnActivate={quick.onColumnActivate} />
          </GalleryCanvas>
          <GalleryData spec={spec} appearance={current.appearance} choices={choices.values} />
          {spec.kind === "cumulative" && (activePaper?.trimExtraPaper || separateCumulativeTools) && <div ref={setGalleryRangeControls} data-export-exclude="true"
            role={separateCumulativeTools ? "group" : undefined} aria-label={separateCumulativeTools ? "累计图操作与明细" : undefined}
            data-cumulative-paper-tools={separateCumulativeTools ? "" : undefined}
            className={separateCumulativeTools ? styles.cumulativePaperTools : styles.tightPaperControls} inert={locked || pendingEdit} />}
          </ChartChoices.Provider>
        </div>
      </div>
      {quick.columnDialog}
      {providerLibOpen && <ProviderLibraryModal onClose={() => setProviderLibOpen(false)} />}
    </WorkspaceMain>
  );
}
