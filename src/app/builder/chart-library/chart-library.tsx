"use client";

import { type ChangeEvent, type MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, ClipboardCopy, Download, FileUp, ImageDown, Palette, SlidersHorizontal } from "lucide-react";

import { onBoardAction, preventRepeatedBoardAction } from "../board-action";
import { saveFeedback } from "../save-feedback";
import builderStyles from "../builder.module.css";
import { LogoWriteFeedback, useProviderLogoWrites } from "../use-provider-logo-writes";
import { useCustomProviders } from "../custom-logos";
import { downloadJson } from "../download-json";
import { ProviderLibraryModal } from "../provider-library-modal";
import { WorkspaceHeader, WorkspaceMain } from "../workspace-header";
import type { ChartExample } from "./chart-examples";
import { chartExamples } from "./examples";
import { ChartVisualEditor } from "./chart-visual-editor";
import { releasePresets } from "./release-presets";
import { CorrelationView, CumulativeView } from "./sample-statistics-views";
import { BenchmarkEditionView } from "./benchmark-edition-view";
import { BaselineView, PairedView, QuarterView } from "./comparison-views";
import { PersonalityView } from "./personality-views";
import { appearanceForSpec, readChartDocument, serializeChartDocument, type ChartAppearance } from "./chart-document";
import { useChartLibrarySession, type LibraryCard } from "./chart-library-session";
import { useChartImage } from "./use-chart-image";
import { useJoinedLibrary } from "../work-session";
import { useUnsavedWarning } from "../use-unsaved-warning";
import { projectMenuLabels } from "../project-menu-labels";
import motion from "../motion.module.css";
import { chartDefinitions, chartFamilies, supportsModelSelection } from "../../../shared/charts/chart-definitions";
import type { ChartSpec } from "./chart-spec";
import { BoxView, IntervalView } from "./interval-views";
import { MetricView, type MetricAppearance } from "./metric-views";
import { ModelSelection } from "./model-selection";
import { TernaryView } from "./ternary-view";
import { XYView } from "./xy-view";
import styles from "./library.module.css";

const allBuiltInCharts: ChartExample[] = [...chartExamples, ...releasePresets];

const collections = chartFamilies.map((family) => ({
  label: family.label,
  examples: chartExamples.filter((item) => family.kinds.includes(item.spec.kind)),
}));

const releaseTopics = [
  { id: "reasoning", label: "推理与综合", ids: ["reasoning-frontier", "pass1-vs-cons", "generation-delta", "china-comparison"] },
  { id: "coding", label: "编程与 Agent", ids: ["agentic-work", "coding-agent", "coding-agent-products"] },
  { id: "multimodal", label: "多模态与创作", ids: ["multimodal-understanding", "vision-five", "creative-generation", "anime-nibbles-vs-novelai5", "lmarena-all-arenas", "lmarena-creative-elo", "lmarena-video-elo"] },
  { id: "efficiency", label: "上下文与成本", ids: ["context-retrieval", "thinking-scaling", "api-speed-cost", "inference-cloud-comparison", "aa-output-tokens-202611"] },
  { id: "access", label: "开放权重", ids: ["open-vs-proprietary", "open-value"] },
];

const releaseFamilies = [
  ...releaseTopics.map((family) => ({
    id: family.id,
    label: family.label,
    examples: releasePresets.filter((item) => family.ids.some((id) => item.id === `release-${id}`)),
  })),
  {
    id: "templates",
    label: "自定义矩阵",
    examples: releasePresets.filter((item) => item.separateDraft),
  },
];

