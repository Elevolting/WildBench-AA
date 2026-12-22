"use client";

import { applyGalleryColumnMark, galleryColumnEditorKey } from "../../../shared/charts/gallery-column-presentation";
import { GalleryColumnEditor, type GalleryColumnDraft } from "./gallery-column-editor";
import { newBenchmarkEditionDraft } from "../../../shared/charts/benchmark-edition-draft";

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

import { type ChangeEvent, type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Check, ClipboardCopy, Download, FileUp, ImageDown, Palette, SlidersHorizontal } from "lucide-react";

import { onBoardAction, preventRepeatedBoardAction } from "../board-action";
import { paints, paintValue, resolveFigure, withFigureFrame } from "../../../shared/figure-style";
import { chartArtwork, chartPaintScope, chartPalette, liveSeries } from "./chart-surface";
import { presetScope } from "../figure-presets";
import { FigureFrameEditor } from "../figure-frame-editor";
import { framePaint } from "../figure-frame-render";
import { FigureStyleEditor } from "../figure-style-editor";
import { figureCardStyle, figureDark } from "../figure-paint";
import { saveFeedback } from "../save-feedback";
import builderStyles from "../builder.module.css";
import { LogoWriteFeedback, useProviderLogoWrites } from "../use-provider-logo-writes";
import { useCustomProviders } from "../custom-logos";
import { downloadJson } from "../download-json";
import { ProviderLibraryModal } from "../provider-library-modal";
import { WorkspaceHeader, WorkspaceMain } from "../workspace-header";
import type { ChartExample } from "./chart-examples";
import { chartExamples } from "./examples";
import { EditableCopyControl } from "./editable-copy-control";
import { LinkedGalleryCopyControl } from "./linked-gallery-copy-control";
import { PairedGalleryCopyControl } from "./paired-gallery-copy-control";
import { prepareGalleryPairedCopy } from "./create-paired-editable-copy";
import {PersonalityMatrixCopyControl} from "./personality-matrix-copy-control";
import {BenchmarkEditionGalleryCopyControl} from "./benchmark-edition-gallery-copy-control";
import {RawMetricMatrixCopyControl} from "./raw-metric-matrix-copy-control";
import {QuarterGalleryCopyControl} from "./quarter-gallery-copy-control";
import { CalibrationGalleryCopyControl } from "./calibration-gallery-copy-control";
import { prepareGalleryLinkedCopy } from "./create-linked-editable-copy";
import type { Item } from "../../../shared/work-items";
import { ChartVisualEditor } from "./chart-visual-editor";
import { ProtectedBoxEditor } from "./protected-box-editor";
import { ProtectedIntervalEditor } from "./protected-interval-editor";
import { releasePresets } from "./release-presets";
import { appearanceForSpec, supportsVisibleRegisteredUnits, defaultChartAppearance, readChartDocument, serializeChartDocument, type ChartAppearance } from "./chart-document";
import { useChartLibrarySession, type LibraryCard } from "./chart-library-session";
import { ChartLibraryNavigation } from "./chart-library-navigation";
import { styleKey, styleValue } from "./figure-field";
import { useChartImage } from "./use-chart-image";
import { useJoinedLibrary } from "../work-session";
import { useUnsavedWarning } from "../use-unsaved-warning";
import motion from "../motion.module.css";
import { chartDefinitions } from "../../../shared/charts/chart-definitions";
import type { ChartSpec } from "./chart-spec";
import { ChartChoiceNotice, ChartChoices, FrameLegend, StylePreview, useChartChoices } from "./chart-preview";
import { metricKey, metricLabel, metricSlots, nominalSlots } from "./metric-paint";
import { MetricView } from "./metric-views";
import { XYView } from "./xy-view";
import { resolveModelColorList } from "../color-palette";
import styles from "./library.module.css";
import { chartCaption, changesLine, chartDrawing, ChartPaper, ChartView } from "./chart-library-artwork";
export { chartDrawing, ChartPaper, ChartSourceNote, ChartView } from "./chart-library-artwork";

const allBuiltInCharts: ChartExample[] = [...chartExamples, ...releasePresets];

