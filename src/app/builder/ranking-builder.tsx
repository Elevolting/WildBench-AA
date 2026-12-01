"use client";

import { type ChangeEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpDown, Copy, Download, FileUp, ImageDown, LayoutGrid, Palette, Pencil, RotateCcw, Trash2 } from "lucide-react";

import { AaTaskSuiteCard } from "./aa-task-suite-card";
import { OpenRouterShareCard } from "./openrouter-share-card";
import { exportChartPng } from "./chart-library/export-chart-png";
import { ProviderMark } from "./chart-tooltip";
import { CompareView } from "./compare-view";
import { CostChart, type ScatterLabelMode } from "./cost-chart";
import { useCustomProviders } from "./custom-logos";
import { downloadJson } from "./download-json";
import { LeaderboardEditor } from "./leaderboard-editor";
import type { LeaderboardPreset } from "./leaderboard-presets";
import {
  createBlankDataset,
  createBoard,
  deleteBoard,
  duplicateBoard,
  LEADERBOARD_STORAGE_KEY,
  loadLeaderboardStore,
  saveLeaderboardStore,
  updateBoardCustomColors,
  updateBoardDataset,
  type LeaderboardStoreState,
} from "./leaderboard-store";
import {
  type RankedModel,
  type RankingDataset,
  formatCost,
  formatScore,
  positiveCostModels,
  providerBrand,
  readDataset,
} from "./model-ranking";
import { PresetGallery } from "./preset-gallery";
import { ProviderLibraryModal } from "./provider-library-modal";
import { ScoreChart } from "./score-chart";
import { WorkspaceHeader } from "./workspace-header";
import styles from "./builder.module.css";

type ActiveTab = "index" | "cost" | "compare" | "table";
type TableSort = "score-desc" | "score-asc" | "cost-asc" | "cost-desc";

function RankingRow({
  model,
  rank,
  maximum,
  dimmed,
  customColor,
}: {
  model: RankedModel;
  rank: number;
  maximum: number;
  dimmed: boolean;
  customColor?: string;
}) {
  const barColor = customColor ?? providerBrand(model.provider).color;
  return (
    <li className={styles.row} data-dimmed={dimmed} data-provider={model.provider}>
      <span className={styles.placement}>{String(rank).padStart(2, "0")}</span>
      <ProviderMark provider={model.provider} size={22} />
      <div className={styles.model}>
        <strong>{model.name}</strong>
        <span>
          {model.provider}
          {model.votes !== undefined && ` · ${model.votes.toLocaleString("en-US")} 票`}
        </span>
      </div>
      <div className={styles.score}>
        <span className={styles.track} aria-hidden="true">
          <span
            className={styles.bar}
            data-texture={model.publicApi === false}
            style={{ width: `${Math.min(100, (model.score / maximum) * 100)}%`, backgroundColor: barColor }}
          />
        </span>
        <strong>
          {formatScore(model.score)}
          {model.ci !== undefined && <span className={styles.ciMeta}>±{model.ci}</span>}
        </strong>
      </div>
      <span className={styles.cost}>{formatCost(model.cost)}</span>
      <span className={`${styles.apiBadge} ${model.publicApi === false ? styles.apiBadgePrivate : ""}`}>
        {model.publicApi === false ? "无公开 API" : model.publicApi === true ? "公开 API" : "—"}
      </span>
    </li>
  );
}

const storeListeners = new Set<() => void>();
let cachedRawStore: string | null = null;
let cachedParsedStore: LeaderboardStoreState | null = null;

function subscribeStore(listener: () => void): () => void {
  storeListeners.add(listener);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", listener);
  }
  return () => {
    storeListeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", listener);
    }
  };
}

function readClientStore(example: RankingDataset): LeaderboardStoreState {
  const raw = typeof window === "undefined" ? null : window.localStorage.getItem(LEADERBOARD_STORAGE_KEY);
  if (cachedParsedStore && raw === cachedRawStore) return cachedParsedStore;
  const loaded = loadLeaderboardStore(example, "");
  cachedRawStore = raw;
  cachedParsedStore = loaded;
  return loaded;
}

function commitStore(next: LeaderboardStoreState): void {
  saveLeaderboardStore(next);
  cachedRawStore = typeof window === "undefined" ? null : window.localStorage.getItem(LEADERBOARD_STORAGE_KEY);
  cachedParsedStore = next;
  storeListeners.forEach((listener) => listener());
}

