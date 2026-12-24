"use client";

import { applyGalleryColumnMark, galleryColumnEditorKey } from "../../../shared/charts/gallery-column-presentation";
import { GalleryColumnEditor, type GalleryColumnDraft } from "./gallery-column-editor";
import { blankChartFrom } from "./blank-chart-spec";

import { LinearYDisplayControl } from "./linear-y-display-control";
import { ChartAnnotationPanel } from "./chart-annotation-panel";
import { annotationAxes } from "../../../shared/charts/author-annotations";
import { PointLabelPlacementControl } from "./point-label-placement-control";
import { pointLabelSource } from "../../../shared/charts/point-label-offsets";
import { acceptsLinearXDisplay, acceptsLinearYDisplay } from "../../../shared/charts/chart-axis-display";

import { asStaticChartTemplate, builtInChartCaption } from "./template-captions";
import { activeFigurePaper } from "../../../shared/figure-frame";
import { readFigureAspectGeometry, readFigureViewport } from "../figure-frame-content";
import { canvasRememberKey, FigureCanvasViewport } from "../figure-canvas-viewport";
import { figureRankColumnKey, galleryFigureTableRowKey } from "../../../shared/figure-frame";

import { type ChangeEvent, type MouseEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ClipboardCopy, Download, FileUp, ImageDown, Palette, SlidersHorizontal } from "lucide-react";

import { preventRepeatedBoardAction } from "../board-action";
import { GalleryRecoveryRecords } from "./gallery-recovery-records";
import { paints, paintValue, resolveFigure, withFigureFrame } from "../../../shared/figure-style";
import { chartArtwork, chartPaintScope, chartPalette, liveSeries } from "./chart-surface";
import { FigureFrameEditor } from "../figure-frame-editor";
import { framePaint } from "../figure-frame-render";
import { FigureStyleEditor } from "../figure-style-editor";
import { figureCardStyle, figureDark } from "../figure-paint";
import { saveFeedback } from "../save-feedback";
import builderStyles from "../builder.module.css";
import { CompactTools } from "../compact-tools";
import { LogoWriteFeedback, useProviderLogoWrites } from "../use-provider-logo-writes";
import { useCustomProviders } from "../custom-logos";
import { downloadJson } from "../download-json";
import { ProviderLibraryModal } from "../provider-library-modal";
import { WorkspaceHeader, WorkspaceHeading, WorkspaceMain } from "../workspace-header";
import type { ChartExample } from "./chart-examples";
import { chartExamples } from "./examples";
import { GalleryEditableCopyControl } from "./gallery-editable-copy-control";
import type { Item } from "../../../shared/work-items";
import { ChartVisualEditor } from "./chart-visual-editor";
import { NativeChartTemplatePanel } from "./native-chart-template-panel";
import { NativeChartPublicationPanel } from "./native-chart-publication-panel";
import { isNativeObservationSpec } from "../../../shared/charts/native-observation-order";
import { joinedHeaders, pinWorkDestination } from "../work-session-headers";
import type {ChartDocument} from "../../../shared/charts/chart-document";
import { ProtectedBoxEditor } from "./protected-box-editor";
import { ProtectedIntervalEditor } from "./protected-interval-editor";
import { releasePresets } from "./release-presets";
import { planGalleryVisualEdit } from "./gallery-visual-edit-plan";
import { defaultChartAppearance, readChartDocument, serializeChartDocument, type ChartAppearance } from "./chart-document";
import { useChartLibrarySession, type LibraryCard } from "./chart-library-session";
import { ChartLibraryNavigation } from "./chart-library-navigation";
import { GalleryCombinationWorks } from "./gallery-combination-works";
import { separatesCumulativeControls } from "../../../shared/charts/cumulative-paper";
import { styleKey } from "./figure-field";
import { ChartExportPreflight } from "./chart-export-preflight";
import { useChartImage } from "./use-chart-image";
import {createSavedWorkViews,type ViewOwner,type ViewPanel} from "../saved-work-view";
const savedViews = createSavedWorkViews();
import { useJoinedLibrary } from "../work-session";
import { useUnsavedWarning } from "../use-unsaved-warning";
import motion from "../motion.module.css";
import { chartDefinitions } from "../../../shared/charts/chart-definitions";
import type { ChartSpec } from "./chart-spec";
import { ChartChoiceNotice, ChartChoices, FrameLegend, StylePreview, useChartChoices } from "./chart-preview";
import { galleryStyleSlots } from "./metric-paint";
import { MetricView } from "./metric-views";
import { XYView } from "./xy-view";
import { resolveModelColorList } from "../color-palette";
import styles from "./library.module.css";
import { GalleryData } from "./chart-data";
import { chartCaption, changesLine, chartDrawing, ChartPaper, ChartView } from "./chart-library-artwork";
export { chartDrawing, ChartPaper, ChartSourceNote, ChartView } from "./chart-library-artwork";

type TemplateOwner={library:string;id:string;version:number};
type BlankChartDraft={spec:ChartSpec;template?:{appearance:ChartAppearance;owner:TemplateOwner}};
const allBuiltInCharts: ChartExample[] = [...chartExamples, ...releasePresets];

// A matching data-frame-role by itself does not make a legend movable.
// These views actually consume FrameLegend and render distinct top/bottom slots.
const movableGalleryLegendKinds = new Set<ChartSpec["kind"]>([
  "category", "group", "stack", "share", "radar", "paired", "quarter", "heatmap",
  "scatter", "frontier", "linked", "line", "step", "calibration",
]);

function GalleryCanvas({ framed, library, work, children, savedOwner, ownerPending }: {
  framed: boolean; library?: string; work: string; children: ReactNode; savedOwner?: ViewOwner; ownerPending:boolean;
}) {
  if (!framed) return <div>{children}</div>;
  const remember = canvasRememberKey("gallery-chart", library, work);
  return <FigureCanvasViewport key={remember} rememberKey={remember} savedOwner={savedOwner} ownerPending={ownerPending} label="图表画布">{children}</FigureCanvasViewport>;
}

function newChartId() {
  return `custom-${Date.now()}-${crypto.randomUUID()}`;
}

