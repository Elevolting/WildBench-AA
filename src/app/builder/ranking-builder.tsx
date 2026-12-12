"use client";

import { type ChangeEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpRight, ChevronDown, SlidersHorizontal, Copy, Download, FileUp, ImageDown, LayoutGrid, Palette, Pencil, RotateCcw, Trash2 } from "lucide-react";

import { AaTaskSuiteCard } from "./aa-task-suite-card";
import { onBoardAction } from "./board-action";
import { OpenRouterShareCard } from "./openrouter-share-card";
import { exportChartPng } from "./chart-library/export-chart-png";
import { navigateChartTabs } from "./chart-tab-navigation";
import { ModelAttributionMark } from "./model-attribution-mark";
import { resolveModelColor } from "./color-palette";
import { CompareView } from "./compare-view";
import { CostChart, type ScatterLabelMode } from "./cost-chart";
import { useCustomProviders } from "./custom-logos";
import { downloadJson } from "./download-json";
import { LeaderboardEditor } from "./leaderboard-editor";
import type { LeaderboardPreset } from "./leaderboard-presets";
import { modelColorOverride, useModelColors } from "./model-colors";
import {
  createBlankDataset,
  createBoard,
  deleteBoard,
  duplicateBoard,
  updateBoardCustomColors,
  type LeaderboardStoreState,
  type StoredLeaderboard,
} from "./leaderboard-store";
import { loadLeaderboardStore, subscribeLeaderboardStore, updateLeaderboardStore } from "./leaderboard-storage";
import { applyRankingEdit } from "./ranking-edit";
import {
  type RankingDataset,
  compareMetric,
  competitionRanks,
  formatSecondaryValue,
  formatScore,
  knownCostModels,
  providerBrand,
  readLeaderboardBackup,
  serializeLeaderboardBackup,
  scoreScale,
} from "./model-ranking";
import { PresetGallery } from "./preset-gallery";
import { PublishedRankingTable, type ComparisonSide, type RankingSort } from "./published-ranking-table";
import panel from "./ranking-overview.module.css";
import { RankingFilters } from "./ranking-filters";
import { builtinSnapshot, changeRankingQuery, currentTab, matchesRankingQuery, snapshotId, taskMeasures, useRankingQuery, type BrowserTab } from "./ranking-browser-state";
import { metricDirectionCaption, publicationOrderLabel, publicationRows, publicationSource } from "./ranking-publication";
import { ProviderLibraryModal } from "./provider-library-modal";
import { ScoreChart } from "./score-chart";
import { WorkspaceHeader } from "./workspace-header";
import styles from "./builder.module.css";
import motion from "./motion.module.css";

