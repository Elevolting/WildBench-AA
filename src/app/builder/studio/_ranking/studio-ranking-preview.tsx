import { useState, type RefObject } from "react";
import { ClipboardPaste, GripVertical, Plus } from "lucide-react";
import { rankingLimits } from "../../../../shared/ranking-presentation";
import { CompareView } from "../../compare-view";
import { CostChart } from "../../cost-chart";
import { MatrixArtworkContext } from "../../matrix-artwork";
import { rankingViews } from "../../model-ranking";
import { ChartSubBar, ScoreChart } from "../../score-chart";
import { SingleQuadrantMatrixView } from "../../studio-advanced-comparisons";
import { StudioChartTabs } from "../../studio-tabs";
import { StudioBudgetCoverage, StudioScoreDistribution } from "../../studio-distribution-views";
import { StudioProviderDistribution } from "../../studio-provider-distribution";
import { LollipopRankingChart, MultiModelCompareView, ProviderAggregateView } from "../../studio-extra-views";
import { metricDirectionCaption, publicationOrderLabel } from "../../ranking-publication";
import { RankingReorderList } from "../../ranking-reorder";
import { SingleCiWhiskerView } from "../../studio-publishing-views";
import {
  ClevelandDotRankingView,
  GapToLeaderRankingView,
  PodiumLeaderboardView,
  TierListRankingView,
} from "../../studio-ranking-styles";
import styles from "../../builder.module.css";
import motion from "../../motion.module.css";
import type { StudioRankingEditor } from "./studio-ranking-editor";
import type { RankingAppearance } from "./use-ranking-appearance";
import type { StudioRankingRows } from "./studio-ranking-rows";
import type { StudioPublication } from "./use-studio-publication";

interface PreviewProps {
  editor: StudioRankingEditor;
  appearance: RankingAppearance;
  publication: StudioPublication;
  movePreviewRows: StudioRankingRows["movePreviewRows"];
  previewCardRef: RefObject<HTMLElement | null>;
  openSubtitleEditor: () => void;
  addModelRow: () => void;
  openPaste: () => void;
}