export function RankingBuilder({ example }: { example: RankingDataset }) {
  const serverSnapshot = useMemo<LeaderboardStoreState>(
    () => ({
      activeId: "default-example",
      boards: [{ id: "default-example", updatedAt: "", dataset: example, customColors: {} }],
    }),
    [example],
  );
  const store = useSyncExternalStore(
    subscribeStore,
    () => readClientStore(example),
    () => serverSnapshot,
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>("index");
  const [provider, setProvider] = useState<string | null>(null);
  const [chartSelection, setChartSelection] = useState("all");
  const [labelPreference, setLabelMode] = useState<ScatterLabelMode | null>(null);
  const [xScaleMode, setXScaleMode] = useState<"log" | "linear">("log");
  const [yBaselineMode, setYBaselineMode] = useState<"auto" | "zero">("auto");
  const [searchQuery, setSearchQuery] = useState("");
  const [tableSort, setTableSort] = useState<TableSort>("score-desc");
  const [editorOpen, setEditorOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [providerLibOpen, setProviderLibOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  // Subscribe so custom provider colors/logos re-render all charts live.
  useCustomProviders();

  const input = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const importSequence = useRef(0);

  function updateStore(updater: (previous: LeaderboardStoreState) => LeaderboardStoreState) {
    commitStore(updater(store));
  }

  const activeBoard = store.boards.find((item) => item.id === store.activeId) ?? store.boards[0];
  const dataset = activeBoard.dataset;
  const customColors = activeBoard.customColors;

  const sorted = [...dataset.models].sort((a, b) => b.score - a.score);
  const costed = positiveCostModels(sorted);
  const labelMode = labelPreference ?? (costed.length <= 12 ? "all" : "frontier");
  const providers = [...new Set(sorted.map((model) => model.provider))];
  const maximum = Math.max(sorted[0]?.score ?? 1, 1);
  const featured = sorted.filter((model) => model.featured);

  const chartMode = chartSelection === "featured" && !featured.length ? "all" : chartSelection;
  const chartModels = chartMode === "all"
    ? sorted.slice(0, 28)
    : chartMode === "featured"
      ? featured.slice(0, 28)
      : sorted.slice(0, Number(chartMode));

  const cheapest = costed.reduce<(typeof costed)[number] | null>(
    (lowest, model) => (lowest === null || model.cost < lowest.cost ? model : lowest),
    null,
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const tableRows = sorted
    .filter((model) => {
      if (!normalizedQuery) return true;
      return model.name.toLowerCase().includes(normalizedQuery) || model.provider.toLowerCase().includes(normalizedQuery);
    })
    .sort((a, b) => {
      if (tableSort === "score-asc") return a.score - b.score;
      if (tableSort === "cost-asc") return (a.cost ?? Infinity) - (b.cost ?? Infinity);
      if (tableSort === "cost-desc") return (b.cost ?? -Infinity) - (a.cost ?? -Infinity);
      return b.score - a.score;
    });

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    const sequence = ++importSequence.current;
    try {
      if (file.size > 2 * 1024 * 1024) throw new RangeError("JSON 文件需小于或等于 2 MB。");
      const imported = readDataset(await file.text());
      if (sequence !== importSequence.current) return;
      updateStore((previous) => createBoard(previous, imported, new Date().toISOString()));
      setProvider(null);
      setChartSelection("all");
      setError("");
    } catch (issue) {
      if (sequence !== importSequence.current) return;
      setError(`${file.name} 导入失败。${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  function handleCreateBlank() {
    const nextDataset = createBlankDataset(`自定义榜单 ${store.boards.length + 1}`, "综合指数");
    updateStore((previous) => createBoard(previous, nextDataset, new Date().toISOString()));
    setProvider(null);
    setChartSelection("all");
    setPresetOpen(false);
    setEditorOpen(true);
    setError("");
  }

  function handleApplyPreset(preset: LeaderboardPreset) {
    const now = new Date().toISOString();
    updateStore((previous) => {
      const created = createBoard(previous, preset.dataset, now);
      return updateBoardCustomColors(created, created.activeId, preset.customColors, now);
    });
    setProvider(null);
    setChartSelection("all");
    setActiveTab("index");
    setPresetOpen(false);
    setError("");
  }

  function handleDuplicate() {
    updateStore((previous) => duplicateBoard(previous, activeBoard.id, new Date().toISOString()));
    setProvider(null);
    setError("");
  }

  function handleDeleteBoard() {
    updateStore((previous) => deleteBoard(previous, activeBoard.id, example, new Date().toISOString()));
    setProvider(null);
    setError("");
  }

  function handleResetDefault() {
    updateStore((previous) => updateBoardDataset(previous, activeBoard.id, example, new Date().toISOString()));
    setProvider(null);
    setError("");
  }

  function handleSaveEditor(nextDataset: RankingDataset, nextColors: Record<string, string>) {
    const now = new Date().toISOString();
    updateStore((previous) => {
      const updated = updateBoardDataset(previous, activeBoard.id, nextDataset, now);
      return updateBoardCustomColors(updated, activeBoard.id, nextColors, now);
    });
    setProvider(null);
    setError("");
  }

  function downloadData() {
    const json = JSON.stringify({ ...dataset, models: sorted }, null, 2);
    const slug = dataset.title.replace(/[^\w\u4e00-\u9fa5-]+/g, "-").slice(0, 32) || "leaderboard";
    downloadJson(json, `${slug}.json`);
  }

  async function saveCardPng() {
    if (!cardRef.current || exporting) return;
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
    if (column === "score") {
      setTableSort((previous) => (previous === "score-desc" ? "score-asc" : "score-desc"));
    } else {
      setTableSort((previous) => (previous === "cost-asc" ? "cost-desc" : "cost-asc"));
    }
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
            <button id="builder-edit-board" type="button" className={styles.darkBtn} onClick={() => setEditorOpen(true)}>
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
                value={activeBoard.id}
                onChange={(event) => {
                  updateStore((previous) => ({ ...previous, activeId: event.target.value }));
                  setProvider(null);
                }}
              >
                {store.boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.dataset.title}（{board.dataset.models.length} 项）
                  </option>
                ))}
              </select>
              <button type="button" className={styles.chipBtn} onClick={handleDuplicate} title="复制当前榜单为新副本">
                <Copy size={13} /> 复制一份
              </button>
              {store.boards.length > 1 ? (
                <button type="button" className={`${styles.chipBtn} ${styles.dangerBtn}`} onClick={handleDeleteBoard} title="删除当前榜单">
                  <Trash2 size={13} /> 删除
                </button>
              ) : (
                <button type="button" id="builder-reset" className={styles.chipBtn} onClick={handleResetDefault} title="恢复默认示例数据">
                  <RotateCcw size={13} /> 恢复示例
                </button>
              )}
            </div>

            <div className={styles.sectionTitleRow}>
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

          <div className={styles.highlights} aria-label="榜单摘要">
            {sorted[0] && (
              <a href="#builder-main-card" onClick={() => setActiveTab("index")}>
                <span>最高 {dataset.metric}</span>
                <strong>{formatScore(sorted[0].score)}</strong>
                <span title={sorted[0].name}>
                  <ProviderMark provider={sorted[0].provider} size={16} />
                  {sorted[0].name}
                </span>
              </a>
            )}
            {cheapest && (
              <a href="#builder-main-card" onClick={() => setActiveTab("cost")}>
                <span>最低正数成本</span>
                <strong>{formatCost(cheapest.cost)}</strong>
                <span title={cheapest.name}>
                  <ProviderMark provider={cheapest.provider} size={16} />
                  {cheapest.name}
                </span>
              </a>
            )}
          </div>
        </div>
      </div>

      <div className={styles.content}>
        {error && (
          <p id="builder-import-error" className={styles.error} role="alert">
            {error}
          </p>
        )}

        <section id="builder-main-card" ref={cardRef} className={styles.aaCard} aria-labelledby="builder-score-heading">
          <div className={styles.aaCardTabs} role="tablist" aria-label="榜单视图切换" data-export-exclude="true">
            <button
              type="button"
              role="tab"
              id="tab-index"
              className={styles.tabBtn}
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
              className={styles.tabBtn}
              aria-selected={activeTab === "cost"}
              onClick={() => setActiveTab("cost")}
            >
              成本与帕累托前沿
            </button>
            <button
              type="button"
              role="tab"
              id="tab-compare"
              className={styles.tabBtn}
              aria-selected={activeTab === "compare"}
              onClick={() => setActiveTab("compare")}
            >
              双模型 PK 对比
            </button>
            <button
              type="button"
              role="tab"
              id="tab-table"
              className={styles.tabBtn}
              aria-selected={activeTab === "table"}
              onClick={() => setActiveTab("table")}
            >
              完整排行榜表（{sorted.length}）
            </button>
          </div>

          {activeTab === "index" && (
            <>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 id="builder-score-heading" className={styles.scoreTitle}>
                    <span aria-hidden="true" />
                    {dataset.metric}
                  </h2>
                  <p className={styles.scoreCaption}>
                    分数越高越好<span aria-hidden="true">·</span>当前展示 {chartModels.length} / {sorted.length} 个模型配置
                  </p>
                </div>

                <div className={styles.cardTools} data-export-exclude="true">
                  <div className={styles.toolRow}>
                    <button type="button" className={styles.iconBtn} onClick={saveCardPng} disabled={exporting}>
                      <ImageDown size={14} /> {exporting ? "导出中…" : "导出 PNG"}
                    </button>
                    <button type="button" className={styles.iconBtn} onClick={() => setEditorOpen(true)}>
                      <Pencil size={14} /> 自定义数据
                    </button>
                    <select
                      id="builder-score-selection"
                      aria-label="柱状图显示范围"
                      className={styles.toolSelect}
                      value={chartMode}
                      onChange={(event) => setChartSelection(event.target.value)}
                    >
                      <option value="all">全部前 {Math.min(sorted.length, 28)} 项</option>
                      {featured.length > 0 && <option value="featured">精选配置（{featured.length}）</option>}
                      {sorted.length > 12 && <option value="12">分数前 12</option>}
                      {sorted.length > 20 && <option value="20">分数前 20</option>}
                    </select>
                  </div>
                </div>
              </div>

              <div className={styles.chartBody}>
                <div className={styles.chartSubBar}>
                  {chartModels.some((model) => model.publicApi === false) ? (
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
                  models={chartModels}
                  metric={dataset.metric}
                  selectedProvider={provider}
                  plotId="builder-score-plot"
                  formatLabel={formatScore}
                  customColors={customColors}
                />
              </div>

              <div className={styles.cardFooter} data-export-exclude="true">
                <span>来源：{dataset.source}</span>
                <span>按厂商固定品牌色与 Logo 编码</span>
              </div>
            </>
          )}

          {activeTab === "cost" && (
            <>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 id="builder-cost-heading" className={styles.scoreTitle}>
                    <span aria-hidden="true" />
                    {dataset.metric} vs. {dataset.costLabel ?? "每任务成本（USD）"}
                  </h2>
                  <p className={styles.scoreCaption}>
                    横轴为{dataset.costLabel ?? "每任务成本（USD）"}（对数尺度）<span aria-hidden="true">·</span>{costed.length} 个含正数成本配置
                  </p>
                </div>

                <div className={styles.cardTools} data-export-exclude="true">
                  <div className={styles.toolRow}>
                    <button type="button" className={styles.iconBtn} onClick={saveCardPng} disabled={exporting}>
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
                    <span className={styles.quadrantKey}><span /> 低成本 / 高分优势区</span>
                    <span className={styles.frontierKey}><span /> 帕累托前沿</span>
                  </div>
                  <span className={styles.watermark}>
                    <span className={styles.watermarkDot} aria-hidden="true" />
                    模型排榜工作台
                  </span>
                </div>

                <div className={styles.legend} aria-label="高亮厂商">
                  <button id="builder-provider-all" type="button" onClick={() => setProvider(null)} aria-pressed={provider === null}>
                    全部
                  </button>
                  {providers.map((name, index) => (
                    <button
                      key={name}
                      type="button"
                      id={`builder-provider-${index}`}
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
                  selectedProvider={provider}
                  labelMode={labelMode}
                  onLabelModeChange={setLabelMode}
                  customColors={customColors}
                  costLabel={dataset.costLabel}
                  xScaleMode={xScaleMode}
                  yBaselineMode={yBaselineMode}
                />
              </div>

              <div className={styles.cardFooter} data-export-exclude="true">
                <span>来源：{dataset.source}</span>
                <span>绿色区域按当前数据对数成本中点与分数中点划分</span>
              </div>
            </>
          )}

          {activeTab === "compare" && (
            <>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 id="builder-compare-heading" className={styles.scoreTitle}>
                    <span aria-hidden="true" />
                    双模型正面 PK 对比
                  </h2>
                  <p className={styles.scoreCaption}>
                    任选当前榜单内任意两个对象，实时计算分差、成本倍数与单位成本效率比
                  </p>
                </div>
                <div className={styles.cardTools} data-export-exclude="true">
                  <button type="button" className={styles.iconBtn} onClick={saveCardPng} disabled={exporting}>
                    <ImageDown size={14} /> {exporting ? "导出中…" : "导出 PK 图 PNG"}
                  </button>
                </div>
              </div>
              <CompareView
                sorted={sorted}
                metric={dataset.metric}
                costLabel={dataset.costLabel ?? "每任务成本（USD）"}
                customColors={customColors}
              />
              <div className={styles.cardFooter} data-export-exclude="true">
                <span>来源：{dataset.source}</span>
                <span>点击「交换」可互换左右位置，点击「导出 PK 图 PNG」保存对比图卡</span>
              </div>
            </>
          )}

          {activeTab === "table" && (
            <div>
              <div className={styles.tableToolbar}>
                <h2 id="builder-rank-heading">完整排行榜表（{tableRows.length} 项）</h2>
                <div className={styles.tableControls} data-export-exclude="true">
                  <input
                    id="builder-table-search"
                    type="search"
                    className={styles.searchInput}
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="搜索模型或厂商…"
                    aria-label="搜索模型或厂商"
                  />
                  <button type="button" className={styles.iconBtn} onClick={() => setEditorOpen(true)}>
                    <Pencil size={14} /> 编辑表格
                  </button>
                </div>
              </div>
              <div className={styles.tableHead}>
                <span>模型与厂商</span>
                <button type="button" className={styles.sortBtn} onClick={() => toggleSort("score")}>
                  {dataset.metric} <ArrowUpDown size={13} />
                </button>
                <button type="button" className={styles.sortBtn} style={{ justifySelf: "end" }} onClick={() => toggleSort("cost")}>
                  成本 <ArrowUpDown size={13} />
                </button>
                <span style={{ justifySelf: "end" }}>API 状态</span>
              </div>
              <ol id="builder-ranking" className={styles.ranking}>
                {tableRows.map((model, index) => {
                  const scoreRank = sorted.findIndex((candidate) => candidate.score === model.score) + 1;
                  return (
                    <RankingRow
                      key={`${model.name}-${index}`}
                      model={model}
                      rank={scoreRank}
                      maximum={maximum}
                      dimmed={provider !== null && model.provider !== provider}
                      customColor={customColors[model.provider]}
                    />
                  );
                })}
              </ol>
            </div>
          )}
        </section>

        {activeTab !== "table" && (
          <section className={styles.tableSection} aria-labelledby="builder-quick-rank-heading">
            <div className={styles.tableToolbar}>
              <h2 id="builder-quick-rank-heading">全部排名明细（{tableRows.length} / {sorted.length}）</h2>
              <div className={styles.tableControls}>
                <input
                  type="search"
                  className={styles.searchInput}
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="快速筛选模型或厂商…"
                  aria-label="快速筛选模型或厂商"
                />
                {provider && (
                  <button type="button" className={styles.chipBtn} onClick={() => setProvider(null)}>
                    清除厂商筛选：{provider} ×
                  </button>
                )}
              </div>
            </div>
            <div className={styles.tableHead}>
              <span>模型与厂商</span>
              <button type="button" className={styles.sortBtn} onClick={() => toggleSort("score")}>
                {dataset.metric} <ArrowUpDown size={13} />
              </button>
              <button type="button" className={styles.sortBtn} style={{ justifySelf: "end" }} onClick={() => toggleSort("cost")}>
                成本 <ArrowUpDown size={13} />
              </button>
              <span style={{ justifySelf: "end" }}>API 状态</span>
            </div>
            <ol className={styles.ranking}>
              {tableRows.map((model, index) => {
                const scoreRank = sorted.findIndex((candidate) => candidate.score === model.score) + 1;
                return (
                  <RankingRow
                    key={`${model.name}-${index}`}
                    model={model}
                    rank={scoreRank}
                    maximum={maximum}
                    dimmed={provider !== null && model.provider !== provider}
                    customColor={customColors[model.provider]}
                  />
                );
              })}
            </ol>
          </section>
        )}

        <div style={{ marginTop: 28 }}>
          <AaTaskSuiteCard />
        </div>
        <div style={{ marginTop: 28 }}>
          <OpenRouterShareCard />
        </div>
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

      {editorOpen && (
        <LeaderboardEditor
          dataset={dataset}
          customColors={customColors}
          onSave={handleSaveEditor}
          onClose={() => setEditorOpen(false)}
        />
      )}
    </main>
  );
}