export function RankingBuilder({ example }: { example: RankingDataset }) {
  const serverSnapshot = useMemo<LeaderboardStoreState>(
    () => ({
      activeId: "default-example",
      boards: [{ id: "default-example", updatedAt: "", dataset: example, customColors: {} }],
    }),
    [example],
  );
  const store = useSyncExternalStore(
    subscribeLeaderboardStore,
    () => loadLeaderboardStore(example, ""),
    () => serverSnapshot,
  );
  const query = useRankingQuery();
  const activeTab = currentTab(query);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const setActiveTab = (tab: BrowserTab) => changeRankingQuery({ tab: tab === "index" ? "" : tab });
  const chartSelection = query.get("top") ?? "all";
  const setChartSelection = (top: string) => changeRankingQuery({ top: top === "all" ? "" : top });
  const scope = query.get("scope") === "all" ? "all" : "visible";
  const showSource = query.get("source") !== "hide";
  const [shareStatus, setShareStatus] = useState("");
  const [provider, setProvider] = useState<string | null>(null);
  const [labelPreference, setLabelMode] = useState<ScatterLabelMode | null>(null);
  const [xScaleMode, setXScaleMode] = useState<"log" | "linear">("log");
  const [yBaselineMode, setYBaselineMode] = useState<"auto" | "zero">("auto");
  const [editorBoard, setEditorBoard] = useState<StoredLeaderboard | null>(null);
  const [presetOpen, setPresetOpen] = useState(false);
  const [providerLibOpen, setProviderLibOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  // Subscribe so custom provider colors/logos re-render all charts live.
  useCustomProviders();

  const input = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const importSequence = useRef(0);

  async function updateStore(updater: (previous: LeaderboardStoreState) => LeaderboardStoreState) {
    try {
      const next = await updateLeaderboardStore(example, updater);
      setError("");
      return next;
    } catch (issue) {
      setError(`榜单保存失败。${issue instanceof Error ? issue.message : String(issue)}`);
      return null;
    }
  }

  const sharedId = query.get("snapshot");
  const shared = sharedId ? builtinSnapshot(sharedId, example) : undefined;
  const localBoard = store.boards.find((item) => item.id === store.activeId) ?? store.boards[0];
  const activeBoard: StoredLeaderboard = shared ? { id: sharedId!, dataset: shared, updatedAt: "", customColors: {} } : localBoard;
  const dataset = activeBoard.dataset;
  const blank = dataset.models.length === 0;
  const customColors = activeBoard.customColors;
  const { colors: modelColors, error: modelColorsError } = useModelColors();

  const sortDirection = dataset.sortDirection ?? "desc";
  const explicitSort = query.get("order");
  const activeTableSort: RankingSort | null = explicitSort === "score-desc" || explicitSort === "score-asc" ||
    explicitSort === "cost-asc" || explicitSort === "cost-desc" ? explicitSort :
    dataset.displayOrder === "manual" ? null : `score-${sortDirection}`;
  const shareable = Object.keys(customColors).length === 0 ? snapshotId(dataset, example) : undefined;
  const pickPrefix = shared ? `snapshot-${activeBoard.id}` : activeBoard.id;
  const coloredRows = dataset.models.map((model, index) => ({
    ...model,
    selectionKey: shared ? `snapshot-${index}` : model.rowId ?? `legacy-${index}`,
    color: model.customColor ?? resolveModelColor(
      { ...model, cardColor: modelColorOverride(model, modelColors) },
      index, "provider", {}, customColors, [], false,
    ),
  }));
  const previewRows = publicationRows(coloredRows, dataset, scope, "all");
  const matched = previewRows.filter(model => matchesRankingQuery(model, dataset, query));
  const featured = matched.filter(model => model.featured);
  const selectedRows = publicationRows(matched, dataset, scope, chartSelection);
  const sorted = explicitSort && activeTableSort ? [...selectedRows].sort((a, b) => {
    const ascending = activeTableSort.endsWith("-asc");
    if (activeTableSort.startsWith("score-")) return compareMetric(a.score, b.score, ascending ? "asc" : "desc");
    if (a.cost === null) return b.cost === null ? 0 : 1;
    if (b.cost === null) return -1;
    return compareMetric(a.cost, b.cost, ascending ? "asc" : "desc");
  }) : selectedRows;
  const best = sorted.reduce<(typeof sorted)[number] | undefined>((leader, model) =>
    !leader || compareMetric(model.score, leader.score, sortDirection) < 0 ? model : leader, undefined);
  const ranks = competitionRanks(sorted, sortDirection);
  const costed = knownCostModels(sorted);
  const labelMode = labelPreference ?? (costed.length <= 12 ? "all" : "frontier");
  const providers = [...new Set(sorted.map(model => model.provider))];
  const scorePosition = scoreScale(sorted.map(model => model.score));
  const cheapest = costed.reduce<(typeof costed)[number] | null>(
    (lowest, model) => lowest === null || model.cost < lowest.cost ? model : lowest, null);
  const left = query.get(`${pickPrefix}-left`) ?? "";
  const requestedRight = query.get(`${pickPrefix}-right`) ?? "";
  const right = requestedRight === left ? "" : requestedRight;
  const hasPicks = Boolean(left || right);
  const leftIndex = hasPicks ? sorted.findIndex(row => row.selectionKey === left) : sorted.indexOf(selectedRows[0]);
  const rightIndex = hasPicks ? sorted.findIndex(row => row.selectionKey === right) : sorted.indexOf(selectedRows[1]);
  const canCompare = leftIndex >= 0 && rightIndex >= 0 && leftIndex !== rightIndex;
  const footerSource = <div id="builder-publication-source" className={styles.cardFooter} data-export-exclude={showSource ? undefined : "true"}>
    <span>来源：{publicationSource(dataset, activeTab === "compare" ? sorted.filter((_, index) => index === leftIndex || index === rightIndex) : sorted)}</span>
  </div>;

  function setPair(a: string, b: string) {
    changeRankingQuery({ [`${pickPrefix}-left`]: a, [`${pickPrefix}-right`]: b });
  }

  function choose(side: ComparisonSide, key: string) {
    if (side === "left" ? right === key : left === key) setPair(right, left);
    else if (side === "left") setPair(left === key ? "" : key, right);
    else setPair(left, right === key ? "" : key);
  }

  function changeComparison(a: number, b: number) {
    const currentLeft = sorted[leftIndex]?.selectionKey ?? left;
    const currentRight = sorted[rightIndex]?.selectionKey ?? right;
    if (a === b) setPair(currentRight, currentLeft);
    else setPair(sorted[a]?.selectionKey ?? currentLeft, sorted[b]?.selectionKey ?? currentRight);
  }

  function openComparison() {
    setActiveTab("compare");
    const tab = document.getElementById("tab-compare");
    tab?.focus({ preventScroll: true });
    tab?.scrollIntoView({ block: "center" });
  }

  async function copyShareLink() {
    if (!shareable) return;
    const url = new URL(window.location.href);
    for (const key of [...url.searchParams.keys()]) {
      if (key.endsWith("-left") || key.endsWith("-right")) url.searchParams.delete(key);
    }
    url.searchParams.set("snapshot", shareable);
    for (const [side, key] of [["left", left], ["right", right]]) {
      const index = coloredRows.findIndex(row => row.selectionKey === key);
      if (index >= 0) url.searchParams.set(`snapshot-${shareable}-${side}`, `snapshot-${index}`);
    }
    try {
      await navigator.clipboard.writeText(url.href);
      setShareStatus("已复制分享链接");
    } catch (issue) {
      setShareStatus(`无法复制分享链接。 ${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  function downloadPublication() {
    const models = sorted.map(model => dataset.models[coloredRows.indexOf(model)]);
    downloadJson(serializeLeaderboardBackup({ ...dataset, studioPreview: undefined, displayOrder: "manual", models }, customColors), "leaderboard-publication.json");
  }

  const rankingTable = <PublishedRankingTable rows={sorted} dataset={dataset} ranks={ranks} position={scorePosition}
    allRows={coloredRows} clear={() => setPair("", "")} openComparison={openComparison}
    provider={provider} left={left} right={right} order={activeTableSort} sort={toggleSort} choose={choose} />;

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    const sequence = ++importSequence.current;
    try {
      if (file.size > 2 * 1024 * 1024) throw new RangeError("JSON 文件需小于或等于 2 MB。");
      const imported = readLeaderboardBackup(await file.text());
      if (sequence !== importSequence.current) return;
      if (!await updateStore((previous) => {
        const now = new Date().toISOString();
        const created = createBoard(previous, imported.dataset, crypto.randomUUID(), now);
        return updateBoardCustomColors(created, created.activeId, imported.customColors, now);
      })) return;
      setProvider(null);
      changeRankingQuery({ snapshot: "", top: "", order: "" });
      setError("");
    } catch (issue) {
      if (sequence !== importSequence.current) return;
      setError(`${file.name} 导入失败。${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  async function handleCreateBlank() {
    const nextDataset = createBlankDataset(`自定义榜单 ${store.boards.length + 1}`, "综合指数");
    setPresetOpen(false);
    const next = await updateStore((previous) => createBoard(previous, nextDataset, crypto.randomUUID(), new Date().toISOString()));
    if (!next) return;
    setProvider(null);
    changeRankingQuery({ snapshot: "", top: "", order: "" });
    setEditorBoard(next.boards.find((board) => board.id === next.activeId) ?? null);
    setError("");
  }

  async function handleApplyPreset(preset: LeaderboardPreset) {
    const now = new Date().toISOString();
    setPresetOpen(false);
    if (!await updateStore((previous) => {
      const created = createBoard(previous, preset.dataset, crypto.randomUUID(), now);
      return updateBoardCustomColors(created, created.activeId, preset.customColors, now);
    })) return;
    setProvider(null);
    changeRankingQuery({ snapshot: "", top: "", order: "" });
    setActiveTab("index");
    setError("");
  }

  async function handleDuplicate() {
    if (!await updateStore((previous) => duplicateBoard(previous, activeBoard.id, crypto.randomUUID(), new Date().toISOString()))) return;
    setProvider(null);
    setError("");
  }

  async function handleDeleteBoard() {
    if (!await updateStore((previous) => deleteBoard(previous, activeBoard.id, example, new Date().toISOString()))) return;
    setProvider(null);
    setError("");
  }

  async function handleResetDefault() {
    const sample = { ...example, title: ("示例 · " + example.title).slice(0, 100) };
    if (!await updateStore(previous => createBoard(previous, sample, crypto.randomUUID(), new Date().toISOString()))) return;
    setProvider(null);
    changeRankingQuery({ snapshot: "", order: "" });
    setError("");
  }

  async function handleSaveEditor(nextDataset: RankingDataset, nextColors: Record<string, string>) {
    if (!editorBoard) throw new Error("编辑器未关联榜单。");
    const now = new Date().toISOString();
    await updateLeaderboardStore(example, (latest) => {
      return applyRankingEdit(latest, {
        boardId: editorBoard.id,
        base: editorBoard.dataset,
        dataset: nextDataset,
        colors: { base: editorBoard.customColors, draft: nextColors },
      }, now).state;
    });
    setProvider(null);
    setError("");
  }

  function downloadData() {
    const json = serializeLeaderboardBackup(dataset, customColors);
    const slug = dataset.title.replace(/[^\w\u4e00-\u9fa5-]+/g, "-").slice(0, 32) || "leaderboard";
    downloadJson(json, `${slug}.json`);
  }

  async function saveCardPng() {
    if (!cardRef.current || exporting || blank || (activeTab === "compare" && !canCompare)) return;
    setExporting(true);
    setError("");
    try {
      await exportChartPng(cardRef.current, `leaderboard-${activeTab}.png`);
    } catch (issue) {
      setError(`图片导出失败：${issue instanceof Error ? issue.message : String(issue)}`);
    } finally {
      setExporting(false);
    }
  }

  function toggleSort(column: "score" | "cost") {
    const direction = activeTableSort === `${column}-asc` ? "desc" : activeTableSort === `${column}-desc` || column === "cost" ? "asc" : "desc";
    changeRankingQuery({ order: `${column}-${direction}` });
  }

  return (
    <main className={styles.workspace} lang="zh-CN">
      <WorkspaceHeader
        current="builder"
        actions={
          <>
            <button id="builder-new-board" type="button" onClick={() => setPresetOpen(true)}>
              <LayoutGrid size={15} /> 预设模板 / 新建
            </button>
            <button id="builder-provider-lib" type="button" onClick={() => setProviderLibOpen(true)}>
              <Palette size={15} /> 厂商库
            </button>
            <button id="builder-edit-board" type="button" disabled={Boolean(shared)} className={styles.darkBtn} onClick={() => setEditorBoard(activeBoard)}>
              <Pencil size={14} /> 编辑榜单数据
            </button>
            <button id="builder-export" type="button" onClick={downloadData}>
              <Download size={15} /> 导出 JSON
            </button>
            <button id="builder-import" type="button" className={styles.primary} onClick={() => input.current?.click()}>
              <FileUp size={15} /> 导入 JSON
            </button>
            <input id="builder-file" ref={input} type="file" accept=".json,application/json" onChange={importFile} hidden />
          </>
        }
      />

      <div className={styles.headingBand}>
        <div className={styles.heading}>
          <div>
            <div className={styles.boardSwitcherRow}>
              <span className={styles.boardPill}>自定义榜单工作台</span>
              <select
                id="builder-board-select"
                aria-label="切换当前榜单"
                className={styles.boardSelect}
                value={shared ? "shared-snapshot" : activeBoard.id}
                onChange={(event) => {
                  const boardId = event.target.value;
                  changeRankingQuery({ snapshot: "", order: "" });
                  void updateStore((previous) => ({ ...previous, activeId: boardId }));
                  setProvider(null);
                }}
              >
                {shared && <option value="shared-snapshot">{shared.title}</option>}
                {store.boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.dataset.title}（{board.dataset.models.length} 项）
                  </option>
                ))}
              </select>
              <button type="button" id="builder-duplicate-board" disabled={Boolean(shared)} className={styles.chipBtn} onClick={onBoardAction(handleDuplicate)} title="复制当前榜单为新副本">
                <Copy size={13} /> 复制一份
              </button>
              {store.boards.length > 1 ? (
                <button type="button" id="builder-delete-board" className={`${styles.chipBtn} ${styles.dangerBtn}`} disabled={Boolean(shared)} onClick={onBoardAction(handleDeleteBoard)} title="删除当前榜单">
                  <Trash2 size={13} /> 删除
                </button>
              ) : (
                <button type="button" id="builder-reset" className={styles.chipBtn} onClick={onBoardAction(handleResetDefault)} title="新建示例榜并保留当前作品">
                  <RotateCcw size={13} /> 恢复示例
                </button>
              )}
            </div>

            <div key={activeBoard.id} className={`${styles.sectionTitleRow} ${motion.panelSwitch}`}>
              <span className={styles.sectionSquare} aria-hidden="true" />
              <h1 id="builder-title">{dataset.title}</h1>
            </div>
            <p>
              {dataset.sourceUrl === "#" ? (
                dataset.source
              ) : (
                <a href={dataset.sourceUrl} target="_blank" rel="noreferrer">
                  {dataset.source} ↗
                </a>
              )}
              <span> · 共 </span>
              <strong>{sorted.length}</strong> 个模型配置 · <strong>{providers.length}</strong> 家厂商
            </p>
          </div>

          <div className={panel.highlights} aria-label="榜单摘要">
            {best && (
              <a href="#builder-main-card" onClick={() => setActiveTab("index")}>
                <span>{sortDirection === "asc" ? "最低" : "最高"} {dataset.metric}</span>
                <ArrowUpRight size={16} aria-hidden="true" />
                <strong>{formatScore(best.score)}</strong>
                <span className={panel.identity} title={best.name}>
                  <ModelAttributionMark model={best} size={20} />
                  <span>{best.name}</span>
                </span>
              </a>
            )}
            {cheapest && (
              <a href="#builder-main-card" onClick={() => setActiveTab("cost")}>
                <span>最低{dataset.costLabel ?? "成本"}</span>
                <ArrowUpRight size={16} aria-hidden="true" />
                <strong>{formatSecondaryValue(cheapest.cost, dataset.costLabel)}</strong>
                <span className={panel.identity} title={cheapest.name}>
                  <ModelAttributionMark model={cheapest} size={20} />
                  <span>{cheapest.name}</span>
                </span>
              </a>
            )}
          </div>
        </div>
      </div>

      <div className={styles.content}>
        {store.readError && <p id="builder-storage-read-error" className={styles.error} role="alert">{store.readError}</p>}
        {store.recovery && (
          <div className={styles.notice} role="alert">
            <span>旧草稿无法完整读取，已暂停保存。{store.recovery.reason}</span>
            <button id="builder-download-recovery" type="button" className={styles.chipBtn}
              onClick={() => { if (store.recovery) downloadJson(store.recovery.raw, "leaderboard-recovery.json"); }}>
              下载原始草稿
            </button>
          </div>
        )}
        {modelColorsError && <p id="builder-model-colors-error" className={styles.error} role="alert">{modelColorsError}</p>}
        {error && (
          <p id="builder-import-error" className={styles.error} role="alert">
            {error}
          </p>
        )}

        <button type="button" id="builder-toggle-settings" className={panel.toggle}
          aria-controls="builder-publication-settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(open => !open)}>
          <SlidersHorizontal size={16} aria-hidden="true" /> 发布与筛选
          <span>{sorted.length} / {dataset.models.length} 项</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        <section id="builder-publication-settings" data-expanded={settingsOpen} data-export-exclude="true" aria-label="发布与筛选" className={panel.settings}>
          <div className={panel.publish}>
            <select id="builder-publication-scope" className={styles.toolSelect} aria-label="发布范围" value={scope}
              onChange={event => changeRankingQuery({ scope: event.currentTarget.value === "all" ? "all" : "" })}>
              <option value="visible">发布可见名单</option>
              <option value="all">看全榜（含隐藏项）</option>
            </select>
            <select id="builder-score-selection" aria-label="发布名单数量" className={styles.toolSelect}
              value={chartSelection} onChange={event => setChartSelection(event.currentTarget.value)}>
              <option value="all">全部（{matched.length} 项）</option>
              {(featured.length > 0 || chartSelection === "featured") && <option value="featured">精选配置（{featured.length}）</option>}
              {[5, 12, 20].map(n => <option key={n} value={n}>Top {n} · {publicationOrderLabel(dataset)}</option>)}
            </select>
            <label><input id="builder-show-source" type="checkbox" checked={showSource}
              onChange={event => changeRankingQuery({ source: event.currentTarget.checked ? "" : "hide" })} /> PNG 带来源</label>
            <button id="builder-export-publication" className={styles.chipBtn} type="button" disabled={!sorted.length} onClick={downloadPublication}>下载发布 JSON</button>
            {shareable && <button id="builder-share" className={styles.chipBtn} type="button" onClick={copyShareLink}>复制分享链接</button>}
            {shareStatus && <span role="status">{shareStatus}</span>}
          </div>
          <RankingFilters query={query} models={previewRows} />
        </section>

        <section id="builder-main-card" ref={cardRef} className={styles.aaCard}
          aria-labelledby={`builder-${{ index: "score", cost: "cost", compare: "compare", table: "rank" }[activeTab]}-heading`}>
          <div className={styles.aaCardTabs} role="tablist" aria-label="榜单视图切换" onKeyDown={navigateChartTabs} data-export-exclude="true">
            <button
              type="button"
              role="tab"
              id="tab-index"
              className={`${styles.tabBtn} ${motion.interactivePill}`}
              tabIndex={activeTab === "index" ? 0 : -1}
              aria-selected={activeTab === "index"}
              onClick={() => setActiveTab("index")}
            >
              {dataset.metric}
              <span className={styles.tabBadge}>排名柱图</span>
            </button>
            <button
              type="button"
              role="tab"
              id="tab-cost"
              className={`${styles.tabBtn} ${motion.interactivePill}`}
              tabIndex={activeTab === "cost" ? 0 : -1}
              aria-selected={activeTab === "cost"}
              onClick={() => setActiveTab("cost")}
            >
              成本与帕累托前沿
            </button>
            <button
              type="button"
              role="tab"
              id="tab-compare"
              className={`${styles.tabBtn} ${motion.interactivePill}`}
              tabIndex={activeTab === "compare" ? 0 : -1}
              aria-selected={activeTab === "compare"}
              onClick={() => setActiveTab("compare")}
            >
              双模型 PK 对比
            </button>
            <button
              type="button"
              role="tab"
              id="tab-table"
              className={`${styles.tabBtn} ${motion.interactivePill}`}
              tabIndex={activeTab === "table" ? 0 : -1}
              aria-selected={activeTab === "table"}
              onClick={() => setActiveTab("table")}
            >
              排行榜（{sorted.length}）
            </button>
          </div>

          {blank ? (
            <div id="builder-empty-board" className={styles.chartBody}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 id={`builder-${{ index: "score", cost: "cost", compare: "compare", table: "rank" }[activeTab]}-heading`} className={styles.scoreTitle}>
                    <span aria-hidden="true" />{dataset.title}
                  </h2>
                  <p className={styles.scoreCaption}>录入或粘贴模型后即可预览和导出。双模型 PK 需要至少两项。</p>
                </div>
                <button type="button" id="builder-empty-edit" className={styles.presetApplyBtn} onClick={() => setEditorBoard(activeBoard)}>
                  <Pencil size={14} /> 编辑榜单数据
                </button>
              </div>
            </div>
          ) : <>
          {activeTab === "index" && (
            <div className={motion.panelSwitch}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 id="builder-score-heading" className={styles.scoreTitle}>
                    <span aria-hidden="true" />
                    {dataset.metric}
                  </h2>
                  <p className={styles.scoreCaption}>
                    {metricDirectionCaption(dataset)}<span aria-hidden="true">·</span>当前展示 {sorted.length} / {previewRows.length} 个模型配置
                  </p>
                </div>

                <div className={styles.cardTools} data-export-exclude="true">
                  <div className={styles.toolRow}>
                    <button type="button" className={styles.iconBtn} onClick={saveCardPng} disabled={exporting} id="builder-export-png">
                      <ImageDown size={14} /> {exporting ? "导出中…" : "导出 PNG"}
                    </button>
                    <button type="button" className={styles.iconBtn} disabled={Boolean(shared)} onClick={() => setEditorBoard(activeBoard)}>
                      <Pencil size={14} /> 自定义数据
                    </button>

                  </div>
                </div>
              </div>

              <div className={styles.chartBody}>
                <div className={styles.chartSubBar}>
                  {sorted.some((model) => model.publicApi === false) ? (
                    <p className={`${styles.patternKey} ${styles.scoreKey}`}>
                      <span /> 无公开 API
                    </p>
                  ) : (
                    <span />
                  )}
                  <span className={styles.watermark}>
                    <span className={styles.watermarkDot} aria-hidden="true" />
                    模型排榜工作台
                  </span>
                </div>

                <ScoreChart
                  models={sorted}
                  metric={dataset.metric}
                  selectedProvider={provider}
                  plotId="builder-score-plot"
                  formatLabel={formatScore}
                  customColors={customColors}
                />
              </div>

              {footerSource}
            </div>
          )}

          {activeTab === "cost" && (
            <div className={motion.panelSwitch}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 id="builder-cost-heading" className={styles.scoreTitle}>
                    <span aria-hidden="true" />
                    {dataset.metric} vs. {dataset.costLabel ?? "每任务成本（USD）"}
                  </h2>
                  <p className={styles.scoreCaption}>
                    横轴为{dataset.costLabel ?? "每任务成本（USD）"}（{xScaleMode === "log" ? "对数" : "线性"}尺度）<span aria-hidden="true">·</span>{costed.length} 条已知横轴数值
                  </p>
                </div>

                <div className={styles.cardTools} data-export-exclude="true">
                  <div className={styles.toolRow}>
                    <button type="button" className={styles.iconBtn} onClick={saveCardPng} disabled={exporting} id="builder-export-png">
                      <ImageDown size={14} /> {exporting ? "导出中…" : "导出 PNG"}
                    </button>
                    <select
                      id="builder-scatter-xscale"
                      aria-label="X 轴尺度"
                      className={styles.toolSelect}
                      value={xScaleMode}
                      onChange={(event) => setXScaleMode(event.target.value as "log" | "linear")}
                    >
                      <option value="log">X 轴：对数</option>
                      <option value="linear">X 轴：线性</option>
                    </select>
                    <select
                      id="builder-scatter-ybase"
                      aria-label="Y 轴基线"
                      className={styles.toolSelect}
                      value={yBaselineMode}
                      onChange={(event) => setYBaselineMode(event.target.value as "auto" | "zero")}
                    >
                      <option value="auto">Y 轴：智能基线</option>
                      <option value="zero">Y 轴：从 0 开始</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className={styles.chartBody}>
                <div className={styles.chartSubBar}>
                  <div className={styles.chartMeta}>
                    <span className={styles.quadrantKey}><span /> 低横轴值 / {sortDirection === "asc" ? "低" : "高"}指标优势区</span>
                    <span className={styles.frontierKey}><span /> 帕累托前沿</span>
                  </div>
                  <span className={styles.watermark}>
                    <span className={styles.watermarkDot} aria-hidden="true" />
                    模型排榜工作台
                  </span>
                </div>

                <div className={styles.legend} aria-label="高亮厂商">
                  <button id="builder-provider-all" type="button" className={motion.interactivePill} onClick={() => setProvider(null)} aria-pressed={provider === null}>
                    全部
                  </button>
                  {providers.map((name, index) => (
                    <button
                      key={name}
                      type="button"
                      id={`builder-provider-${index}`}
                      className={motion.interactivePill}
                      aria-pressed={provider === name}
                      onClick={() => setProvider(provider === name ? null : name)}
                    >
                      <span style={{ backgroundColor: customColors[name] ?? providerBrand(name).color }} />
                      {name}
                    </button>
                  ))}
                </div>

                <CostChart
                  models={costed}
                  metric={dataset.metric}
                  sortDirection={sortDirection}
                  selectedProvider={provider}
                  labelMode={labelMode}
                  onLabelModeChange={setLabelMode}
                  customColors={customColors}
                  costLabel={dataset.costLabel}
                  xScaleMode={xScaleMode}
                  yBaselineMode={yBaselineMode}
                />
              </div>

              {footerSource}
            </div>
          )}

          {activeTab === "compare" && (
            <div className={motion.panelSwitch}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 id="builder-compare-heading" className={styles.scoreTitle}>
                    <span aria-hidden="true" />
                    双模型正面 PK 对比
                  </h2>
                  <p className={styles.scoreCaption}>
                    从当前发布名单选两项，比较指标和成本
                  </p>
                </div>
                <div className={styles.cardTools} data-export-exclude="true">
                  <button type="button" className={styles.iconBtn} onClick={saveCardPng} disabled={exporting || !canCompare} id="builder-export-png">
                    <ImageDown size={14} /> {exporting ? "导出中…" : "导出 PK 图 PNG"}
                  </button>
                </div>
              </div>
              <CompareView
                key={activeBoard.id}
                sorted={sorted.map(row => {
                  const { minutes } = taskMeasures(row, dataset);
                  return minutes === null ? row : { ...row, taskMinutes: minutes };
                })}
                selection={{ left: leftIndex, right: rightIndex, change: changeComparison }}
                emptySelectionMessage={hasPicks && (!left || !right) && (leftIndex >= 0 || rightIndex >= 0)
                  ? `请选择模型 ${left ? "B" : "A"}，再进行对比。` : undefined}
                metric={dataset.metric}
                sortDirection={sortDirection}
                costLabel={dataset.costLabel ?? "每任务成本（USD）"}
                customColors={customColors}
              />
              {footerSource}
            </div>
          )}

          {activeTab === "table" && (
            <div className={motion.panelSwitch}>
              <div className={styles.tableToolbar}>
                <h2 id="builder-rank-heading">排行榜（{sorted.length} 项）</h2>
                <button id="builder-export-png" data-export-exclude="true" type="button" className={styles.iconBtn} onClick={saveCardPng} disabled={exporting}>
                  <ImageDown size={14} /> {exporting ? "导出中…" : "导出 PNG"}
                </button>
              </div>
              {rankingTable}
              {footerSource}
            </div>
          )}
          </>}
        </section>

        {!blank && activeTab !== "table" && (
          <section className={styles.tableSection} aria-labelledby="builder-quick-rank-heading">
            <div className={styles.tableToolbar}>
              <h2 id="builder-quick-rank-heading">排名明细（{sorted.length} 项）</h2>
            </div>
            {rankingTable}
          </section>
        )}

        {!blank && <>
          <div style={{ marginTop: 28 }}>
            <AaTaskSuiteCard />
          </div>
          <div style={{ marginTop: 28 }}>
            <OpenRouterShareCard />
          </div>
        </>}
      </div>

      {providerLibOpen && (
        <ProviderLibraryModal onClose={() => setProviderLibOpen(false)} />
      )}

      {presetOpen && (
        <PresetGallery
          onSelectPreset={handleApplyPreset}
          onCreateBlank={handleCreateBlank}
          onClose={() => setPresetOpen(false)}
        />
      )}

      {editorBoard && (
        <LeaderboardEditor
          dataset={editorBoard.dataset}
          customColors={editorBoard.customColors}
          onSave={handleSaveEditor}
          onClose={() => setEditorBoard(null)}
        />
      )}
    </main>
  );
}