export function StudioRankingPreview({
  editor, appearance, publication, previewCardRef, movePreviewRows, openSubtitleEditor, addModelRow, openPaste,
}: PreviewProps) {
  const { activeBoard, dataset, patchDataset } = editor;
  const { providerColors: customColors } = publication;
  const { presentation, patch: style, saveStudioPreview } = appearance;
  const {
    topN, theme, previewWidth, orientation, labelPosition, barRadius, showGrid, footerMode, showWatermark,
    showSubtitle, connectEfforts, yBaselineMode, highlightIds,
  } = presentation;
  const {
    previewTab, sortDirection, visibleRows, preserveOrder, blank, subtitle, watermarkOptions, displayModels,
    activeRefLine, formatStudioScore, visibleHighlights, costLabel, scoreSuffix, arrowEndpoints, costPlot, budget, labelMode,
    comparison, multi, formatStudioScoreDifference, source, chartCount,
  } = publication;
  const [reorderBoard, setReorderBoard] = useState<string | null>(null);
  const reorderOpen = reorderBoard === activeBoard.id;
  const cardSubtitle = showSubtitle && subtitle
    ? <p id="studio-card-subtitle" className={styles.scoreCaption}>{subtitle}</p>
    : null;
  const rankingProps = { models: displayModels, metric: dataset.metric, sortDirection, formatLabel: formatStudioScore, customColors, dark: theme === "dark", highlightIds: visibleHighlights };
  return (
    <MatrixArtworkContext.Provider value={activeBoard.artwork}>
    <div className={styles.studioPreviewPane}>
      {(displayModels.length !== dataset.models.length || chartCount !== displayModels.length) && (
        <small id="studio-ranking-publication-count" className={styles.scoreCaption}>
          图表 {chartCount} 项 · CSV / Markdown {displayModels.length} 项 · 完整 JSON {dataset.models.length} 项
        </small>
      )}
      <div className={styles.canvasFrame} style={previewWidth === "auto" ? undefined : { maxWidth: Number(previewWidth) }}>
        <section id="studio-ranking-preview" ref={previewCardRef} tabIndex={-1} className={styles.aaCard} data-theme={theme} aria-label="实时预览图卡">
          <div className={styles.previewHeader} data-export-exclude="true">
            <StudioChartTabs label="单榜图表类型" view={previewTab}>
              {rankingViews.map(([id, label]) => (
                <button key={id} type="button" role="tab" id={`studio-tab-${id}`}
                  className={`${styles.tabBtn} ${motion.interactivePill}`} tabIndex={previewTab === id ? 0 : -1}
                  aria-selected={previewTab === id} onClick={() => saveStudioPreview({ view: id })}>
                  {id === "index" && orientation === "horizontal" ? "横向条形榜" : label}
                </button>
              ))}
            </StudioChartTabs>
            <div className={styles.previewControls}>
              <select id="studio-sort-dir" aria-label="分数排名方向" className={styles.boardSelect} value={sortDirection}
                onChange={event => { void patchDataset({ sortDirection: event.target.value === "asc" ? "asc" : "desc" }); }}>
                <option value="desc">越高越好（降序）</option>
                <option value="asc">越低越好（升序）</option>
              </select>
              <button type="button" id="studio-ranking-reorder" className={styles.chipBtn} aria-expanded={reorderOpen}
                aria-controls="studio-ranking-reorder-list" disabled={visibleRows.length < 2} data-export-exclude="true"
                title="拖动柱条或列表手柄可以调整显示顺序"
                onClick={() => setReorderBoard(reorderOpen ? null : activeBoard.id)}>
                <GripVertical size={14} aria-hidden="true" /> {preserveOrder ? "手动顺序" : "拖动排序"}
              </button>
              {preserveOrder && <button type="button" id="studio-ranking-auto-order" className={styles.chipBtn} data-export-exclude="true"
                onClick={() => { void patchDataset({ displayOrder: undefined }); }}>恢复分数排序</button>}
              <select id="studio-top-n" aria-label="Top-N 快速切片" className={styles.boardSelect}
                value={topN} onChange={event => style({ topN: Number(event.target.value) as typeof topN })}>
                <option value={0}>显示全部</option>
                {rankingLimits.slice(1).map(n => <option key={n} value={n}>Top {n} · {publicationOrderLabel(dataset)}</option>)}
              </select>
              <button
                type="button"
                id="studio-quick-watermark"
                className={styles.chipBtn}
                aria-pressed={showWatermark}
                title="切换水印显示（预览与导出同步）"
                onClick={() => style({ showWatermark: !showWatermark })}
              >
                {showWatermark ? "水印：显" : "水印：隐"}
              </button>
              <button
                type="button"
                id="studio-quick-subtitle"
                className={styles.chipBtn}
                aria-pressed={showSubtitle}
                title="点击切换副标题显示/隐藏（预览与导出同步）"
                onClick={() => style({ showSubtitle: !showSubtitle })}
              >
                {showSubtitle ? "副标题：显" : "副标题：隐"}
              </button>
              {previewTab !== "compare" && (
                <button type="button" id="studio-edit-subtitle" className={styles.chipBtn} onClick={openSubtitleEditor}>
                  编辑副标题
                </button>
              )}
              <button
                type="button"
                id="studio-quick-footer"
                className={styles.chipBtn}
                title="点击循环切换底部来源栏：仅导出隐藏 → 全部隐藏 → 全部显示"
                onClick={() => style({ footerMode: footerMode === "export-hide" ? "hidden" : footerMode === "hidden" ? "show" : "export-hide" })}
              >
                {footerMode === "export-hide" ? "来源：仅导出隐" : footerMode === "hidden" ? "来源：全隐" : "来源：全显"}
              </button>
              {highlightIds.length > 0 && (
                <button id="studio-clear-highlights" type="button" className={styles.chipBtn} onClick={() => style({ highlightIds: [] })}>
                  图中高亮 {visibleHighlights.length} / {highlightIds.length} · 清除高亮 ×
                </button>
              )}
            </div>
          </div>
          {reorderOpen && <RankingReorderList id="studio-ranking-reorder-list" models={visibleRows} onMove={movePreviewRows} />}

          {visibleRows.length === 0 ? <div id="studio-ranking-empty" className={styles.chartBody}>
            {blank ? <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                <h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.title}</h2>
                <p className={styles.scoreCaption}>录入或粘贴模型后即可预览和导出。双模型 PK 需要至少两项。</p>
                <div className={styles.toolRow}>
                  <button type="button" id="studio-empty-add-row" className={styles.presetApplyBtn} onClick={addModelRow}><Plus size={14} /> 添加第一条模型</button>
                  <button type="button" id="studio-empty-paste" className={styles.chipBtn} onClick={openPaste}><ClipboardPaste size={14} /> 批量粘贴</button>
                </div>
              </div>
            </div> : <p className={styles.empty}>暂无可见模型</p>}
          </div> : <>
          {previewTab !== "index" && previewTab !== "cost" && previewTab !== "compare" && <div key={previewTab} className={motion.panelSwitch}>
            <div className={styles.cardHeader}><div key={activeBoard.id} className={`${styles.cardTitleGroup} ${motion.gridSwitch}`}><h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.title}</h2>{cardSubtitle}</div></div>
            <div className={styles.chartBody}>
              <ChartSubBar styleOptions={watermarkOptions} />
              {previewTab === "tier" && <TierListRankingView {...rankingProps} mode={presentation.tierMode ?? "spread"} change={tierMode => style({ tierMode })} />}
              {previewTab === "podium" && <PodiumLeaderboardView {...rankingProps} />}
              {previewTab === "gap" && <GapToLeaderRankingView {...rankingProps} formatDifference={formatStudioScoreDifference}
                anchorId={presentation.gapAnchorId} chooseAnchor={gapAnchorId => style({ gapAnchorId })} />}
              {previewTab === "dot" && <ClevelandDotRankingView {...rankingProps} referenceLine={activeRefLine} />}
              {previewTab === "ci" && <SingleCiWhiskerView {...rankingProps} formatDifference={formatStudioScoreDifference} />}
              {previewTab === "quadrant" && <SingleQuadrantMatrixView sortDirection={sortDirection} costPlot={costPlot} setScale={xScaleMode => style({ xScaleMode })} metric={dataset.metric} costLabel={dataset.costLabel ?? "每任务成本（USD）"} formatLabel={formatStudioScore} customColors={customColors} dark={theme === "dark"} />}
              {previewTab === "distribution" && <StudioScoreDistribution models={displayModels} metric={dataset.metric} scoreUnit={scoreSuffix.trim()} sortDirection={sortDirection} dark={theme === "dark"} />}
              {previewTab === "budget" && <StudioBudgetCoverage key={activeBoard.id} field={appearance.budget} commit={appearance.commitBudget} budget={budget} costLabel={dataset.costLabel ?? "每任务成本（USD）"} dark={theme === "dark"} />}
              {previewTab === "lollipop" && <LollipopRankingChart sortDirection={sortDirection} models={displayModels} metric={dataset.metric} formatLabel={formatStudioScore} dark={theme === "dark"} highlightIds={visibleHighlights} referenceLine={activeRefLine ?? null} />}
              {previewTab === "provider" && <ProviderAggregateView sort={presentation.providerSort ?? "bestScore"} setSort={providerSort => style({ providerSort })} sortDirection={sortDirection} models={displayModels} metric={dataset.metric} costLabel={dataset.costLabel} formatLabel={formatStudioScore} customColors={customColors} dark={theme === "dark"} />}
              {previewTab === "provider-distribution" && <StudioProviderDistribution key={activeBoard.id} models={displayModels}
                metric={dataset.metric} sortDirection={sortDirection} scoreSuffix={scoreSuffix} dark={theme === "dark"} />}
              {previewTab === "multi" && <MultiModelCompareView key={activeBoard.id} selection={multi} sortDirection={sortDirection}
                models={displayModels} metric={dataset.metric} costLabel={dataset.costLabel ?? "每任务成本（USD）"}
                formatLabel={formatStudioScore} formatDifference={formatStudioScoreDifference} dark={theme === "dark"} />}
            </div>
          </div>}

          {previewTab === "index" && (
            <div className={motion.panelSwitch}>
              <div className={styles.cardHeader}>
                <div key={activeBoard.id} className={`${styles.cardTitleGroup} ${motion.gridSwitch}`}>
                  <h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.title}</h2>
                  {cardSubtitle}
                  <p id="studio-metric-direction" className={styles.scoreCaption}>{metricDirectionCaption(dataset)}{preserveOrder && " · 按手动顺序展示"}</p>
                </div>
              </div>
              <div className={styles.chartBody}>
                <ScoreChart
                  models={displayModels}
                  metric={dataset.metric}
                  costLabel={dataset.costLabel}
                  selectedProvider={null}
                  plotId="studio-score-plot"
                  sortDirection={sortDirection}
                  onMoveModel={displayModels.length > 1 ? movePreviewRows : undefined}
                  formatLabel={formatStudioScore}
                  customColors={customColors}
                  legend={displayModels.some((model) => model.publicApi === false) && (
                    <p className={`${styles.patternKey} ${styles.scoreKey}`}><span /> 无公开 API</p>
                  )}
                  styleOptions={{
                    orientation,
                    labelPosition,
                    barRadius,
                    dark: theme === "dark",
                    showGrid,
                    ...watermarkOptions,
                    referenceLine: activeRefLine,
                    highlightIds: visibleHighlights,
                    generationArrow: arrowEndpoints,
                  }}
                />
              </div>
            </div>
          )}

          {previewTab === "cost" && (
            <div className={motion.panelSwitch}>
              <div className={styles.cardHeader}>
                <div key={activeBoard.id} className={`${styles.cardTitleGroup} ${motion.gridSwitch}`}>
                  <h2 className={styles.scoreTitle}><span aria-hidden="true" />{dataset.metric} vs. {costLabel}</h2>
                  {cardSubtitle}
                </div>
              </div>
              <div className={styles.chartBody}>
                <CostChart
                  sortDirection={sortDirection}
                  plot={costPlot}
                  metric={dataset.metric}
                  selectedProvider={null}
                  labelMode={labelMode}
                  onLabelModeChange={labelPreference => style({ labelPreference })}
                  connectEfforts={connectEfforts} onConnectEffortsChange={connectEfforts => style({ connectEfforts })}
                  customColors={customColors}
                  costLabel={dataset.costLabel}
                  yBaselineMode={yBaselineMode}
                  dark={theme === "dark"}
                  styleOptions={watermarkOptions}
                />
              </div>
            </div>
          )}

          {previewTab === "compare" && (
            <div className={motion.panelSwitch}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.scoreTitle}><span aria-hidden="true" />双模型正面 PK 对比</h2>
                </div>
              </div>
              {showWatermark && (
                <div className={styles.chartWatermarkBody}><ChartSubBar styleOptions={watermarkOptions} /></div>
              )}
              {comparison.hasPicks && !comparison.canCompare && displayModels.length >= 2 && (
                <button id="studio-compare-reset" type="button" className={styles.chipBtn}
                  data-export-exclude="true" onClick={comparison.clear}>改用当前前两项</button>
              )}
              <CompareView
                scoreFormat={{ value: formatStudioScore, difference: formatStudioScoreDifference }}
                selection={{ left: comparison.leftIndex, right: comparison.rightIndex, change: comparison.change }}
                emptySelectionMessage="请选择两个不同的可见模型，或调整显示范围。"
                sorted={displayModels}
                dataset={dataset}
                customColors={customColors}
              />
            </div>
          )}
          </>}
          {footerMode !== "hidden" && (
            <div id="studio-publication-source" className={styles.cardFooter} data-export-exclude={footerMode === "export-hide" ? "true" : undefined}>
              <span>来源：{source}</span>
              <span data-export-exclude="true">实时预览</span>
            </div>
          )}
        </section>
      </div>
    </div>
    </MatrixArtworkContext.Provider>
  );
}