function blankChartFrom(shape: ChartSpec): ChartSpec | undefined {
  if (shape.kind === "benchmark-editions") return newBenchmarkEditionDraft();
  const about={title:"未命名图表",description:"作者新建图表",source:"作者提供（待补来源）",referenceUrl:"#"};
  if ("points" in shape){
    const {thresholdHistory,calibrationObservations,...rest}=shape;
    return {...rest,...about,points:[],
      ...(thresholdHistory ? {thresholdHistory:{thresholds:[1],observations:[],indexName:"自定义门槛"}} : {}),
      ...(calibrationObservations ? {calibrationObservations:[]} : {}),
    };
  }
  if ("measures" in shape) return {...shape,...about,rows:[],selection:undefined,
    ...(shape.kind==="baseline"?{reference:{label:"作者参考值",value:0}}:{}),
    ...("valuesEdited" in shape?{valuesEdited:undefined}:{})};
  return {...shape,...about,rows:[]};
}

function chartMeasurementUnits(spec: ChartSpec): (string | undefined)[] {
  return "points" in spec ? [spec.x.unit, spec.y.unit] :
    "measures" in spec ? spec.measures.map(axis=>axis.unit) : [spec.measure.unit];
}

// A matching data-frame-role by itself does not make a legend movable.
// These views actually consume FrameLegend and render distinct top/bottom slots.
const movableGalleryLegendKinds = new Set<ChartSpec["kind"]>([
  "category", "group", "stack", "share", "radar", "paired", "quarter", "heatmap",
  "scatter", "frontier", "linked", "line", "step", "calibration",
]);

