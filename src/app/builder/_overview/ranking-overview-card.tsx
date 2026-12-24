import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { ImageDown, Pencil } from "lucide-react";
import { exportChartPng } from "../chart-library/export-chart-png";
import { navigateChartTabs } from "../chart-tab-navigation";
import { CompareView } from "../compare-view";
import { CostChart } from "../cost-chart";
import { formatScore, providerBrand } from "../model-ranking";
import { PublishedRankingTable } from "../published-ranking-table";
import { PublishedComparisonPanel } from "./published-comparison-panel";
import { changeRankingQuery } from "../ranking-browser-state";
import { costPlotCount } from "../_leaderboards/ranking-chart-data";
import { clearedFilters } from "../../../shared/ranking-query";
import { metricDirectionCaption, publicationOrderCaption, publicationSource } from "../ranking-publication";
import { ScoreChart } from "../score-chart";
import type { OverviewBoards } from "./use-overview-boards";
import type { OverviewPublication } from "./use-overview-publication";
import styles from "../builder.module.css";
import fieldStyles from "../editor-fields.module.css";
import scoreStyles from "../score-chart.module.css";
import motion from "../motion.module.css";
import { useJoinedLibrary } from "../work-session";

export function RankingOverviewCard({ view, boards }: { view: OverviewPublication; boards: OverviewBoards }) {
  const { changingBoard, setError, setProvider, openEditor } = boards;
  const {
    activeBoard, activeTab, activeTableSort, blank, chart, coloredRows, comparison, providerColors: customColors, dataset, labelMode,
    openComparison, previewRows, providers, ranks, scope, scorePosition, selectionError, setActiveTab, shared,
    query, showSource, sorted, sortDirection, toggleSort, xScaleMode, yBaselineMode,
  } = view;
  const { left, right, leftIndex, rightIndex, hasPicks } = comparison;
  const provider = boards.provider && providers.includes(boards.provider) ? boards.provider : null;
  const editingBlocked = Boolean(shared) || changingBoard;
  const emptyResults = !blank && !sorted.length;
  const cardRef = useRef<HTMLElement>(null);
  const [exporting, setExporting] = useState(false);
  const [downloaded, setDownloaded] = useState<typeof activeBoard>();
  const joined = useJoinedLibrary();
  const selectionEpoch = useRef(0);
  useLayoutEffect(() => () => { selectionEpoch.current += 1; }, [activeBoard, changingBoard, joined, provider, query]);
  const canExport = !changingBoard && chart.canExportImage;
  const headingId = `builder-${{ index: "score", cost: "cost", compare: "compare", table: "rank" }[activeTab]}-heading`;
  const tabs = [
    ["index", dataset.metric], ["cost", "成本与帕累托前沿"], ["compare", "双模型 PK 对比"], ["table", `排行榜（${sorted.length}）`],
  ] as const;

  async function saveCardPng(event: MouseEvent<HTMLButtonElement>) {
    const selectedCard = cardRef.current;
    if (event.detail > 1 || !selectedCard || exporting || !canExport) return;
    const card: HTMLElement = selectedCard;
    const requested = selectionEpoch.current;
    const route = window.location.href;
    // Research or historical previews explicitly selected in the overview stay
    // pinned. Only live joined work has a work-library revision to compare.
    const revision = shared ? undefined : joined?.snapshot();
    function superseded() {
      const next = revision && joined?.snapshot();
      return cardRef.current !== card || !card.isConnected || selectionEpoch.current !== requested ||
        window.location.href !== route || Boolean(revision && (next?.id !== revision.id || next?.version !== revision.version));
    }
    const canceled = "预览已切换，本次未导出。请在当前视图重新导出。";
    setDownloaded(undefined);
    setExporting(true);
    setError("");
    try {
      await exportChartPng(card, `leaderboard-${activeTab}.png`, undefined, async () => {
        if (superseded()) throw new Error(canceled);
      });
      if (!superseded()) setDownloaded(activeBoard);
    } catch (issue) {
      if (cardRef.current === card && card.isConnected) {
        setError(superseded() ? canceled : `图片导出失败：${issue instanceof Error ? issue.message : String(issue)}`);
      }
    } finally {
      if (cardRef.current === card) setExporting(false);
    }
  }

  const pngButton = <button type="button" id="builder-export-png" data-export-exclude="true"
    className={styles.iconBtn} onClick={saveCardPng} disabled={!exporting && !canExport}
    aria-disabled={exporting || undefined} aria-busy={exporting || undefined}
    onKeyDown={event => {
      if ((event.key === "Enter" || event.key === " ") &&
          (event.repeat || event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
    }}>
    <ImageDown size={14} /> {exporting ? "导出中…" : activeTab === "compare" ? "导出 PK 图 PNG" : "导出 PNG"}
  </button>;
  const footerSource = <div id="builder-publication-source" className={styles.cardFooter} data-export-exclude={showSource ? undefined : "true"}>
    <span>来源：{publicationSource(dataset, chart.rows)}</span>
  </div>;

  const orderCaption = publicationOrderCaption(dataset, activeTableSort);
  const restoreOrder = view.changedOrder && <button type="button" id="builder-reset-order" data-export-exclude="true"
    className={styles.chipBtn} onClick={() => changeRankingQuery({ order: "" })}>
    {dataset.displayOrder === "manual" ? "恢复手动顺序" : "恢复指标排序"}
  </button>;
  const rankingTable = <PublishedRankingTable rows={sorted} dataset={dataset} ranks={ranks} position={scorePosition}
    allRows={coloredRows} clear={comparison.clear} openComparison={openComparison}
    provider={provider} left={left} right={right} order={activeTableSort} sort={toggleSort} choose={comparison.choose} />;

  return <>
    <span role="status" className="sr-only" id="builder-download-status">
      {exporting ? "正在准备导出…" : downloaded === activeBoard ? "已发起 PNG 下载。" : ""}
    </span>
    <PublishedComparisonPanel boardId={activeBoard.id} shared={Boolean(shared)}
      rows={sorted} dataset={dataset} busy={changingBoard} />
    <section id="builder-main-card" ref={cardRef} className={styles.aaCard}
      aria-labelledby={headingId}>
      <div className={styles.aaCardTabs} role="tablist" aria-label="榜单视图切换" onKeyDown={navigateChartTabs} data-export-exclude="true">
        {tabs.map(([id, label]) => (
          <button type="button" key={id} role="tab" id={`tab-${id}`} className={`${styles.tabBtn} ${motion.interactivePill}`}
            tabIndex={activeTab === id ? 0 : -1} aria-selected={activeTab === id} onClick={() => setActiveTab(id)}>
            {label}{id === "index" && <span className={styles.tabBadge}>排名柱图</span>}
          </button>
        ))}
      </div>

      {emptyResults && <div id="builder-empty-results" className={styles.notice} role="status" data-export-exclude="true">
        {selectionError ?? (previewRows.length === 0 ? "当前榜单的模型都已隐藏。" : "没有符合当前发布条件的模型。")}
        <button type="button" id="builder-clear-empty-results" className={styles.chipBtn}
          onClick={() => changeRankingQuery({ ...clearedFilters, top: "", scope: previewRows.length ? scope : "all" })}>
          {previewRows.length ? "清空筛选与数量限制" : "看全榜（含隐藏项）"}
        </button>
      </div>}
      {blank ? (
        <div id="builder-empty-board" className={styles.chartBody}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h2 id={headingId} className={styles.scoreTitle}>
                <span aria-hidden="true" />{dataset.title}
              </h2>
              <p className={styles.scoreCaption}>录入或粘贴模型后即可预览和导出。双模型 PK 需要至少两项。</p>
            </div>
            <button type="button" id="builder-empty-edit" disabled={editingBlocked} className={styles.presetApplyBtn} onClick={openEditor}>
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
                {metricDirectionCaption(dataset)}{orderCaption && ` · ${orderCaption}`}<span aria-hidden="true">·</span>当前展示 {sorted.length} / {previewRows.length} 个模型配置
              </p>
            </div>

            <div className={styles.cardTools} data-export-exclude="true">
              <div className={fieldStyles.toolRow}>
                {pngButton}
                <button id="builder-edit-chart" type="button" className={styles.iconBtn} disabled={editingBlocked} onClick={openEditor}>
                  <Pencil size={14} /> 自定义数据
                </button>

              </div>
            </div>
          </div>

          <div className={styles.chartBody}>
            <div className={styles.chartSubBar}>
              {sorted.some((model) => model.publicApi === false) ? (
                <p className={`${styles.patternKey} ${scoreStyles.scoreKey}`}>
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
              costLabel={dataset.costLabel}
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
                横轴为{dataset.costLabel ?? "每任务成本（USD）"}（{xScaleMode === "log" ? "对数" : "线性"}尺度）<span aria-hidden="true">·</span>{costPlotCount(chart.plot)}
              </p>
            </div>

            <div className={styles.cardTools} data-export-exclude="true">
              <div className={fieldStyles.toolRow}>
                {pngButton}
                <select
                  id="builder-scatter-xscale"
                  aria-label="X 轴尺度"
                  className={styles.toolSelect}
                  value={xScaleMode}
                  onChange={(event) => changeRankingQuery({ xscale: event.target.value === "linear" ? "linear" : "" })}
                >
                  <option value="log">X 轴：对数</option>
                  <option value="linear">X 轴：线性</option>
                </select>
                <select
                  id="builder-scatter-ybase"
                  aria-label="Y 轴基线"
                  className={styles.toolSelect}
                  value={yBaselineMode}
                  onChange={(event) => changeRankingQuery({ baseline: event.target.value === "zero" ? "zero" : "" })}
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
              plot={chart.plot}
              metric={dataset.metric}
              sortDirection={sortDirection}
              selectedProvider={provider}
              labelMode={labelMode}
              onLabelModeChange={labels => changeRankingQuery({ labels })}
              customColors={customColors}
              costLabel={dataset.costLabel}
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
              <p className={styles.scoreCaption} data-export-exclude="true">
                从当前发布名单选两项，比较指标和成本
              </p>
            </div>
            <div className={styles.cardTools} data-export-exclude="true">
              {pngButton}
            </div>
          </div>
          <CompareView
            key={activeBoard.id}
            sorted={sorted}
            selection={{ left: leftIndex, right: rightIndex, change: comparison.change }}
            emptySelectionMessage={hasPicks && (!left || !right) && (leftIndex >= 0 || rightIndex >= 0)
              ? `请选择模型 ${left ? "B" : "A"}，再进行对比。` : undefined}
            dataset={dataset}
            customColors={customColors}
          />
          {footerSource}
        </div>
      )}

      {activeTab === "table" && (
        <div className={motion.panelSwitch}>
          <div className={styles.tableToolbar}>
            <h2 id="builder-rank-heading">排行榜（{sorted.length} 项）</h2>
            {orderCaption && <span className={styles.scoreCaption}>{orderCaption}</span>}
            {restoreOrder}
            {pngButton}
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
          {restoreOrder}
        </div>
        {rankingTable}
      </section>
    )}
  </>;
}