export function ChartLibrary() {
  const library = useJoinedLibrary();
  const joined = !!library;
  const { current, cards, save, select, issues, unsaved, shared } = useChartLibrarySession(allBuiltInCharts, joined);
  const work = shared?.read();
  const pendingEdit = !!work?.edits?.files.length;
  const retryCopy = work?.copying ?? work?.copies?.files.find(item => item.source === current.id);
  const canRestoreTemplate = Boolean(retryCopy?.templateStyle && !work?.templateDraft);
  const busy = work?.status === "saving" || work?.status === "loading";
  const [manualRefresh, setManualRefresh] = useState<{ owner: NonNullable<typeof shared> }>();
  const refreshReading = work?.status === "loading" && manualRefresh?.owner === shared;
  // Keep commands locked without making the returning style trigger inert:
  // Firefox drops focus to BODY if its dialog closes inside an inert dashboard.
  const locked = busy || !!work?.copying || !!work?.templateDraft;
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const latestImport = useRef(0);
  const choices = useChartChoices({ id: current.id, libraryId: library?.identity.id,
    previewOrigin: work?.previewOrigin, spec: current.spec });
  const { card, styleDraft, allowExportActivation, exportSavedJson, exporting, pendingAction, deliveryStatus, cardImageError, copiedPng, savePng, saveCardPng, saveTransparentPng, saveNativeSvg, saveNativePdf, handleCopyPng } = useChartImage(current, setError, choices.values, library?.identity.id, shared?.read);
  const [editor, setEditor] = useState<"open" | "collapsed" | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [panelMode,setPanelMode]=useState<{key:string;mode:"visual"|"json"}>();
  const [blankDraft, updateBlankDraft] = useState<BlankChartDraft>();
  // The paper still shows the source while the editor holds an independent
  // blank. Guard already-rendered source callbacks as soon as that intent starts.
  const newDraftActive = useRef(false);
  const setBlankDraft = useCallback((next?: BlankChartDraft) => {
    // A file chosen before this new intent must not arrive after cancelling the blank.
    if (next) latestImport.current++;
    newDraftActive.current = !!next;
    updateBlankDraft(next);
  }, []);
  const [intervalChoice, setIntervalChoice] = useState<{ id: string; version: number }>();
  const [titleEdit, setTitleEdit] = useState<{ id: string; version: number; library: string; value: string }>();
  const editingTitle = useRef(false);
  const titleTrigger = useRef<HTMLButtonElement>(null);
  const imageWait = busy ? (work?.status === "saving" ? "保存中…" : "读取中…") : undefined;
  const pngLabel = imageWait ?? (choices.mismatch ? "请先核对视图" : blankDraft ? "导出原图 PNG" : styleDraft ? "导出待核稿 PNG" : editorDirty ? "导出已应用 PNG" : "导出 PNG");
  const jsonLabel = blankDraft ? "下载原图 JSON" : styleDraft ? "下载待核稿 JSON" : editorDirty ? "下载已应用 JSON" : "下载图表 JSON";
  const feedback = saveFeedback(!work || work.status === "template" ? "idle" : work.status, {
    draft: editorDirty || Boolean(work?.dirty), review: pendingEdit || Boolean(work?.review),
  });
  const hasPendingDraft = useRef(false);
  const editorToggle = useRef<HTMLButtonElement>(null);
  const blankTrigger = useRef<HTMLButtonElement>(null);
  const editorOpen = editor === "open";
  const logoWrites = useProviderLogoWrites();
  const { pendingSaves } = logoWrites;
  const imageDisabled = busy || choices.mismatch || logoWrites.pending || Boolean(titleEdit);
  // Keep the source control in the tab order during each image attempt. The
  // existing useChartImage operation guard still rejects duplicate activation.
  const downloadingPng = pendingAction === "download";
  const copyingPng = pendingAction === "copy";
  const transparentPng = pendingAction === "transparent";
  const imageExportState = {
    disabled: imageDisabled,
    "aria-disabled": exporting || undefined,
    onKeyDown: preventRepeatedBoardAction,
  };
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
    if (editingTitle.current) {
      setError("先保存或取消当前标题，再切换图表。");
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
  }, [setEditor, setError, pendingSaves, shared]);
  const [providerLibOpen, setProviderLibOpen] = useState(false);
  const [galleryRangeControls, setGalleryRangeControls] = useState<HTMLDivElement | null>(null);
  const { theme: cardTheme, paletteMode, labelPosition, figureStyle } = current.appearance;
  useUnsavedWarning(editorDirty || Boolean(titleEdit) || unsaved.size > 0 || !!work?.dirty);
  // Subscribe so chart colors and logos follow provider edits.
  useCustomProviders();

  useEffect(() => {
    function openLinkedChart(event?: HashChangeEvent) {
      const hash = window.location.hash.slice(1);
      const linked =
        allBuiltInCharts.find((example) => example.id === hash) ??
        chartExamples.find((example) => example.spec.kind === hash);
      if (linked) {
        if (preventDraftReplacement()) {
          if (event) window.history.replaceState(null, "", event.oldURL);
          return;
        }
        latestImport.current += 1;
        select(linked.id);
        setEditor(null);
        setBlankDraft(undefined);
        setError("");
      }
    }
    // Joining starts a directory read. Resolve a preset link only after that
    // read, never over an explicit saved work, a new navigation or a draft.
    const initialHash = window.location.hash;
    const joining = shared?.read().status === "loading" && initialHash ? shared.pending()[0] : undefined;
    let active = true;
    if (joining) {
      void joining.then(loaded => {
        if (active && loaded && shared?.viewLibrary() && shared.read().status === "template" &&
            window.location.hash === initialHash) openLinkedChart();
      });
    } else openLinkedChart();
    window.addEventListener("hashchange", openLinkedChart);
    return () => {
      active = false;
      window.removeEventListener("hashchange", openLinkedChart);
      latestImport.current++;
    };
  }, [preventDraftReplacement, select, setBlankDraft, shared]);

  function revise(patch: Partial<Pick<LibraryCard, "appearance" | "spec">>) {
    if (newDraftActive.current) return; // Includes in-paper appearance, selection and weights.
    latestImport.current++;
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

  function exportDocument(event: MouseEvent<HTMLButtonElement>) {
    if (!allowExportActivation(event) || editingTitle.current) return;
    const download = () => downloadJson(serializeChartDocument({ spec: current.spec, appearance: current.appearance }),
      `chart-${current.spec.kind}${styleDraft ? "-pending" : ""}.json`);
    // Only a live, saved chart needs a head check. A local draft is also
    // the user's offline recovery copy and must stay downloadable.
    if (work?.base?.version && !work.dirty) return exportSavedJson(download);
    try {
      download();
      if (!shared && current.needsDownload) save({ ...current, needsDownload: false });
    } catch (issue) {
      setError(`图表 JSON 下载失败。${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const destination = pinWorkDestination(library?.identity.id);
    if (!destination() || preventDraftReplacement()) return;
    const revision = ++latestImport.current;
    const currentRead = () => revision === latestImport.current && destination();
    try {
      if (file.size > 2 * 1024 * 1024) throw new RangeError("文件须小于或等于 2 MB。");
      const text = await file.text();
      if (!currentRead()) return;
      const next = readChartDocument(text);
      if (preventDraftReplacement()) return;
      save({ ...next, id: newChartId(), source: file.name, needsDownload: false });
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setEditor(null);
      setError("");
    } catch (issue) {
      if (!currentRead()) return;
      setError(`${file.name} · ${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  function selectChart(chart: ChartExample) {
    if (preventDraftReplacement()) return;
    latestImport.current += 1;
    select(chart.id);
    const isRelease = releasePresets.some((item) => item.id === chart.id);
    const fragment = chart.id.startsWith("custom-") ? "" : isRelease ? `#${chart.id}` : `#${chart.spec.kind}`;
    window.history.replaceState(null, "", window.location.pathname + window.location.search + fragment);
    setEditor(null);
    setBlankDraft(undefined);
    setError("");
  }

  function templateOwnerCurrent(owner:TemplateOwner) {
    const latest=shared?.read();
    return joinedHeaders()["X-WildBench-Library"]===owner.library && shared?.viewLibrary()===owner.library &&
      current.id===owner.id && latest?.base?.id===owner.id && latest.base.version===owner.version &&
      latest.status==="saved" && !latest.dirty && !latest.copying && !latest.review && !latest.templateDraft &&
      !latest.edits?.files.length && !pendingSaves().length && !current.protectedInterval && !current.protectedBox;
  }

  function applyEditedSpec(nextSpec: ChartSpec) {
    // A borrowed structure can only create a new work in the original joined context.
    // Never quietly save it after A/B, library, head or pending-save changes.
    if(blankDraft?.template && !templateOwnerCurrent(blankDraft.template.owner)) {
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
    if(!blankDraft) rememberPanel("closed");
    reportDraftChange(false);
    setBlankDraft(undefined);
    latestImport.current++;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setEditor(null);
    setError("");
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

  const builtInId = current.source === null ? current.id : undefined;
  const builtInGuide = builtInId ? builtInChartCaption(builtInId)?.guide : undefined;
  const spec = builtInGuide ? asStaticChartTemplate(current.id, current.spec) : current.spec;
  const drawing = chartDrawing(spec, current.appearance);
  const { defaults, xy, radar, groups, roster, projected, whole, customSkin, customMarks, position, dark, mode,
    customPalette, byMeasure } = drawing;
  // Model paint also depends on the live provider library, not just the spec.
  const colors = radar && resolveModelColorList(radar.rows, paletteMode, {}, {}, [], dark);
  const series = galleryStyleSlots(spec, groups, colors, byMeasure, choices.values);
  const paletteAvailable = chartDefinitions[spec.kind].palette && !(figureStyle && byMeasure);
  const frame = figureStyle?.frame;
  const [columnEdit, setColumnEdit] = useState<GalleryColumnDraft>();
  const [columnError, setColumnError] = useState("");
  const columnTrigger = useRef<Element | null>(null);
  const activePaper = activeFigurePaper(frame);
  const separateCumulativeTools = separatesCumulativeControls(spec, activePaper);
  const customThemeHint = frame && frame.background !== "auto" ? "已指定画布底色，恢复自动底色后可修改图卡皮肤。" : customMarks || customSkin ? "已使用自定样式，可在图表样式中恢复默认。" : undefined;
  const blocked = Boolean(blankDraft) || locked || pendingEdit || !!work?.dirty || editorDirty || Boolean(titleEdit) || exporting || logoWrites.pending || (!work?.base && !!retryCopy);
  const canEditColumn = Boolean(shared && spec.kind === "column" && work?.base?.version && work.base.id === current.id && library && !blocked && !editor);
  const protectedCard = Boolean(current.protectedBox || current.protectedInterval);
  const genericBlocked = blocked || protectedCard;
  const joinedId=library?.identity.id, captured=shared?.viewLibrary(), displayId=current.id;
  const baseId=work?.base?.id, baseVersion=work?.base?.version;
  const serverReady=work?.status==="saved" && !work.dirty && !work.copying && !work.review && !work.templateDraft &&
    !protectedCard && !blankDraft && !pendingEdit;
  const viewOwner=useMemo<ViewOwner|undefined>(() => serverReady && joinedId && captured===joinedId &&
    baseId===displayId && baseVersion ? {editor:"gallery-chart",joinedLibrary:joinedId,displayWork:displayId,
      source:"saved",confirmed:{library:captured,id:baseId,version:baseVersion}} : undefined,
    [serverReady,joinedId,captured,displayId,baseId,baseVersion]);
  const viewKey=JSON.stringify([joinedId??null,displayId]);
  const effectivePanelMode=panelMode?.key===viewKey ? panelMode.mode : "visual";
  const ownerPending=Boolean(shared && !protectedCard && !blankDraft && (work?.status==="loading" || work?.status==="saving"));
  const canRestorePanel=Boolean(viewOwner && !editorDirty && !titleEdit && !columnEdit && !exporting && !logoWrites.pending);
  function rememberPanel(panel: ViewPanel) {
    setPanelMode({ key: viewKey, mode: panel === "closed" ? effectivePanelMode : panel });
    savedViews.recordUserChange(viewOwner, { panel });
  }
  // Read once on entry to a confirmed work. A deliberate opening or an
  // existing draft wins even when the directory was still loading.
  if (panelMode && panelMode.key !== viewKey) {
    setPanelMode(undefined);
  } else if (!panelMode && canRestorePanel && viewOwner) {
    const panel = editor === null ? savedViews.read(viewOwner)?.panel : undefined;
    setPanelMode({ key: viewKey, mode: panel === "json" ? "json" : "visual" });
    if (panel === "visual" || panel === "json") setEditor("open");
  }
  const copyLibrary=library?.identity.id;
  const copyBase=work?.base?.id===current.id?work.base:undefined;
  const copyMatches=(base:Item)=>{
      const actual=shared?.read();
      return Boolean(!newDraftActive.current&&actual?.base===base&&actual.status==="saved"&&!actual.dirty&&
        !actual.copying&&!actual.templateDraft&&!actual.edits?.files.length&&
        !hasPendingDraft.current&&!pendingSaves().length);
  };
  const copyControlProps={library:copyLibrary,base:copyBase,disabled:genericBlocked,matches:copyMatches};
  const canEditTitle = Boolean(!protectedCard && !columnEdit && shared && work?.base?.version && work.base.id===current.id && library && !blocked && !editor);
  function startTitle(){
    if (!canEditTitle || !work?.base || !library || editingTitle.current) return;
    editingTitle.current=true;
    setTitleEdit({id:work.base.id,version:work.base.version,library:library.identity.id,value:current.spec.title});
    setError("");
  }
  function closeTitle(returnFocus: boolean) {
    editingTitle.current=false;
    setTitleEdit(undefined);
    if (returnFocus && titleEdit && shared) {
      const owner=titleEdit;
      requestAnimationFrame(()=>{
        const now=shared.read().base, trigger=titleTrigger.current;
        if (shared.viewLibrary()===owner.library && now?.id===owner.id && now.version===owner.version &&
            !editingTitle.current && trigger?.isConnected && !trigger.disabled) trigger.focus({preventScroll:true});
      });
    }
  }
  function keepTitle(){
    if (!titleEdit || !shared || !editingTitle.current) return;
    const text=titleEdit.value.trim();
    if (!text || text.length>100) return;
    const actual=shared.read();
    if (library?.identity.id!==titleEdit.library || current.id!==titleEdit.id || actual.base?.id!==titleEdit.id ||
        actual.base.version!==titleEdit.version || actual.dirty || actual.status!=="saved" ||
        actual.edits?.files.length || pendingSaves().length) {
      setError("图表版本已变化。标题未保存，请取消后重新打开。");
      return;
    }
    if (text===current.spec.title) { closeTitle(true); return; }
    if (shared.applyVisual({...current,spec:{...current.spec,title:text}})) closeTitle(false);
  }
  const matchesTitleOwner=Boolean(titleEdit && library && titleEdit.library===library.identity.id && titleEdit.id===current.id);
  // Only a confirmed different chart gets a discard control. Never show its predecessor's text there.
  const displacedTitle=Boolean(titleEdit && !matchesTitleOwner && work?.status==="saved" && work.base?.id===current.id);
  const inlineTitle = work?.base?.id===current.id && library ? {
    available: canEditTitle, value:matchesTitleOwner ? titleEdit?.value : undefined,
    start:startTitle, change:(text:string)=>setTitleEdit(edit=>edit?{...edit,value:text}:edit),
    save:keepTitle, cancel:()=>{ closeTitle(true);setError(""); },
  } : undefined;
  function startColumn(target: string, trigger: Element, paint: string, metric: string) {
    if (!canEditColumn || columnEdit || spec.kind !== "column" || !library || !work?.base) return;
    const index = spec.rows.findIndex((row, i) => galleryColumnEditorKey(row, i) === target);
    const axis = spec.measures.findIndex(m => m.label === metric);
    if (index < 0 || axis < 0) return;
    const row = spec.rows[index];
    const value = row.values[axis];
    if (value === null) return;
    const mark = current.appearance.columnMarks?.find(item => item.id === row.galleryRowId);
    columnTrigger.current = trigger;
    setColumnError("");
    setColumnEdit({ library: library.identity.id, work: current.id, version: work.base.version, target,
      name: row.name, provider: row.provider, sourcePosition: index + 1, metric,
      value: String(value) + (spec.measures[axis].unit ? " " + spec.measures[axis].unit : ""),
      defaultColor: /^#[a-f0-9]{6}$/i.test(paint) ? paint : "#694795", color: mark?.color, label: mark?.label });
  }
  function closeColumn() {
    setColumnEdit(undefined);
    setColumnError("");
    const trigger = columnTrigger.current;
    columnTrigger.current = null;
    requestAnimationFrame(() => {
      if (trigger instanceof SVGElement || trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    });
  }
  function keepColumn(options: { label?: string; color?: string }) {
    if (!columnEdit || !shared || current.spec.kind !== "column") return;
    const actual = shared.read();
    if (library?.identity.id !== columnEdit.library || current.id !== columnEdit.work || actual.base?.id !== columnEdit.work ||
        actual.base.version !== columnEdit.version || actual.dirty || actual.status !== "saved" || actual.edits?.files.length || pendingSaves().length) {
      setColumnError("图表版本已变化，未保存。请取消后重新选柱子。");
      return;
    }
    try {
      const next = applyGalleryColumnMark(current.spec, current.appearance.columnMarks ?? [], columnEdit.target,
        options, () => "col-" + crypto.randomUUID());
      if (next) {
        const appearance = { ...current.appearance };
        if (next.marks.length) appearance.columnMarks = next.marks;
        else delete appearance.columnMarks;
        latestImport.current++;
        shared.save({ ...current, spec: next.spec, appearance });
      }
      closeColumn();
    } catch (error) { setColumnError(error instanceof Error ? error.message : "未能保存柱子外观。"); }
  }
  const labelledPoints = pointLabelSource(spec);
  const noteAxes = annotationAxes(spec);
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
  const cardControls = <>
    <div className={styles.cardHeadTools} data-export-exclude="true">
      <FigureStyleEditor workKey={current.id} workTitle={spec.title} libraryId={library?.identity.id} value={figureStyle}
        revision={work?.base?.version} confirmedUndo={work?.confirmedUndo}
        mode={mode} series={series} defaults={defaults}
        disabled={genericBlocked}
        renderPreview={draft => {
          const next = framePaint(liveSeries(draft, roster), frame);
          const canvas = resolveFigure(chartPaintScope(spec.kind, next), defaults);
          const settings = { ...current.appearance, figureStyle: next };
          return <StylePreview.Provider value={true}><FrameLegend.Provider value={frame?.legend ?? "auto"}><div className={`${styles.card} ${styles.styleSample} ${builderStyles.aaCard}`}
            data-theme={paints(canvas, "background") ? figureDark(canvas) ? "dark" : "aa" : cardTheme} data-figure-style={canvas?.version}
            data-figure-channels={canvas?.applied?.join(" ")}
            style={figureCardStyle(canvas)}>
            <div className={styles.cardHead}><div><h2><span aria-hidden="true" />{spec.title}</h2>
              <p>{chartPalette(spec.kind, next) || (spec.kind === "linked" && changesLine(next)) ? chartCaption(spec, builtInId) : spec.description}</p></div></div>
            <div className={styles.cardBody}>
            {xy && <XYView sample spec={xy} figureStyle={chartArtwork(xy.kind, settings)} registeredUnits={settings.showRegisteredAxisUnits} xDisplay={acceptsLinearXDisplay(xy) ? settings.xDisplay : undefined} xTickDecimals={acceptsLinearXDisplay(xy) ? settings.xTickDecimals : undefined} yDisplay={acceptsLinearYDisplay(xy) ? settings.yDisplay : undefined} yTickDecimals={acceptsLinearYDisplay(xy) ? settings.yTickDecimals : undefined} pointLabelOffsets={settings.pointLabelOffsets} annotations={settings.annotations} />}
            {radar && <MetricView sample spec={radar} selection={radar.selection}
              library={{ settings: { ...settings, figureStyle: chartArtwork(radar.kind, settings) }, update: () => {} }}
              paletteMode={paletteMode} dark={figureDark(canvas, cardTheme === "dark")} />}
            {!xy && !radar && <ChartView spec={spec} selectionVisible={false}
              library={{ settings, update: () => {} }}
              labelPosition={paintValue(next, "labelPosition") ?? labelPosition} paletteMode={paletteMode} dark={figureDark(canvas, cardTheme === "dark")}
              onSelect={() => {}} onWeightsChange={() => {}} />}
            </div>
          </div></FrameLegend.Provider></StylePreview.Provider>;
        }}
        onApply={(next, intent) => {
          if (newDraftActive.current) return false;
          if (!shared) return updateAppearance({ figureStyle: next });
          if (shared.read() !== work || hasPendingDraft.current || pendingSaves().length) return false;
          latestImport.current++;
          return shared.setFigure(current, next, intent);
        }} />
      <button inert={locked} ref={editorToggle} type="button" id="library-toggle-editor" disabled={Boolean(titleEdit) || logoWrites.pending || (pendingEdit && !editorOpen && work?.review?.entry.field !== "title")} className={`${builderStyles.iconBtn} ${motion.interactivePill}`}
        aria-expanded={editorOpen} aria-controls={editor ? "library-visual-editor" : undefined}
        onClick={() => {
          if (editorOpen) collapseEditor();
          else { if (!editor) setBlankDraft(undefined); setEditor("open"); if(!blankDraft) rememberPanel(editor?effectivePanelMode:"visual"); }
        }}>
        <SlidersHorizontal size={14} /> {editorOpen ? "收起可视化编辑" : blankDraft ? "继续编辑新图" : editorDirty ? "继续编辑草稿" : current.protectedInterval ? "编辑受保护区间" : current.protectedBox ? "编辑受保护箱线" : <span>可视化编辑<span className={styles.editSuffix}> / 坐标轴</span></span>}
      </button>
      <button inert={locked} id="library-card-png" type="button" className={builderStyles.presetApplyBtn} {...imageExportState} aria-busy={downloadingPng || undefined} onClick={saveCardPng}>
        <ImageDown size={14} /> {downloadingPng ? "导出中…" : pngLabel}
      </button>
      <button inert={locked} id="library-copy-png" type="button" className={builderStyles.iconBtn} {...imageExportState} aria-busy={copyingPng || undefined} onClick={handleCopyPng}>
        {copiedPng ? <Check size={14} /> : <ClipboardCopy size={14} />} {copyingPng ? "复制中…" : imageWait ?? (copiedPng ? "已复制" : styleDraft ? "复制待核稿图片" : editorDirty ? "复制已应用图片" : "复制图片")}
      </button>
      <CompactTools id="library-chart-tools" label="更多工具">
        <button type="button" id="library-new-blank-chart" ref={blankTrigger} className={builderStyles.iconBtn}
          disabled={genericBlocked || Boolean(editor)} onClick={() => {
            if (preventDraftReplacement()) return;
            const seed = blankChartFrom(spec);
            if (seed) { setBlankDraft({spec:seed}); setEditor("open"); }
          }}>用此图型新建空白图</button>
        {viewOwner?.confirmed && <NativeChartTemplatePanel key={viewKey+":"+viewOwner.confirmed.version}
          library={viewOwner.confirmed.library} document={current} disabled={genericBlocked || Boolean(editor)}
          currentLibrary={()=>viewOwner.confirmed && templateOwnerCurrent(viewOwner.confirmed) ? viewOwner.confirmed.library : undefined}
          begin={(blank:ChartDocument)=>{
            const owner=viewOwner.confirmed;
            if(!owner || !templateOwnerCurrent(owner) || preventDraftReplacement())return;
            setBlankDraft({spec:blank.spec,template:{appearance:blank.appearance,owner:{...owner}}});
            setEditor("open");setError("");
          }} />}
        {viewOwner?.confirmed && <NativeChartPublicationPanel key={"native-publication-"+viewKey+":"+viewOwner.confirmed.version}
          owner={viewOwner.confirmed} disabled={genericBlocked||Boolean(editor)} canPublish={isNativeObservationSpec(spec)}
          alive={()=>Boolean(viewOwner.confirmed && templateOwnerCurrent(viewOwner.confirmed))} />}
        <select inert={locked}
          id="library-theme-select" title={customThemeHint} disabled={Boolean(blankDraft) || protectedCard || customSkin || !!work?.base?.version && (editorDirty || !!work.review?.entry.field || (!work.review && pendingEdit))}
          aria-label="图卡皮肤"
          className={builderStyles.toolSelect}
          value={customSkin ? "custom" : cardTheme}
          onChange={event => {
            if (newDraftActive.current) return;
            const theme = event.target.value as ChartAppearance["theme"];
            if (!shared) return updateAppearance({ theme });
            latestImport.current++;
            shared.setTheme(current, theme);
          }}
        >
          {customSkin && <option value="custom">已用自定样式</option>}
          <option value="aa">AA 经典白</option>
          <option value="dark">极客暗黑</option>
          <option value="warm">暖纸编辑</option>
          <option value="academic">学术极简</option>
        </select>
        <select inert={locked} id="library-palette-select" aria-label="模型配色" className={builderStyles.toolSelect} value={customMarks ? "custom" : paletteAvailable ? paletteMode : "provider"}
          title={customThemeHint} disabled={Boolean(blankDraft) || protectedCard || customMarks || pendingEdit || !paletteAvailable}
          onChange={event => updateAppearance({ paletteMode: event.target.value === "distinct" ? "distinct" : "provider" })}>
          {customMarks && <option value="custom">配色：{customPalette}</option>}
          <option value="provider">{paletteAvailable ? "配色：按厂商色" : byMeasure ? "配色：按基准" : "配色：图型默认"}</option>
          <option value="distinct">配色：高区分度多彩</option>
        </select>
        {(spec.kind === "column" || spec.kind === "category") && <select inert={locked} id="library-label-pos-select" title={customThemeHint} disabled={Boolean(blankDraft) || paints(whole, "labelPosition") || pendingEdit} aria-label="柱值位置" className={builderStyles.toolSelect} value={position}
          onChange={event => updateAppearance({ labelPosition: event.target.value as ChartAppearance["labelPosition"] })}>
          <option value="auto">柱值：自动</option>
          <option value="top">柱值：全部柱顶</option>
          <option value="inside">柱值：全部柱内</option>
        </select>}
        <GalleryEditableCopyControl kind={spec.kind} {...copyControlProps} />
        <ChartExportPreflight card={card} source={current} work={work} library={library?.identity.id} choices={choices.values}
          disabled={imageDisabled || exporting || !!work?.copying} dirty={editorDirty} pendingStyle={styleDraft}
          className={builderStyles.iconBtn} stillHere={()=>!shared || shared.read()===work} />
        <button inert={locked} id="library-transparent-png" type="button" className={builderStyles.iconBtn} {...imageExportState}
          aria-busy={transparentPng || undefined} onClick={saveTransparentPng}>
          <ImageDown size={14} /> {transparentPng ? "导出中…" : styleDraft ? "透明待核稿 PNG" : editorDirty ? "透明已应用 PNG" : "透明 PNG"}
        </button>
        {(spec.kind === "histogram" || spec.kind === "bullet" || spec.kind === "area-bubble" || spec.kind === "band-line") && <button inert={locked} id="library-native-svg" type="button" className={builderStyles.iconBtn}
          {...imageExportState} aria-busy={pendingAction === "svg" || undefined} onClick={saveNativeSvg}
          title="原生矢量数据版，独立排版，使用原始观测、单位和数据；不等同于当前画布截图。">
          <ImageDown size={14} /> {pendingAction === "svg" ? "导出中…" : "原生 SVG 数据版"}
        </button>}
        {(spec.kind === "histogram" || spec.kind === "bullet" || spec.kind === "area-bubble" || spec.kind === "band-line") && <button inert={locked} id="library-native-pdf" type="button" className={builderStyles.iconBtn}
          {...imageExportState} aria-busy={pendingAction === "pdf" || undefined} onClick={saveNativePdf}>
          <ImageDown size={14} /> {pendingAction === "pdf" ? "准备中…" : "打印 / 另存 PDF"}
        </button>}
      </CompactTools>
    </div>
    {protectedCard && <small className={styles.inlineNote} data-export-exclude="true">普通 JSON 仅含图表数据；保留来源关联请使用整库备份。</small>}
    {cardImageError && <div id="library-card-image-error" className={styles.cardImageError}
      data-export-exclude="true" role="alert">{cardImageError}</div>}
  </>;
  return (
    <WorkspaceMain className={`${builderStyles.workspace} ${styles.workspace}`}>
      <span className="sr-only" role="status" id="library-download-status">{deliveryStatus}</span>
      <WorkspaceHeader current="charts" pendingWritesAction={() => [...pendingSaves(), ...shared?.pending() ?? []]} hasUnsavedChangesAction={() => editingTitle.current || hasPendingDraft.current || unsaved.size > 0 || !!work?.dirty} actions={<>
        <button id="library-provider-lib" type="button" aria-haspopup="dialog" aria-expanded={providerLibOpen} onClick={() => setProviderLibOpen(true)}><Palette size={15} /> 厂商库</button>
        <button id="library-png" {...imageExportState} aria-busy={downloadingPng || undefined} onClick={savePng}><Download size={16} /> {downloadingPng ? "正在导出…" : pngLabel}</button>
        <button id="library-export" disabled={Boolean(titleEdit) || exporting && !!work?.base?.version && !work.dirty} onClick={exportDocument}><Download size={16} /> {jsonLabel}</button>
        <button id="library-import" disabled={Boolean(blankDraft) || busy || work?.dirty || Boolean(current.protectedInterval)} className={builderStyles.primary} onClick={() => { if (!preventDraftReplacement()) input.current?.click(); }}><FileUp size={16} /> 导入图表 JSON</button>
        <input id="library-file" type="file" ref={input} accept=".json,application/json" onChange={loadFile} hidden />
      </>} />
      <WorkspaceHeading title="榜单图表库">
        <p>{chartExamples.length} 种图型 · 编辑数据、导入 JSON、导出 PNG</p>
      </WorkspaceHeading>
      <div className={builderStyles.content}>
        <LogoWriteFeedback writes={logoWrites} />
        {error && <p className={builderStyles.error} id="library-import-error" role="alert">{error}</p>}
        {[...issues].map(([id, message]) => <p key={id} className={builderStyles.error} role="alert">{message}</p>)}
        {shared && work && <div className={`${builderStyles.workTools} ${styles.joined}`}>
          <label>工作库图表
            <select id="joined-chart-select" className={builderStyles.toolSelect}
              disabled={Boolean(blankDraft) || busy || !!work.dirty || editorDirty || logoWrites.pending}
              value={work.base?.version ? work.base.id : ""}
              onChange={event => {
                if (preventDraftReplacement() || !event.target.value) return;
                latestImport.current++;
                setEditor(null);
                setError("");
                window.history.replaceState(null, "", window.location.pathname + window.location.search);
                shared.refresh(event.target.value);
              }}>
              <option disabled value="">选择图表（{work.rows.length}）</option>
              {work.rows.map(row => <option key={row.id} value={row.id}>{row.title} · v{row.version} · {row.id.slice(-8)}</option>)}
            </select>
          </label>
          {joinedId && <GalleryCombinationWorks key={joinedId} library={joinedId} blocked={blocked}
            canLeave={()=>!blocked&&!newDraftActive.current&&!editingTitle.current&&!hasPendingDraft.current&&!pendingSaves().length&&!shared.blocked()&&!shared.pending().length} />}
          <details>
            <summary id="joined-protected-interval-toggle">打开受保护区间</summary>
            <label>区间作品
              <select id="joined-protected-interval-select" className={builderStyles.toolSelect}
                disabled={blocked} value={intervalChoice?.id ?? ""}
                onChange={event => {
                  const selected = work.rows.find(row => row.id === event.currentTarget.value);
                  setIntervalChoice(selected ? { id: selected.id, version: selected.version } : undefined);
                }}>
                <option value="">选择工作库作品（{work.rows.length}）</option>
                {work.rows.map(row => <option key={row.id} value={row.id}>{row.title} · v{row.version} · {row.id.slice(-8)}</option>)}
              </select>
            </label>
            <button type="button" id="joined-open-protected-interval" className={builderStyles.iconBtn} disabled={blocked || !intervalChoice}
              onKeyDown={preventRepeatedBoardAction} onClick={event => {
                if (event.detail > 1 || !intervalChoice || shared.read() !== work || preventDraftReplacement()) return;
                latestImport.current++;
                setEditor(null); setBlankDraft(undefined); setError("");
                shared.refresh(intervalChoice.id, { version: intervalChoice.version });
                setIntervalChoice(undefined);
              }}>核对并打开所选区间</button>
          </details>
          <button type="button" className={builderStyles.iconBtn} id="joined-chart-refresh" disabled={Boolean(blankDraft) || Boolean(titleEdit) || (busy && !refreshReading) || editorDirty || logoWrites.pending}
            aria-disabled={refreshReading || undefined} aria-busy={refreshReading || undefined}
            onKeyDown={event => {
              if ((event.key === "Enter" || event.key === " ") &&
                  (event.repeat || event.nativeEvent.isComposing || event.keyCode === 229 || shared.pending().length)) {
                event.preventDefault();
              }
            }}
            onClick={event => {
              const live = shared.read();
              if (newDraftActive.current || editingTitle.current || event.detail > 1 || busy || editorDirty || hasPendingDraft.current || logoWrites.pending ||
                  pendingSaves().length || live !== work || shared.pending().length) return;
              if (live.dirty && !window.confirm("重新读取将丢弃当前未保存的输入，确认继续？")) return;
              if (editingTitle.current || shared.read() !== live || shared.pending().length || pendingSaves().length) return;
              latestImport.current++;
              setEditor(null);
              setError("");
              if (live.base?.version === 0) {
                shared.reset();
                select(allBuiltInCharts[0].id);
                shared.refresh();
              } else shared.refresh(live.base?.id, live.protectedInterval ? {} : undefined);
              const [completion] = shared.pending();
              if (!completion) return;
              // Keep focus on this button only during its own read.
              const request = { owner: shared };
              setManualRefresh(request);
              const clear = () => setManualRefresh(current => current === request ? undefined : current);
              void completion.then(clear, clear);
            }}>刷新</button>
          <button type="button" className={builderStyles.iconBtn} id="joined-chart-undo" disabled={Boolean(blankDraft) || Boolean(titleEdit) || busy || !work.undo || editorDirty || work.dirty || pendingEdit}
            onClick={() => { if (newDraftActive.current || editingTitle.current) return; setEditor(null); setError(""); shared.undo(); }}>撤销上次修改</button>
          <button type="button" className={builderStyles.iconBtn} id="joined-chart-fork" disabled={Boolean(blankDraft) || Boolean(titleEdit) || protectedCard || busy || editorDirty || logoWrites.pending || canRestoreTemplate}
            onKeyDown={preventRepeatedBoardAction} onClick={event => {
              if (newDraftActive.current || editingTitle.current || event.detail > 1 || shared.read() !== work || hasPendingDraft.current || pendingSaves().length) return;
              latestImport.current++;
              setEditor(null); setError(""); shared.save(current, true);
            }}>{work.templateDraft ? "核对并重试模板新图" : retryCopy ? "核对并重试副本" : "另存为副本"}</button>
          {displacedTitle && <div role="group" aria-label="标题草稿来源已切换">
            <span>旧标题未保存，未应用到当前作品。</span>
            <button type="button" onClick={()=>{ if (editingTitle.current && displacedTitle && shared.read()===work) closeTitle(false); }}>放弃旧标题草稿</button>
          </div>}
          <span id="joined-chart-status" role="status" data-id={work.base?.id ?? work.copying?.id ?? ""} data-version={work.base?.version ?? 0} data-state={work.status} {...feedback.attributes}>
            {feedback.caption}
            {work.error ? " · " + work.error : work.status === "saved" ? (feedback.phase === "saved" ? " · v" : " · 库中 v") + work.base?.version :
              work.status === "template" && (feedback.caption ? " · " : "") + "内置模板 · 修改后自动保存为新作品"}
            {work.dirty && !busy ? work.templateDraft ? " 可下载图表 JSON，并核对后重试本次新建。" : work.copying ? " 副本尚未确认。此浏览器只保留核对记录，关闭前请下载图表 JSON。" : work.review ? " 请核对原图或下载未保存稿。" : " 此修改未确认入库，请在关闭前下载图表 JSON 或另存副本。" : ""}
          </span>
        </div>}
        <GalleryRecoveryRecords shared={shared} work={work} cards={cards}
          blocked={Boolean(blankDraft) || busy || editorDirty || logoWrites.pending}
          titleOpen={Boolean(titleEdit)} activeEditor={() => newDraftActive.current || editingTitle.current}
          pendingInput={() => hasPendingDraft.current || pendingSaves().length > 0}
          beginCopyRead={() => { latestImport.current++; setEditor(null); setError(""); }}
          closeEditor={() => setEditor(null)} setError={setError} />
        {!joined && current.source !== null && !unsaved.has(current.id) && <p id="library-custom-status" className={builderStyles.notice} role="status">
          {current.needsDownload ? "已应用，尚未下载 JSON。" : "自定义图表。"}当前标签页会保留此图，跨浏览器使用请下载 JSON。
        </p>}
        {blankDraft && <p id="library-new-draft-scope" className={builderStyles.notice} role="status" data-export-exclude="true">新图从空白开始。保存为独立作品，不会改当前图。应用前，预览、复制和导出仍是原图；原图外观已锁定。请先应用新稿，再调整新作的皮肤、样式或外框。</p>}
        {editorDirty && !blankDraft && <p id="library-pending-edit" className={builderStyles.notice} role="status">修改尚未应用。预览与下载使用已应用的图表。</p>}
        <div className={styles.dashboard}>
          <ChartLibraryNavigation cards={cards} current={current} spec={spec} joined={joined} locked={locked} selectChart={selectChart} />
          <ChartChoices.Provider value={choices}>
          <div className={styles.frameTools} data-export-exclude="true">
            {noteAxes && <ChartAnnotationPanel key={JSON.stringify([library?.identity.id,current.id,noteAxes.x.unit,noteAxes.y.unit,noteAxes.x.scale,noteAxes.y.scale,noteAxes.x.format,noteAxes.y.format])}
              axes={noteAxes} value={current.appearance.annotations} blocked={genericBlocked}
              onApply={annotations => updateAppearance({ annotations })} />}
            {labelledPoints?.length ? <PointLabelPlacementControl
              key={JSON.stringify([library?.identity.id, current.id])} points={labelledPoints}
              value={current.appearance.pointLabelOffsets} disabled={genericBlocked}
              commit={pointLabelOffsets => updateAppearance({ pointLabelOffsets })} /> : null}
            {xy && acceptsLinearXDisplay(spec) && <LinearYDisplayControl axis="x"
              key={JSON.stringify(["x", current.id, work?.base?.version, library?.identity.id, current.appearance.xDisplay, current.appearance.xTickDecimals])}
              value={current.appearance.xDisplay} tickDecimals={current.appearance.xTickDecimals} samples={xy.points.map(point => point.x)} unit={xy.x.unit ?? xy.x.label}
              disabled={genericBlocked} apply={xDisplay => updateAppearance({ xDisplay })}
              applyTickDecimals={xTickDecimals => updateAppearance({ xTickDecimals })} />}
            {xy && acceptsLinearYDisplay(spec) && <LinearYDisplayControl key={JSON.stringify([current.id, work?.base?.version, library?.identity.id, current.appearance.yDisplay, current.appearance.yTickDecimals])}
              value={current.appearance.yDisplay} tickDecimals={current.appearance.yTickDecimals} samples={xy.points.map(point => point.y)} unit={xy.y.unit ?? xy.y.label}
              disabled={genericBlocked} apply={yDisplay => updateAppearance({ yDisplay })}
              applyTickDecimals={yTickDecimals => updateAppearance({ yTickDecimals })} />}

            <FigureFrameEditor sourcePlacement watermarkPlacement legendPlacement={movableGalleryLegendKinds.has(spec.kind)} plotResize={(spec.kind === "line" || spec.kind === "step") && spec.points.length > 0} tableRows={spec.kind === "matrix" ? spec.rows.map(row => ({
                key: galleryFigureTableRowKey(row), label: row.name + " · " + row.provider,
              })) : undefined} rankMeasures={spec.kind === "matrix" ? spec.measures.map(m => ({ key: figureRankColumnKey(m), label: m.label, unit: m.unit, numeric: m.format !== "date" })) : undefined} owner={current.id} libraryId={library?.identity.id} value={frame}
              revision={work?.base?.version} disabled={genericBlocked}
              slotExportHead={!choices.mismatch && library && work?.base?.version && work.base.id === current.id ? {
                library: library.identity.id, kind: "chart", id: work.base.id, version: work.base.version,
              } : undefined} readAppliedSlotCard={() => shared?.read() === work && !choices.mismatch ? card.current : null}
              readAspectInk={() => readFigureAspectGeometry(card.current)} readAspectViewport={() => readFigureViewport(card.current)}
              renderPreview={(sheet, _paperPreview, referenceWidth, savedSlotProof, naturalPlotPreview) => {
                const appearance = { ...current.appearance, figureStyle: withFigureFrame(figureStyle, sheet) };
                const sample = chartDrawing(spec, appearance);
                return <StylePreview.Provider value={true}>
                  <ChartPaper spec={spec} drawing={sample} frame={sheet} place="sample" referenceWidth={referenceWidth} builtInId={builtInId}
                    plotResizePreview={(spec.kind === "line" || spec.kind === "step") && (sheet.ratio !== "auto" || sheet.trimExtraPaper || naturalPlotPreview)}>
                    <ChartView library={{ settings: { ...appearance, figureStyle: sample.projected }, update: () => {} }}
                      selectionVisible={false} authorProof={savedSlotProof} authoredPlotGeometry={(spec.kind === "line" || spec.kind === "step") && sheet.ratio === "auto" && !sheet.trimExtraPaper} paletteMode={paletteMode} labelPosition={sample.position}
                      dark={sample.dark} spec={spec} onWeightsChange={() => {}} onSelect={() => {}} />
                  </ChartPaper>
                </StylePreview.Provider>;
              }}
              onApply={value => {
                if (newDraftActive.current) throw new Error("新图尚未应用，原图外框未改。");
                const next = withFigureFrame(figureStyle, value);
                if (styleKey(next) === styleKey(figureStyle)) return;
                if (!shared) return updateAppearance({ figureStyle: next });
                if (shared.read() !== work || (work?.base && work.base.id !== current.id) ||
                  hasPendingDraft.current || pendingSaves().length) throw new Error("作品或待稿已变更，请核对后再应用。");
                latestImport.current++;
                if (!shared.setFigure(current, next)) throw new Error("未能应用外框，请先核对当前作品。");
              }} />
            {activePaper && cardControls}
            {builtInGuide && <small className={styles.inlineNote} data-export-exclude="true">{builtInGuide}</small>}
          </div>
          {activePaper && editing}
          {activePaper && spec.kind !== "cumulative" &&
            <div ref={setGalleryRangeControls} data-export-exclude="true" role="group"
              aria-label="图表编辑" className={styles.paperTools} inert={locked || pendingEdit} />}
          <GalleryCanvas framed={Boolean(activePaper)} library={library?.identity.id} work={current.id} savedOwner={viewOwner} ownerPending={ownerPending}>
            <ChartPaper spec={spec} drawing={drawing} frame={frame} place="gallery" cardRef={card} builtInId={builtInId}
              rangeControlHost={activePaper ? galleryRangeControls : undefined}
              locked={locked} pending={pendingEdit || Boolean(titleEdit)} origin={current.id} controls={cardControls} editing={editing} inlineTitle={inlineTitle} inlineTitleTrigger={titleTrigger}>
              <ChartView library={{ settings: { ...current.appearance, figureStyle: projected }, update: updateAppearance }}
                protectedIntervalView={Boolean(current.protectedInterval)} selectionVisible={!blankDraft && !editorOpen && !editorDirty} paletteMode={paletteMode} labelPosition={position}
                dark={dark} spec={spec} onWeightsChange={setWeights} onSelect={setSelection} onGalleryColumnActivate={canEditColumn ? startColumn : undefined} />
            </ChartPaper>
          </GalleryCanvas>
          <GalleryData spec={spec} appearance={current.appearance} choices={choices.values} />
          {spec.kind === "cumulative" && (activePaper?.trimExtraPaper || separateCumulativeTools) && <div ref={setGalleryRangeControls} data-export-exclude="true"
            role={separateCumulativeTools ? "group" : undefined} aria-label={separateCumulativeTools ? "累计图操作与明细" : undefined}
            data-cumulative-paper-tools={separateCumulativeTools ? "" : undefined}
            className={separateCumulativeTools ? styles.cumulativePaperTools : styles.tightPaperControls} inert={locked || pendingEdit} />}
          </ChartChoices.Provider>
        </div>
      </div>
      {columnEdit && <GalleryColumnEditor draft={columnEdit} error={columnError} onClose={closeColumn} onApply={keepColumn} />}
      {providerLibOpen && <ProviderLibraryModal onClose={() => setProviderLibOpen(false)} />}
    </WorkspaceMain>
  );
}