function GalleryCanvas({ framed, library, work, children }: {
  framed: boolean; library?: string; work: string; children: ReactNode;
}) {
  if (!framed) return <div>{children}</div>;
  const remember = canvasRememberKey("gallery-chart", library, work);
  return <FigureCanvasViewport key={remember} rememberKey={remember} label="图表画布">{children}</FigureCanvasViewport>;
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
  const { card, styleDraft, allowExportActivation, exportSavedJson, exporting, pendingAction, cardImageError, copiedPng, savePng, saveCardPng, handleCopyPng } = useChartImage(current, setError, choices.values, library?.identity.id, shared?.read);
  const [editor, setEditor] = useState<"open" | "collapsed" | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [blankDraft, setBlankDraft] = useState<ChartSpec>();
  const [intervalChoice, setIntervalChoice] = useState<{ id: string; version: number }>();
  const [titleEdit, setTitleEdit] = useState<{ id: string; version: number; library: string; value: string }>();
  const editingTitle = useRef(false);
  const titleTrigger = useRef<HTMLButtonElement>(null);
  const imageWait = busy ? (work?.status === "saving" ? "保存中…" : "读取中…") : undefined;
  const pngLabel = imageWait ?? (choices.mismatch ? "请先核对视图" : styleDraft ? "导出待核稿 PNG" : editorDirty ? "导出已应用 PNG" : "导出 PNG");
  const jsonLabel = styleDraft ? "下载待核稿 JSON" : editorDirty ? "下载已应用 JSON" : "下载图表 JSON";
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
    openLinkedChart();
    window.addEventListener("hashchange", openLinkedChart);
    return () => {
      window.removeEventListener("hashchange", openLinkedChart);
      latestImport.current++;
    };
  }, [preventDraftReplacement, select]);

  function revise(patch: Partial<Pick<LibraryCard, "appearance" | "spec">>) {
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
    if (!file || preventDraftReplacement()) return;
    const revision = ++latestImport.current;
    try {
      if (file.size > 2 * 1024 * 1024) throw new RangeError("文件须小于或等于 2 MB。");
      const next = readChartDocument(await file.text());
      if (revision !== latestImport.current || preventDraftReplacement()) return;
      save({ ...next, id: newChartId(), source: file.name, needsDownload: false });
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setEditor(null);
      setError("");
    } catch (issue) {
      if (revision !== latestImport.current) return;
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

  function applyEditedSpec(nextSpec: ChartSpec) {
    const beforeUnits=chartMeasurementUnits(current.spec), nextUnits=chartMeasurementUnits(nextSpec);
    const unitChanged=beforeUnits.length===nextUnits.length && beforeUnits.some((unit,index)=>unit!==nextUnits[index]);
    const appearance = blankDraft ? defaultChartAppearance : appearanceForSpec(current.appearance, nextSpec, current.spec);
    const resetX = (current.appearance.xDisplay && !appearance.xDisplay) ||
      (current.appearance.xTickDecimals !== undefined && appearance.xTickDecimals === undefined);
    const resetY = (current.appearance.yDisplay && !appearance.yDisplay) ||
      (current.appearance.yTickDecimals !== undefined && appearance.yTickDecimals === undefined);
    const resetAnnotations = current.appearance.annotations?.length && !appearance.annotations?.length;
    if (!blankDraft) {
      const changes = [
        unitChanged && "正在更改登记单位。此操作不会自动换算数值；请核对表中的原值是否已对应新单位。",
        (resetX || resetY) && `会恢复自动${resetX && resetY ? "横纵轴" : resetX ? "横轴" : "纵轴"}显示。`,
        resetAnnotations && "会移除与旧坐标绑定的标注。",
      ].filter(Boolean);
      if (changes.length && !window.confirm(changes.join("\n\n")+"\n\n应用本次修改？")) return;
    }
    const previous = current.spec;
    const previousComponents = "measures" in previous ? previous.measures.map(m=>m.componentOf) : [];
    const compositionChanged = (nextSpec.kind==="stack" || nextSpec.kind==="share") &&
      nextSpec.measures.some((m,i)=>m.componentOf!==previousComponents[i]);
    const displayUnits = supportsVisibleRegisteredUnits(nextSpec) && (blankDraft || unitChanged || compositionChanged);
    const draft = {
      ...current, spec: nextSpec, appearance: displayUnits ? { ...appearance, showRegisteredAxisUnits: true as const } : appearance, needsDownload: true,
      id: blankDraft || current.source === null ? newChartId() : current.id,
      source: blankDraft ? "空白新建" : current.source ?? "可视化编辑",
    };
    if (shared) {
      if (!shared.applyVisual(draft)) return;
    } else save(draft);
    reportDraftChange(false);
    setBlankDraft(undefined);
    latestImport.current++;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setEditor(null);
    setError("");
  }

  function collapseEditor() {
    setEditor(hasPendingDraft.current ? "collapsed" : null);
    if (!hasPendingDraft.current) setBlankDraft(undefined);
    editorToggle.current?.focus();
  }

  function cancelEdit() {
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
  const entries = groups ? groups.map(({ label, originalColor }) => ({ id: label, label, originalColor })) :
    radar?.rows.map((row, i) => ({ id: metricKey(row), originalColor: colors?.[i],
      label: metricLabel(row) }));
  const slots = "measures" in spec && spec.kind !== "radar" && chartDefinitions[spec.kind].palette
    ? metricSlots(spec, byMeasure) : nominalSlots(spec, choices.values);
  const series = !entries ? slots : [...new Map(entries.map(item => [item.id, item])).values()].map(item => ({
    ...item, paletteOnly: !item.id || item.id.trim() !== item.id || item.id.length > 240 || Array.from(item.id).some(c => c.charCodeAt(0) < 32),
  }));
  const paletteAvailable = chartDefinitions[spec.kind].palette && !(figureStyle && byMeasure);
  const frame = figureStyle?.frame;
  const [columnEdit, setColumnEdit] = useState<GalleryColumnDraft>();
  const [columnError, setColumnError] = useState("");
  const columnTrigger = useRef<Element | null>(null);
  const activePaper = activeFigurePaper(frame);
  const customThemeHint = frame && frame.background !== "auto" ? "已指定画布底色，恢复自动底色后可修改图卡皮肤。" : customMarks || customSkin ? "已使用自定样式，可在图表样式中恢复默认。" : undefined;
  const blocked = locked || pendingEdit || !!work?.dirty || editorDirty || Boolean(titleEdit) || exporting || logoWrites.pending || (!work?.base && !!retryCopy);
  const canEditColumn = Boolean(shared && spec.kind === "column" && work?.base?.version && work.base.id === current.id && library && !blocked && !editor);
  const protectedCard = Boolean(current.protectedBox || current.protectedInterval);
  const genericBlocked = blocked || protectedCard;
  const copyLibrary=library?.identity.id;
  const copyBase=work?.base?.id===current.id?work.base:undefined;
  const copyMatches=(base:Item)=>{
      const actual=shared?.read();
      return Boolean(actual?.base===base&&actual.status==="saved"&&!actual.dirty&&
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
    if (returnFocus) requestAnimationFrame(()=>titleTrigger.current?.focus({preventScroll:true}));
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
  const inlineTitle = work?.base?.id===current.id && library ? {
    available: canEditTitle, value:titleEdit?.value,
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
      <div id="library-visual-editor" className={motion.editorDisclosure} data-open={editorOpen} inert={locked || !editorOpen} data-export-exclude="true">
        {blankDraft && <p role="status">新图从空白开始。保存为独立作品，不会改当前图。</p>}
        {current.protectedInterval && !blankDraft
          ? <ProtectedIntervalEditor key={current.id + ":" + (work?.base?.version ?? 0)}
              initial={current.protectedInterval} onApply={next => shared?.saveProtectedInterval(current, work?.base, next) ?? Promise.resolve(false)}
              onClose={cancelEdit} onDraftChange={reportDraftChange} />
          : current.protectedBox && !blankDraft
          ? <ProtectedBoxEditor key={current.id + ":" + (work?.base?.version ?? 0)}
              initial={current.protectedBox} onApply={next => shared?.saveProtected(current, next) ?? Promise.resolve(false)}
              onClose={cancelEdit} onDraftChange={reportDraftChange} />
          : <ChartVisualEditor key={blankDraft?"blank":"existing"} logoWrites={logoWrites} spec={blankDraft??spec} active={editorOpen} onApply={applyEditedSpec} onClose={cancelEdit} onDraftChange={reportDraftChange} />}
      </div>
    )}
    {(xy || ["trait-elo", "fingerprint", "matrix"].includes(spec.kind) || choices.mismatch ||
      !!(choices.values.measureHighlight || choices.values.modelHighlight || choices.values.categoryHighlight)) &&
      <ChartChoiceNotice className={styles.inlineNote} disabled={locked || pendingEdit} />}
  </>;
  const cardControls = <>
    <div className={styles.cardHeadTools} data-export-exclude="true">
      <button type="button" id="library-new-blank-chart" ref={blankTrigger} className={builderStyles.iconBtn}
        disabled={genericBlocked || Boolean(editor)} onClick={() => {
          if (preventDraftReplacement()) return;
          const seed = blankChartFrom(spec);
          if (seed) { setBlankDraft(seed); setEditor("open"); }
        }}>用此图型新建空白图</button>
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
          if (!shared) return updateAppearance({ figureStyle: next });
          if (shared.read() !== work || hasPendingDraft.current || pendingSaves().length) return false;
          latestImport.current++;
          return shared.setFigure(current, next, intent);
        }} />
      <select inert={locked}
        id="library-theme-select" title={customThemeHint} disabled={protectedCard || customSkin || !!work?.base?.version && (editorDirty || !!work.review?.entry.field || (!work.review && pendingEdit))}
        aria-label="图卡皮肤"
        className={builderStyles.toolSelect}
        value={customSkin ? "custom" : cardTheme}
        onChange={event => {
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
        title={customThemeHint} disabled={protectedCard || customMarks || pendingEdit || !paletteAvailable}
        onChange={event => updateAppearance({ paletteMode: event.target.value === "distinct" ? "distinct" : "provider" })}>
        {customMarks && <option value="custom">配色：{customPalette}</option>}
        <option value="provider">{paletteAvailable ? "配色：按厂商色" : byMeasure ? "配色：按基准" : "配色：图型默认"}</option>
        <option value="distinct">配色：高区分度多彩</option>
      </select>
      {(spec.kind === "column" || spec.kind === "category") && <select inert={locked} id="library-label-pos-select" title={customThemeHint} disabled={paints(whole, "labelPosition") || pendingEdit} aria-label="柱值位置" className={builderStyles.toolSelect} value={position}
        onChange={event => updateAppearance({ labelPosition: event.target.value as ChartAppearance["labelPosition"] })}>
        <option value="auto">柱值：自动</option>
        <option value="top">柱值：全部柱顶</option>
        <option value="inside">柱值：全部柱内</option>
      </select>}
      <button inert={locked} ref={editorToggle} type="button" id="library-toggle-editor" disabled={Boolean(titleEdit) || logoWrites.pending || (pendingEdit && !editorOpen && work?.review?.entry.field !== "title")} className={`${builderStyles.iconBtn} ${motion.interactivePill}`}
        aria-expanded={editorOpen} aria-controls={editor ? "library-visual-editor" : undefined}
        onClick={() => {
          if (editorOpen) collapseEditor();
          else { if (!editor) setBlankDraft(undefined); setEditor("open"); }
        }}>
        <SlidersHorizontal size={14} /> {editorOpen ? "收起可视化编辑" : editorDirty ? "继续编辑草稿" : current.protectedInterval ? "编辑受保护区间" : current.protectedBox ? "编辑受保护箱线" : "可视化编辑 / 坐标轴"}
      </button>
      {spec.kind==="calibration" ? <CalibrationGalleryCopyControl {...copyControlProps}/> :
        spec.kind==="quarter" ? <QuarterGalleryCopyControl {...copyControlProps}/> :
        spec.kind==="benchmark-editions"&&copyLibrary&&copyBase ? <BenchmarkEditionGalleryCopyControl {...copyControlProps}/> :
        (spec.kind==="personality-tree"||spec.kind==="personality-ranking"||spec.kind==="fingerprint"||spec.kind==="trait-elo")&&copyLibrary&&copyBase ? <PersonalityMatrixCopyControl library={copyLibrary} item={copyBase} disabled={genericBlocked} matches={copyMatches}/> :
        (spec.kind==="rank-correlation"||spec.kind==="ternary")&&copyLibrary&&copyBase ? <RawMetricMatrixCopyControl library={copyLibrary} item={copyBase} disabled={genericBlocked} matches={copyMatches}/> :
        spec.kind==="linked" ? <LinkedGalleryCopyControl {...copyControlProps} prepare={prepareGalleryLinkedCopy}/> :
        spec.kind==="paired"&&copyLibrary&&copyBase ? <PairedGalleryCopyControl {...copyControlProps} prepare={prepareGalleryPairedCopy}/>
        : <EditableCopyControl {...copyControlProps}/>}
      <button inert={locked} id="library-copy-png" type="button" className={builderStyles.iconBtn} {...imageExportState} aria-busy={copyingPng || undefined} onClick={handleCopyPng}>
        {copiedPng ? <Check size={14} /> : <ClipboardCopy size={14} />} {copyingPng ? "复制中…" : imageWait ?? (copiedPng ? "已复制" : styleDraft ? "复制待核稿图片" : editorDirty ? "复制已应用图片" : "复制图片")}
      </button>
      <button inert={locked} id="library-card-png" type="button" className={builderStyles.iconBtn} {...imageExportState} aria-busy={downloadingPng || undefined} onClick={saveCardPng}>
        <ImageDown size={14} /> {downloadingPng ? "导出中…" : pngLabel}
      </button>
    </div>
    {protectedCard && <small className={styles.inlineNote} data-export-exclude="true">普通 JSON 仅含图表数据；保留来源关联请使用整库备份。</small>}
    {cardImageError && <div id="library-card-image-error" className={styles.cardImageError}
      data-export-exclude="true" role="alert">{cardImageError}</div>}
  </>;
  return (
    <WorkspaceMain className={`${builderStyles.workspace} ${styles.workspace}`}>
      <WorkspaceHeader current="charts" pendingWritesAction={() => [...pendingSaves(), ...shared?.pending() ?? []]} hasUnsavedChangesAction={() => editingTitle.current || hasPendingDraft.current || unsaved.size > 0 || !!work?.dirty} actions={<>
        <button id="library-provider-lib" type="button" onClick={() => setProviderLibOpen(true)}><Palette size={15} /> 厂商库</button>
        <button id="library-png" {...imageExportState} aria-busy={downloadingPng || undefined} onClick={savePng}><Download size={16} /> {downloadingPng ? "正在导出…" : pngLabel}</button>
        <button id="library-export" disabled={Boolean(titleEdit) || exporting && !!work?.base?.version && !work.dirty} onClick={exportDocument}><Download size={16} /> {jsonLabel}</button>
        <button id="library-import" disabled={busy || work?.dirty || Boolean(current.protectedInterval)} className={builderStyles.primary} onClick={() => { if (!preventDraftReplacement()) input.current?.click(); }}><FileUp size={16} /> 导入图表 JSON</button>
        <input id="library-file" type="file" ref={input} accept=".json,application/json" onChange={loadFile} hidden />
      </>} />
      <div className={builderStyles.headingBand}>
        <div className={builderStyles.heading}>
          <div>
            <div className={builderStyles.sectionTitleRow}>
              <span className={builderStyles.sectionSquare} aria-hidden="true" />
              <h1>榜单图表库</h1>
            </div>
            <p>{chartExamples.length} 种 AA 风格图型 · 支持在线直接编辑数据、导入 JSON 与高分辨率 PNG 导出</p>
          </div>
        </div>
      </div>
      <div className={styles.content}>
        <LogoWriteFeedback writes={logoWrites} />
        {error && <p className={builderStyles.error} id="library-import-error" role="alert">{error}</p>}
        {[...issues].map(([id, message]) => <p key={id} className={builderStyles.error} role="alert">{message}</p>)}
        {shared && work && <div className={styles.joined}>
          <label>工作库图表
            <select id="joined-chart-select" className={builderStyles.toolSelect}
              disabled={busy || !!work.dirty || editorDirty || logoWrites.pending}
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
          <details style={{ minWidth: 0, maxWidth: "100%" }}>
            <summary>打开受保护区间</summary>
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
            <button type="button" id="joined-open-protected-interval" disabled={blocked || !intervalChoice}
              onKeyDown={preventRepeatedBoardAction} onClick={event => {
                if (event.detail > 1 || !intervalChoice || shared.read() !== work || preventDraftReplacement()) return;
                latestImport.current++;
                setEditor(null); setBlankDraft(undefined); setError("");
                shared.refresh(intervalChoice.id, { version: intervalChoice.version });
                setIntervalChoice(undefined);
              }}>核对并打开所选区间</button>
          </details>
          <button type="button" id="joined-chart-refresh" disabled={(busy && !refreshReading) || editorDirty || logoWrites.pending}
            aria-disabled={refreshReading || undefined} aria-busy={refreshReading || undefined}
            onKeyDown={event => {
              if ((event.key === "Enter" || event.key === " ") &&
                  (event.repeat || event.nativeEvent.isComposing || event.keyCode === 229 || shared.pending().length)) {
                event.preventDefault();
              }
            }}
            onClick={event => {
              const live = shared.read();
              if (event.detail > 1 || busy || editorDirty || hasPendingDraft.current || logoWrites.pending ||
                  pendingSaves().length || live !== work || shared.pending().length) return;
              if (live.dirty && !window.confirm("重新读取将丢弃当前未保存的输入，确认继续？")) return;
              if (shared.read() !== live || shared.pending().length || pendingSaves().length) return;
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
          <button type="button" id="joined-chart-undo" disabled={busy || !work.undo || editorDirty || work.dirty || pendingEdit}
            onClick={() => { setEditor(null); setError(""); shared.undo(); }}>撤销上次修改</button>
          <button type="button" id="joined-chart-fork" disabled={protectedCard || busy || editorDirty || logoWrites.pending || canRestoreTemplate}
            onKeyDown={preventRepeatedBoardAction} onClick={event => {
              if (event.detail > 1 || shared.read() !== work || hasPendingDraft.current || pendingSaves().length) return;
              latestImport.current++;
              setEditor(null); setError(""); shared.save(current, true);
            }}>{work.templateDraft ? "核对并重试模板新图" : retryCopy ? "核对并重试副本" : "另存为副本"}</button>
          <span id="joined-chart-status" role="status" data-id={work.base?.id ?? work.copying?.id ?? ""} data-version={work.base?.version ?? 0} data-state={work.status} {...feedback.attributes}>
            {feedback.caption}
            {work.error ? " · " + work.error : work.status === "saved" ? (feedback.phase === "saved" ? " · v" : " · 库中 v") + work.base?.version :
              work.status === "template" && (feedback.caption ? " · " : "") + "内置模板 · 修改后自动保存为新作品"}
            {work.dirty && !busy ? work.templateDraft ? " 可下载图表 JSON，并核对后重试本次新建。" : work.copying ? " 副本尚未确认。此浏览器只保留核对记录，关闭前请下载图表 JSON。" : work.review ? " 请核对原图或下载未保存稿。" : " 此修改未确认入库，请在关闭前下载图表 JSON 或另存副本。" : ""}
          </span>
        </div>}
        {work?.copies?.issue && <p role="alert" className={builderStyles.error}>{work.copies.issue}</p>}
        {shared && work?.copies?.files.map((file, index) =>
          <div className={styles.joined} key={file.operationId}>
            <span>{file.templateStyle ? "模板样式待核对" : "副本待核对"} · 原图 {file.source}（{file.version ? "v" + file.version : "新图"}） · 副本 {file.id}</span>
            {file.templateStyle && !work.templateDraft && <button type="button" id={`joined-chart-template-preview-${index}`}
              disabled={busy || editorDirty || work.dirty || logoWrites.pending || !cards.has(file.source)}
              onKeyDown={preventRepeatedBoardAction} onClick={event => {
                if (event.detail > 1 || shared.read() !== work || hasPendingDraft.current || pendingSaves().length) return;
                latestImport.current++;
                setEditor(null); setError(""); shared.reviewTemplate(file, cards.get(file.source));
              }}>恢复模板样式到预览</button>}
            <button type="button" id={`joined-chart-copy-check-${index}`} data-copy-id={file.id} data-source-id={file.source}
              disabled={busy || editorDirty || logoWrites.pending || (work.dirty && work.copying?.operationId !== file.operationId)}
              onKeyDown={preventRepeatedBoardAction} onClick={event => {
                if (event.detail > 1 || shared.read() !== work || hasPendingDraft.current || pendingSaves().length) return;
                latestImport.current++;
                setEditor(null); setError(""); shared.checkCopy(file);
              }}>只核对并打开副本</button>
            <button type="button" id={`joined-chart-copy-dismiss-${index}`} data-copy-id={file.id}
              disabled={busy || editorDirty || logoWrites.pending || (!!work.copying && work.copying.operationId !== file.operationId)}
              onKeyDown={preventRepeatedBoardAction} onClick={event => {
                const button = event.currentTarget;
                const stale = () => !button.isConnected || button.disabled || shared.read() !== work ||
                  hasPendingDraft.current || pendingSaves().length > 0;
                if (event.detail > 1 || stale()) return;
                const target = `原图 ${file.source} · v${file.version}\n副本 ${file.id}\n操作 ${file.operationId}`;
                const warning = file.templateStyle ? "将放弃这份模板样式待稿，不会删除已保存的图表。"
                  : "不会删除库中副本或当前稿。再次另存可能产生重复副本。";
                if (!window.confirm(`仅放弃这条本机核对记录？\n${target}\n${warning}`)) return;
                if (!stale()) shared.abandonCopy(file);
              }}>放弃本条核对记录</button>
          </div>)}
        {work?.edits?.issue && <p role="alert" className={builderStyles.error}>{work.edits.issue}</p>}
        {shared && work?.edits?.files.map((file, index) => {
          const { original, target, operation } = file.entry;
          const disabled = busy || !!work.copying || editorDirty || logoWrites.pending || (!!work.review && work.review !== file);
          const names: Record<string, string> = { aa: "AA 经典白", dark: "极客暗黑", warm: "暖纸编辑", academic: "学术极简" };
          const field = file.entry.field;
          const appearance = field === "figure" ? styleValue(target) : undefined;
          const detail = field === "title" ? `图表标题：${original} → ${target}`
            : field === "figure" ? "图表样式：" + (!appearance ? "恢复默认"
              : appearance.localOnly ? `仅覆盖 ${appearance.series?.length ?? 0} 个系列，保留原图皮肤`
              : appearance.frame && appearance.applied?.length === 0 && !appearance.series?.length && !appearance.rowColors?.length ? "画布外框 · " + appearance.frame.ratio
              : appearance.applied ? presetScope(appearance) + (appearance.series?.length ? ` · 另有 ${appearance.series.length} 个系列覆盖` : "")
              : `背景 ${appearance.background} · ${appearance.fontSize}px · ${appearance.palette.length} 色`)
            : `图卡皮肤：${names[original]} → ${names[target]}`;
          const filename = "chart-" + (field ?? "theme") + "-unsaved.json";
          return <div className={styles.joined} key={operation.operationId} id={`joined-chart-pending-${index}`}
            data-work-id={operation.id} data-operation-id={operation.operationId} data-version={operation.baseVersion} data-field={file.entry.field ?? "theme"}>
            <span>待核对 · v{operation.baseVersion} · {detail}。{!file.issue && field &&
              "仅此浏览器及地址暂存，核对成功或手动清除后移除。"}{file.issue}</span>
            <button type="button" id={`joined-chart-export-unsaved-${index}`} disabled={disabled} onClick={() => {
              try { downloadJson(serializeChartDocument(shared.preview(file)), filename); }
              catch (issue) { setError(issue instanceof Error ? issue.message : String(issue)); }
            }}>下载未保存稿</button>
            {work.review === file ?
              <button type="button" id={`joined-chart-retry-unsaved-${index}`} disabled={disabled}
                onClick={onBoardAction(() => { setEditor(null); shared.retryEdit(file); })}>核对并重试原图</button> :
              <button type="button" id={`joined-chart-open-unsaved-${index}`} disabled={disabled}
                onClick={onBoardAction(() => { setEditor(null); setError(""); shared.reviewEdit(file); })}>恢复到预览</button>}
            <button type="button" id={`joined-chart-discard-unsaved-${index}`} disabled={disabled}
              onKeyDown={event => {
                if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
              }}
              onClick={event => {
                // The next row can move under the pointer before the second click.
                const button = event.currentTarget;
                const stale = () => !button.isConnected || button.disabled || shared.read() !== work ||
                  hasPendingDraft.current || pendingSaves().length > 0;
                if (event.detail > 1 || disabled || stale()) return;
                const action = file.raw ? "清除本条本机暂存" : "放弃本条未能暂存的页面修改";
                const change = field === "title" ? `图表标题：${JSON.stringify(target)}` : detail;
                const label = `图表 ${operation.id} · 基准 v${operation.baseVersion} · 操作 ${operation.operationId.slice(0, 8)}`;
                if (!window.confirm(`${action}？\n${label}\n${change}\n清除后无法恢复，不影响工作库和其他暂存。建议先下载未保存稿。`)) return;
                if (!stale() && shared.discardEdit(file)) setEditor(null);
              }}>{file.raw ? "清除本条暂存" : "放弃本条未暂存修改"}</button>
          </div>;
        })}
        {!joined && current.source !== null && !unsaved.has(current.id) && <p id="library-custom-status" className={builderStyles.notice} role="status">
          {current.needsDownload ? "已应用，尚未下载 JSON。" : "自定义图表。"}当前标签页会保留此图，跨浏览器使用请下载 JSON。
        </p>}
        {editorDirty && <p id="library-pending-edit" className={builderStyles.notice} role="status">修改尚未应用。预览与下载使用已应用的图表。</p>}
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
          <GalleryCanvas framed={Boolean(activePaper)} library={library?.identity.id} work={current.id}>
            <ChartPaper spec={spec} drawing={drawing} frame={frame} place="gallery" cardRef={card} builtInId={builtInId}
              rangeControlHost={activePaper ? galleryRangeControls : undefined}
              locked={locked} pending={pendingEdit || Boolean(titleEdit)} origin={current.id} controls={cardControls} editing={editing} inlineTitle={inlineTitle} inlineTitleTrigger={titleTrigger}>
              <ChartView library={{ settings: { ...current.appearance, figureStyle: projected }, update: updateAppearance }}
                protectedIntervalView={Boolean(current.protectedInterval)} selectionVisible={!editorOpen && !editorDirty} paletteMode={paletteMode} labelPosition={position}
                dark={dark} spec={spec} onWeightsChange={setWeights} onSelect={setSelection} onGalleryColumnActivate={canEditColumn ? startColumn : undefined} />
            </ChartPaper>
          </GalleryCanvas>
          {activePaper?.trimExtraPaper && <div ref={setGalleryRangeControls} data-export-exclude="true"
            className={styles.tightPaperControls} inert={locked || pendingEdit} />}
          </ChartChoices.Provider>
        </div>
      </div>
      {columnEdit && <GalleryColumnEditor draft={columnEdit} error={columnError} onClose={closeColumn} onApply={keepColumn} />}
      {providerLibOpen && <ProviderLibraryModal onClose={() => setProviderLibOpen(false)} />}
    </WorkspaceMain>
  );
}