export function ChartView({ spec, onWeightsChange, onSelect, selectionVisible, ...appearance }: MetricAppearance & { spec: ChartSpec; onWeightsChange: (weights: number[]) => void; onSelect: (indices: number[]) => void; selectionVisible: boolean }) {
  const selection = selectionVisible && supportsModelSelection(spec) && <ModelSelection spec={spec} onSelect={onSelect} />;
  if (spec.kind === "ternary") return <>{selection}<TernaryView spec={spec} /></>;
  if (spec.kind === "cumulative") return <>{selection}<CumulativeView spec={spec} /></>;
  if (spec.kind === "rank-correlation") return <>{selection}<CorrelationView spec={spec} /></>;
  if (spec.kind === "benchmark-editions") return <BenchmarkEditionView spec={spec} paletteMode={appearance.paletteMode} dark={!!appearance.dark} />;
  if (spec.kind === "quarter") return <QuarterView spec={spec} />;
  if (spec.kind === "paired") return <PairedView spec={spec} />;
  if (spec.kind === "baseline") return <BaselineView spec={spec} />;
  if (spec.kind === "heatmap" || spec.kind === "personality-tree" || spec.kind === "personality-ranking" || spec.kind === "fingerprint" || spec.kind === "trait-elo") {
    return <PersonalityView spec={spec} onWeightsChange={onWeightsChange} weightsDisabled={!selectionVisible} />;
  }
  if ("points" in spec && !spec.points.length) {
    return <p className={styles.empty}>{spec.kind === "calibration" ? "当前观测中没有达到 20 个有效回答的分箱。" : "当前观测中没有达到所设能力门槛的对象。"}</p>;
  }
  if (spec.kind === "box") return <BoxView spec={spec} />;
  if (spec.kind === "interval") return <IntervalView spec={spec} />;
  if ("points" in spec) return <XYView spec={spec} />;
  return <>{selection}<MetricView {...appearance} spec={spec} selection={spec.selection} /></>;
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
  const busy = work?.status === "saving" || work?.status === "loading";
  const customCards = [...cards.values()].filter(item => item.source !== null).sort((a, b) => a.id.localeCompare(b.id));
  const customLabels = projectMenuLabels(customCards.map(item => item.spec.title));
  const custom = current.source !== null ? current : customCards.at(-1);
  const pendingCustomCount = customCards.filter(item => item.needsDownload).length;
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const latestImport = useRef(0);
  const { card, exportSavedJson, exporting, copiedPng, savePng, handleCopyPng } = useChartImage(current, setError, library?.identity.id, shared?.read);
  const [editor, setEditor] = useState<"open" | "collapsed" | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const feedback = saveFeedback(!work || work.status === "template" ? "idle" : work.status, {
    draft: editorDirty || Boolean(work?.dirty), review: pendingEdit || Boolean(work?.review),
  });
  const hasPendingDraft = useRef(false);
  const editorToggle = useRef<HTMLButtonElement>(null);
  const editorOpen = editor === "open";
  const logoWrites = useProviderLogoWrites();
  const { pendingSaves } = logoWrites;
  const reportDraftChange = useCallback((dirty: boolean) => {
    hasPendingDraft.current = dirty;
    setEditorDirty(dirty);
  }, []);
  const preventDraftReplacement = useCallback(() => {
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
  const { theme: cardTheme, paletteMode, labelPosition } = current.appearance;
  useUnsavedWarning(editorDirty || unsaved.size > 0 || !!work?.dirty);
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
    revise({ appearance: { ...current.appearance, ...patch } });
  }

  function setSelection(selection: number[]) {
    if ("measures" in current.spec) revise({ spec: { ...current.spec, selection } });
  }

  function setWeights(weights: number[]) {
    if (current.spec.kind === "personality-ranking") revise({ spec: { ...current.spec, weights } });
  }

  function exportDocument(event: MouseEvent<HTMLButtonElement>) {
    if (event.detail > 1) return;
    const download = () => downloadJson(serializeChartDocument(current), `chart-${current.spec.kind}.json`);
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
    setError("");
  }

  function applyEditedSpec(nextSpec: ChartSpec) {
    const draft = {
      ...current, spec: nextSpec, appearance: appearanceForSpec(current.appearance, nextSpec), needsDownload: true,
      id: current.source === null ? newChartId() : current.id,
      source: current.source ?? "可视化编辑",
    };
    if (shared) {
      if (!shared.applyVisual(draft)) return;
    } else save(draft);
    reportDraftChange(false);
    latestImport.current++;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setEditor(null);
    setError("");
  }

  function collapseEditor() {
    setEditor(hasPendingDraft.current ? "collapsed" : null);
    editorToggle.current?.focus();
  }

  function cancelEdit() {
    reportDraftChange(false);
    setEditor(null);
    setError("");
    editorToggle.current?.focus();
  }

  const spec = current.spec;
  const isReleaseActive = releasePresets.some((item) => item.id === current.id);
  const activeRelease = releaseFamilies.find((family) => family.examples.some((item) => item.id === current.id));
  const activeCollection =
    current.id === custom?.id
      ? "custom"
      : isReleaseActive
        ? "release"
        : collections.findIndex((family) => family.examples.some((item) => item.spec.kind === spec.kind));
  return (
    <WorkspaceMain className={`${builderStyles.workspace} ${styles.workspace}`}>
      <WorkspaceHeader current="charts" pendingWritesAction={() => [...pendingSaves(), ...shared?.pending() ?? []]} hasUnsavedChangesAction={() => hasPendingDraft.current || unsaved.size > 0 || !!work?.dirty} actions={<>
        <button id="library-provider-lib" type="button" onClick={() => setProviderLibOpen(true)}><Palette size={15} /> 厂商库</button>
        <button id="library-png" disabled={exporting || logoWrites.pending} onClick={savePng}><Download size={16} /> {exporting ? "正在导出…" : editorDirty ? "导出已应用 PNG" : "导出 PNG"}</button>
        <button id="library-export" disabled={exporting && !!work?.base?.version && !work.dirty} onClick={exportDocument}><Download size={16} /> {editorDirty ? "下载已应用 JSON" : "下载图表 JSON"}</button>
        <button id="library-import" disabled={busy || work?.dirty} className={builderStyles.primary} onClick={() => { if (!preventDraftReplacement()) input.current?.click(); }}><FileUp size={16} /> 导入图表 JSON</button>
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
          <button type="button" id="joined-chart-refresh" disabled={busy || editorDirty || logoWrites.pending}
            onClick={() => {
              if (work.dirty && !window.confirm("重新读取将丢弃当前未保存的输入，确认继续？")) return;
              latestImport.current++;
              setEditor(null);
              setError("");
              if (work.base?.version === 0) {
                shared.reset();
                select(allBuiltInCharts[0].id);
                shared.refresh();
              } else shared.refresh(work.base?.id);
            }}>刷新</button>
          <button type="button" id="joined-chart-undo" disabled={busy || !work.undo || editorDirty || work.dirty || pendingEdit}
            onClick={() => { setEditor(null); setError(""); shared.undo(); }}>撤销上次修改</button>
          <button type="button" id="joined-chart-fork" disabled={busy || editorDirty || logoWrites.pending}
            onKeyDown={preventRepeatedBoardAction} onClick={event => {
              if (event.detail > 1 || shared.read() !== work || hasPendingDraft.current || pendingSaves().length) return;
              latestImport.current++;
              setEditor(null); setError(""); shared.save(current, true);
            }}>{retryCopy ? "核对并重试副本" : "另存为副本"}</button>
          <span id="joined-chart-status" role="status" data-id={work.base?.id ?? ""} data-version={work.base?.version ?? 0} data-state={work.status} {...feedback.attributes}>
            {feedback.caption}
            {work.error ? " · " + work.error : work.status === "saved" ? (feedback.phase === "saved" ? " · v" : " · 库中 v") + work.base?.version :
              work.status === "template" && (feedback.caption ? " · " : "") + "内置模板 · 修改后自动保存为新作品"}
            {work.dirty && !busy ? work.copying ? " 副本尚未确认。此浏览器只保留核对记录，关闭前请下载图表 JSON。" : work.review ? " 请核对原图或下载未保存稿。" : " 此修改未确认入库，请在关闭前下载图表 JSON 或另存副本。" : ""}
          </span>
        </div>}
        {work?.copies?.issue && <p role="alert" className={builderStyles.error}>{work.copies.issue}</p>}
        {shared && work?.copies?.files.map((file, index) =>
          <div className={styles.joined} key={file.operationId}>
            <span>副本待核对 · 原图 {file.source}（{file.version ? "v" + file.version : "新图"}） · 副本 {file.id}</span>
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
                if (!window.confirm(`仅放弃这条本机核对记录？\n${target}\n不会删除库中副本或当前稿。再次另存可能产生重复副本。`)) return;
                if (!stale()) shared.abandonCopy(file);
              }}>放弃本条核对记录</button>
          </div>)}
        {work?.edits?.issue && <p role="alert" className={builderStyles.error}>{work.edits.issue}</p>}
        {shared && work?.edits?.files.map((file, index) => {
          const { original, target, operation } = file.entry;
          const disabled = busy || !!work.copying || editorDirty || logoWrites.pending || (!!work.review && work.review !== file);
          const names: Record<string, string> = { aa: "AA 经典白", dark: "极客暗黑", warm: "暖纸编辑", academic: "学术极简" };
          return <div className={styles.joined} key={operation.operationId} id={`joined-chart-pending-${index}`}
            data-work-id={operation.id} data-operation-id={operation.operationId} data-version={operation.baseVersion} data-field={file.entry.field ?? "theme"}>
            <span>待核对 · v{operation.baseVersion} · {file.entry.field === "title"
              ? <>图表标题：{original} → {target}。{!file.issue && "仅此浏览器及地址暂存，核对成功或手动清除后移除。"}</>
              : <>图卡皮肤：{names[original]} → {names[target]}。</>}{file.issue}</span>
            <button type="button" id={`joined-chart-export-unsaved-${index}`} disabled={disabled} onClick={() => {
              try { downloadJson(serializeChartDocument(shared.preview(file)), file.entry.field === "title" ? "chart-title-unsaved.json" : "chart-theme-unsaved.json"); }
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
                const change = file.entry.field === "title" ? `图表标题：${JSON.stringify(target)}` : `图卡皮肤：${names[target]}`;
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
        <div className={styles.dashboard} inert={busy || !!work?.copying}>
          <nav id="chart-navigation" className={styles.navigation} aria-label="图表类型">
            <div className={styles.groupPicker} role="group" aria-label="图型分类">
              {collections.map((collection, index) => (
                <button key={collection.label} type="button" data-testid={`chart-collection-${index}`}
                  className={motion.interactivePill}
                  aria-pressed={activeCollection === index}
                  onClick={() => {
                    const first = collection.examples[0];
                    if (first && activeCollection !== index) selectChart(first);
                  }}>{collection.label}</button>
              ))}
              <button
                type="button"
                data-testid="chart-collection-release"
                className={motion.interactivePill}
                aria-pressed={activeCollection === "release"}
                onClick={() => {
                  if (activeCollection !== "release") selectChart(releasePresets[0]);
                }}
              >
                发布对比预设 <span>{releasePresets.length}</span>
              </button>
              {!joined && custom && <button type="button" data-testid="chart-collection-custom"
                className={motion.interactivePill}
                aria-pressed={activeCollection === "custom"} onClick={() => selectChart(custom)}>自定义图表
                {pendingCustomCount > 0 && ` · ${pendingCustomCount} 份未下载`}</button>}
            </div>
            {isReleaseActive && <div className={`${styles.releasePicker} ${motion.gridSwitch}`} role="group" aria-label="发布对比预设主题">
              {releaseFamilies.map((family) => (
                <button key={family.id} type="button" data-testid={`chart-release-family-${family.id}`}
                  className={motion.interactivePill}
                  aria-pressed={family.id === activeRelease?.id}
                  onClick={() => {
                    const first = family.examples[0];
                    if (first && family.id !== activeRelease?.id) selectChart(first);
                  }}>{family.label}</button>
              ))}
            </div>}
            {isReleaseActive && <div key={activeRelease?.id} className={`${styles.navGroup} ${motion.gridSwitch}`} role="group" aria-label={activeRelease?.label ?? "模型发布对比预设"}>
              {(activeRelease?.examples ?? releasePresets).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={motion.interactivePill}
                  data-testid={`library-${item.id}`}
                  aria-current={current.id === item.id ? "true" : undefined}
                  onClick={() => selectChart(item)}
                >
                  {item.shortLabel}
                </button>
              ))}
            </div>}
            {!joined && custom && activeCollection === "custom" && (
              <div className={`${styles.navGroup} ${motion.gridSwitch}`} role="group" aria-label="自定义图表">
                {customCards.map((item, index) => (
                  <button type="button" key={item.id} className={motion.interactivePill}
                    data-testid={current.id === item.id ? "library-custom" : `library-${item.id}`}
                    data-chart-id={item.id} aria-current={current.id === item.id ? "true" : undefined}
                    onClick={() => selectChart(item)} title={item.source ?? undefined}>
                    {customLabels[index]}{item.needsDownload && " · 未下载"}
                  </button>
                ))}
              </div>
            )}
            {typeof activeCollection === "number" && activeCollection >= 0 && (
              <div key={activeCollection} className={`${styles.navGroup} ${motion.gridSwitch}`} role="group" aria-label={collections[activeCollection].label}>
                {collections[activeCollection].examples.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={motion.interactivePill}
                    data-testid={`library-${item.id}`}
                    aria-current={current.id === item.id ? "true" : undefined}
                    onClick={() => selectChart(item)}
                  >
                    {chartDefinitions[item.spec.kind].label}
                  </button>
                ))}
              </div>
            )}
          </nav>
          <section ref={card} className={`${styles.card} ${builderStyles.aaCard}`} data-theme={cardTheme} aria-labelledby="library-chart-title" data-chart-kind={spec.kind}>
            <header className={styles.cardHead}>
              <div>
                <h2 id="library-chart-title"><span aria-hidden="true" />{spec.title}</h2>
                <p>{spec.description}</p>
              </div>
              <div className={styles.cardHeadTools} data-export-exclude="true">
                <select
                  id="library-theme-select" disabled={!!work?.base?.version && (editorDirty || work.review?.entry.field === "title" || (!work.review && pendingEdit))}
                  aria-label="图卡皮肤"
                  className={builderStyles.toolSelect}
                  value={cardTheme}
                  onChange={event => {
                    const theme = event.target.value as ChartAppearance["theme"];
                    if (!shared) return updateAppearance({ theme });
                    latestImport.current++;
                    shared.setTheme(current, theme);
                  }}
                >
                  <option value="aa">AA 经典白</option>
                  <option value="dark">极客暗黑</option>
                  <option value="warm">暖纸编辑</option>
                  <option value="academic">学术极简</option>
                </select>
                <select id="library-palette-select" aria-label="模型配色" className={builderStyles.toolSelect} value={paletteMode}
                  disabled={pendingEdit || !chartDefinitions[spec.kind].palette}
                  onChange={event => updateAppearance({ paletteMode: event.target.value === "distinct" ? "distinct" : "provider" })}>
                  <option value="provider">配色：按厂商色</option>
                  <option value="distinct">配色：高区分度多彩</option>
                </select>
                {(spec.kind === "column" || spec.kind === "category") && <select id="library-label-pos-select" disabled={pendingEdit} aria-label="柱值位置" className={builderStyles.toolSelect} value={labelPosition}
                  onChange={event => updateAppearance({ labelPosition: event.target.value as ChartAppearance["labelPosition"] })}>
                  <option value="auto">柱值：自动</option>
                  <option value="top">柱值：全部柱顶</option>
                  <option value="inside">柱值：全部柱内</option>
                </select>}
                <button ref={editorToggle} type="button" id="library-toggle-editor" disabled={logoWrites.pending || (pendingEdit && !editorOpen && work?.review?.entry.field !== "title")} className={`${builderStyles.iconBtn} ${motion.interactivePill}`}
                  aria-expanded={editorOpen} aria-controls={editor ? "library-visual-editor" : undefined}
                  onClick={() => {
                    if (editorOpen) collapseEditor();
                    else setEditor("open");
                  }}>
                  <SlidersHorizontal size={14} /> {editorOpen ? "收起可视化编辑" : editorDirty ? "继续编辑草稿" : "可视化编辑 / 坐标轴"}
                </button>
                <button id="library-copy-png" type="button" className={builderStyles.iconBtn} disabled={exporting || logoWrites.pending} onClick={handleCopyPng}>
                  {copiedPng ? <Check size={14} /> : <ClipboardCopy size={14} />} {copiedPng ? "已复制" : editorDirty ? "复制已应用图片" : "复制图片"}
                </button>
                <button id="library-card-png" type="button" className={builderStyles.iconBtn} disabled={exporting || logoWrites.pending} onClick={savePng}>
                  <ImageDown size={14} /> {exporting ? "导出中…" : editorDirty ? "导出已应用 PNG" : "导出 PNG"}
                </button>
              </div>
            </header>
            {editor && (
              <div id="library-visual-editor" className={motion.editorDisclosure} data-open={editorOpen} inert={!editorOpen} data-export-exclude="true">
                <ChartVisualEditor logoWrites={logoWrites} spec={spec} active={editorOpen} onApply={applyEditedSpec} onClose={cancelEdit} onDraftChange={reportDraftChange} />
              </div>
            )}
            <div className={`${styles.cardBody} ${motion.panelSwitch}`} key={current.id} id="library-chart-body" inert={pendingEdit}><ChartView library={{ settings: current.appearance, update: updateAppearance }} selectionVisible={!editorOpen && !editorDirty} paletteMode={paletteMode} labelPosition={labelPosition} dark={cardTheme === "dark"} spec={spec} onWeightsChange={setWeights} onSelect={setSelection} /></div>
            <footer className={styles.source}>
              <span>{spec.source}
                {"measures" in spec && spec.kind !== "benchmark-editions" && spec.valuesEdited &&
                  <> · <strong id="library-values-edited">数据已编辑</strong></>}
              </span>
              {spec.referenceUrl !== "#" && <a href={spec.referenceUrl} target="_blank" rel="noreferrer">参考图表 <ArrowUpRight size={12} /></a>}
            </footer>
          </section>
        </div>
      </div>
      {providerLibOpen && <ProviderLibraryModal onClose={() => setProviderLibOpen(false)} />}
    </WorkspaceMain>
  );
}
