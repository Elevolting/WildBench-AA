import { RankingData } from "./ranking-data-table";
import type { ReactNode } from "react";
import type { FigureFrame } from "../../../../shared/figure-frame";
import { canvasRememberKey, FigureCanvasViewport } from "../../figure-canvas-viewport";
import { FrameContent } from "../../figure-frame-content";
import { frameData, framePaint, framePaperStyle } from "../../figure-frame-render";
import paper from "../../figure-frame-layout.module.css";
import { paints, type FigureStyle } from "../../../../shared/figure-style";
import { scopedFigure } from "../../figure-scope";
import { figureCardStyle, figureDark, rankingFigureMode, studioFigure } from "../../figure-paint";
import { StylePreview } from "../../chart-library/chart-preview";
import { CompactTools } from "../../compact-tools";
import { ChoiceSelect } from "../../choice-select";
import { useState, type RefObject } from "react";
import { ClipboardPaste, GripVertical, Plus } from "lucide-react";
import { rankingLimits } from "../../../../shared/ranking-presentation";
import { rankingChartData } from "../../_leaderboards/ranking-chart-data";
import { CompareView } from "../../compare-view";
import { CostChart } from "../../cost-chart";
import { MatrixArtworkContext } from "../../matrix-artwork";
import { knownCostModels, rankingViews } from "../../model-ranking";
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
import { useStudioDirectChartEdits } from "./studio-direct-chart-edits";

type DirectEdits = ReturnType<typeof useStudioDirectChartEdits>;

// Keep spaced title segments together when they fit the line. Long segments
// can still wrap naturally; compact numeric values and dates stay intact.
function RankingArtworkTitle({ title }: { title: string }) {
  const lines = title.split(/(\r\n|\r|\n)/u);
  return <h2 className={styles.scoreTitle} data-frame-role="title"><span aria-hidden="true" />
    <span className={styles.rankingTitleText}>{lines.map((line, n) => {
      if (n % 2) return line;
      const parts = line.split(/([ \t]+·[ \t]+)/u);
      return parts.filter((_, i) => i % 2 === 0).map((phrase, i) =>
        <span key={`${n}:${i}`} className={styles.rankingTitleSegment}>
          {(phrase + (parts[i * 2 + 1] ?? "")).split(/([+−-]?[0-9]+(?:[.,:/-][0-9]+)*(?:[%％])?)/u)
            .map((part, k) => k % 2 ? <span key={k} className={styles.rankingTitleNumber}>{part}</span> : part)}
        </span>);
    })}</span>
  </h2>;
}

function sizedCaption(text: string, style: FigureStyle | undefined) {
  if (!paints(style, "fontSize")) return text;
  return text.split(/(共 \d+ 项|\d+ entr(?:y|ies))/u).map((part, i) => i % 2
    ? <span key={i} style={{ whiteSpace: "nowrap", padding: 0 }}>{part}</span> : part);
}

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

export function RankingArtworkSource({ source, footerMode, frame, sample = false }: {
  source: string; footerMode: RankingAppearance["presentation"]["footerMode"]; frame?: FigureFrame; sample?: boolean;
}) {
  if (footerMode === "hidden" || frame?.source === "hidden") return null;
  return <div id={sample ? undefined : "studio-publication-source"} data-frame-role="source"
    className={styles.cardFooter} data-export-exclude={footerMode === "export-hide" ? "true" : undefined}>
    <span>来源：{source}</span>
    {/* Fixed sheets already account for the live badge when measuring paper.
        Match those dimensions in samples without showing or capturing it. */}
    {!frame?.trimExtraPaper && (!sample || (frame && frame.ratio !== "auto")) &&
      <span data-export-exclude="true" aria-hidden={sample || undefined}
        style={sample ? { visibility: "hidden" } : undefined}>实时预览</span>}
  </div>;
}

export function StudioRankingPreview({
  editor, appearance, publication, previewCardRef, movePreviewRows, openSubtitleEditor, addModelRow, openPaste,
}: PreviewProps) {
  const { activeBoard, dataset, patchDataset } = editor;
  const { presentation, patch: style, saveStudioPreview } = appearance;
  const {
    topN, theme, previewWidth, orientation, footerMode, showWatermark,
    showSubtitle, highlightIds,
  } = presentation;
  const {
    previewTab, sortDirection, visibleRows, preserveOrder, blank, displayModels, visibleHighlights, source, chartCount,
  } = publication;
  const [reorderBoard, setReorderBoard] = useState<string | null>(null);
  const reorderOpen = reorderBoard === activeBoard.id;
  const rawStyle = scopedFigure(rankingFigureMode(previewTab, orientation), presentation.figureStyle, publication.figureTargets);
  const frame = presentation.figureStyle?.frame;
  const direct = useStudioDirectChartEdits(editor, new Set(rawStyle?.rowColors?.map(item => item.id)));
  const figureStyle = studioFigure(framePaint(rawStyle, frame), theme);
  const dark = figureDark(figureStyle, theme === "dark");
  const sourceBlock = <RankingArtworkSource source={source} footerMode={footerMode} frame={frame} />;
  const controls = <>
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
              <ChoiceSelect id="studio-sort-dir" aria-label="分数排名方向" value={sortDirection}
                onChange={next => { void patchDataset({ sortDirection: next === "asc" ? "asc" : "desc" }); }}
                options={[{ value: "desc", label: "降序 · 越高越好" }, { value: "asc", label: "升序 · 越低越好" }]} />
              <ChoiceSelect id="studio-top-n" aria-label="Top-N 快速切片"
                value={String(topN)} onChange={next => style({ topN: Number(next) as typeof topN })}
                options={[
                  { value: "0", label: "显示全部" },
                  ...rankingLimits.slice(1).map(n => ({ value: String(n), label: `Top ${n} · ${publicationOrderLabel(dataset)}` })),
                ]} />
              <button type="button" id="studio-ranking-reorder" className={styles.chipBtn} aria-expanded={reorderOpen}
                aria-controls="studio-ranking-reorder-list" disabled={visibleRows.length < 2} data-export-exclude="true"
                title="拖动柱条或列表手柄可以调整显示顺序"
                onClick={() => setReorderBoard(reorderOpen ? null : activeBoard.id)}>
                <GripVertical size={14} aria-hidden="true" /> {preserveOrder ? "手动顺序" : "拖动排序"}
              </button>
              {previewTab === "index" && visibleRows.length > 0 && <small id="studio-direct-column-hint" className={styles.scoreCaption}>点柱改标签和颜色</small>}
              {preserveOrder && <button type="button" id="studio-ranking-auto-order" className={styles.chipBtn} data-export-exclude="true"
                onClick={() => { void patchDataset({ displayOrder: undefined }); }}>恢复分数排序</button>}
              {previewTab !== "compare" && previewTab !== "cost" && (
                <button type="button" id="studio-edit-direct-title" className={styles.chipBtn}
                  onClick={event => direct.openTitle(event.currentTarget)}>编辑标题</button>
              )}
              <CompactTools id="studio-ranking-annotations" label="图表标注">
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
              </CompactTools>
              {highlightIds.length > 0 && (
                <button id="studio-clear-highlights" type="button" className={styles.chipBtn} onClick={() => style({ highlightIds: [] })}>
                  图中高亮 {visibleHighlights.length} / {highlightIds.length} · 清除高亮 ×
                </button>
              )}
            </div>
          </div>
          {reorderOpen && <RankingReorderList id="studio-ranking-reorder-list" models={visibleRows} onMove={movePreviewRows} />}
  </>;
  const remember = frame && !frame.tableOnly
    ? canvasRememberKey("studio-ranking", editor.numberScope()?.library, activeBoard.id) : undefined;
  function wrapArtwork(content: ReactNode) {
    return remember ? <FigureCanvasViewport key={remember} rememberKey={remember} label="单榜画布">{content}</FigureCanvasViewport> : content;
  }
  const artwork = (
        <section id="studio-ranking-preview" ref={previewCardRef} tabIndex={-1} className={frame ? `${styles.aaCard} ${paper.paper}` : styles.aaCard} {...frameData(frame)} data-theme={dark ? "dark" : theme === "dark" ? "aa" : theme}
          data-applied-figure={rawStyle?.version} data-figure-style={figureStyle?.version} data-figure-channels={figureStyle?.applied?.join(" ")} style={frame ? { ...figureCardStyle(figureStyle), ...framePaperStyle(frame) } : figureCardStyle(figureStyle)} aria-label="实时预览图卡">
          <FrameContent frame={frame}>
          {frame?.source === "top" && sourceBlock}

          {visibleRows.length === 0 ? <div id="studio-ranking-empty" className={`${styles.chartBody} ${paper.body}`}>
            {blank ? <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                {direct.titleNode(<RankingArtworkTitle title={dataset.title} />)}
                <p className={styles.scoreCaption}>录入或粘贴模型后即可预览和导出。双模型 PK 需要至少两项。</p>
                <div className={styles.toolRow}>
                  <button type="button" id="studio-empty-add-row" className={styles.presetApplyBtn} onClick={addModelRow}><Plus size={14} /> 添加第一条模型</button>
                  <button type="button" id="studio-empty-paste" className={styles.chipBtn} onClick={openPaste}><ClipboardPaste size={14} /> 批量粘贴</button>
                </div>
              </div>
            </div> : <p className={styles.empty}>暂无可见模型</p>}
          </div> : <>
          <StudioRankingPlot editor={editor} appearance={appearance} publication={publication}
            figureStyle={rawStyle} movePreviewRows={movePreviewRows} direct={direct} />
          </>}
          {frame?.watermark === "bottom" && <ChartSubBar styleOptions={publication.watermarkOptions} />}
          {frame?.source !== "top" && sourceBlock}
          </FrameContent>
        </section>
  );
  return (
    <MatrixArtworkContext.Provider value={activeBoard.artwork}>
    <div className={styles.studioPreviewPane}>
      {(displayModels.length !== dataset.models.length || chartCount !== displayModels.length) && (
        <small id="studio-ranking-publication-count" className={styles.scoreCaption}>
          图表 {chartCount} 项 · CSV / Markdown {displayModels.length} 项 · 完整 JSON {dataset.models.length} 项
        </small>
      )}
      {controls}
      <div className={frame && !remember ? paper.viewport : styles.canvasFrame} data-export-settle-width
        tabIndex={frame && !remember ? 0 : undefined} role={frame && !remember ? "region" : undefined}
        aria-label={frame && !remember ? "横向滚动查看外框画布" : undefined} style={previewWidth === "auto" ? undefined : { maxWidth: Number(previewWidth) }}>
        {wrapArtwork(artwork)}
      </div>
      <RankingData dataset={dataset} publication={publication} />
      {direct.dialog}
    </div>
    </MatrixArtworkContext.Provider>
  );
}

/** One plot and caption for both the canvas and the work-local appearance preview. */
function rankingChartSubtitle(publication: StudioPublication, presentation: RankingAppearance["presentation"]) {
  return presentation.footerMode === "show" && presentation.figureStyle?.frame?.source !== "hidden"
    ? publication.subtitleWithPrintedSource : publication.subtitle;
}

function StudioIndex({ editor, appearance, publication, figureStyle: rawStyle, movePreviewRows, sample = false, direct }:
  Pick<PreviewProps, "editor" | "appearance" | "publication"> & {
    figureStyle?: FigureStyle; movePreviewRows?: PreviewProps["movePreviewRows"]; sample?: boolean; direct?: DirectEdits;
  }) {
  const { dataset } = editor;
  const { orientation, labelPosition, barRadius, showGrid, showSubtitle, theme } = appearance.presentation;
  const { sortDirection, formatStudioScore, watermarkOptions, visibleHighlights, arrowEndpoints,
    preserveOrder, activeRefLine, providerColors } = publication;
  const subtitle = rankingChartSubtitle(publication, appearance.presentation);
  const models = sample ? publication.paintSelection(rawStyle) : publication.displayModels;
  const figureStyle = studioFigure(framePaint(rawStyle, appearance.presentation.figureStyle?.frame), theme);
  const dark = figureDark(figureStyle, theme === "dark");
  return <div className={sample ? undefined : motion.panelSwitch}>
    <div className={styles.cardHeader}>
      <div key={editor.activeBoard.id} className={`${styles.cardTitleGroup} ${motion.gridSwitch}`}>
        {direct?.titleNode(<RankingArtworkTitle title={dataset.title} />) ?? <RankingArtworkTitle title={dataset.title} />}
        {showSubtitle && subtitle && <p id={sample ? undefined : "studio-card-subtitle"} className={styles.scoreCaption} data-frame-role="subtitle">{sizedCaption(subtitle, rawStyle)}</p>}
        <p id={sample ? undefined : "studio-metric-direction"} className={styles.scoreCaption}>
          {metricDirectionCaption(dataset)}{preserveOrder && " · 按手动顺序展示"}
        </p>
      </div>
    </div>
    <div className={`${styles.chartBody} ${paper.body}`}>
      <ScoreChart models={models} metric={dataset.metric} costLabel={dataset.costLabel}
        selectedProvider={null} sample={sample} plotId={sample ? "figure-index-plot" : "studio-score-plot"}
        sortDirection={sortDirection} onMoveModel={models.length > 1 ? movePreviewRows : undefined}
        onActivateModel={sample ? undefined : direct?.openRow}
        formatLabel={formatStudioScore} customColors={providerColors}
        legend={models.some(model => model.publicApi === false) && (
          <p className={`${styles.patternKey} ${styles.scoreKey}`}><span /> 无公开 API</p>
        )}
        styleOptions={{ figureStyle, localOverrides: rawStyle?.localOnly, orientation, labelPosition, barRadius, dark, showGrid,
          ...watermarkOptions, ...(appearance.presentation.figureStyle?.frame?.watermark === "bottom" || appearance.presentation.figureStyle?.frame?.watermark === "hidden" ? { showWatermark: false } : {}), referenceLine: activeRefLine, highlightIds: visibleHighlights, generationArrow: arrowEndpoints }}
      />
    </div>
  </div>;
}

/** A style draft is a read-only render of the very same plot, not a second
 * editor. Its props snapshot comes from opening the dialog; never bind a
 * later canvas selection or make the preview's controls save to the work. */
export function StudioRankingPlot({ editor, appearance, publication, figureStyle: rawStyle, movePreviewRows, sample = false, direct }:
  Pick<PreviewProps, "editor" | "appearance" | "publication"> & {
    figureStyle?: FigureStyle; movePreviewRows?: PreviewProps["movePreviewRows"]; sample?: boolean; direct?: DirectEdits;
  }) {
  const { activeBoard, dataset } = editor;
  const { presentation, patch: style } = appearance;
  const { theme, showSubtitle, showWatermark, connectEfforts, yBaselineMode } = presentation;
  const { previewTab, activeRefLine, watermarkOptions, formatStudioScore, formatStudioScoreDifference,
    visibleHighlights, costLabel, scoreSuffix, budget, labelMode, comparison, multi, sortDirection,
    providerColors: customColors } = publication;
  const displayModels = sample && previewTab !== "index" ? publication.paintSelection(rawStyle) : publication.displayModels;
  const costPlot = sample && (previewTab === "cost" || previewTab === "quadrant") ? rankingChartData({
    view: previewTab, models: displayModels, costed: knownCostModels(displayModels), comparison, multi,
    gapAnchorId: presentation.gapAnchorId, scale: presentation.xScaleMode, costLabel,
  }).plot : publication.costPlot;
  const placeWatermark = !["bottom", "hidden"].includes(appearance.presentation.figureStyle?.frame?.watermark ?? "top");
  const subtitle = rankingChartSubtitle(publication, appearance.presentation);
  const cardSubtitle = showSubtitle && subtitle
    ? <p id={sample ? undefined : "studio-card-subtitle"} className={styles.scoreCaption} data-frame-role="subtitle">{sizedCaption(subtitle, rawStyle)}</p>
    : null;
  const figureStyle = studioFigure(framePaint(rawStyle, appearance.presentation.figureStyle?.frame), theme);
  const dark = figureDark(figureStyle, theme === "dark");
  const rankingProps = { figureStyle, models: displayModels, metric: dataset.metric, sortDirection, formatLabel: formatStudioScore, customColors, dark, highlightIds: visibleHighlights };
  return <StylePreview.Provider value={sample}>
    {previewTab !== "index" && previewTab !== "cost" && previewTab !== "compare" && <div key={previewTab} className={motion.panelSwitch}>
      <div className={styles.cardHeader}><div key={activeBoard.id} className={`${styles.cardTitleGroup} ${motion.gridSwitch}`}>{direct?.titleNode(<RankingArtworkTitle title={dataset.title} />) ?? <RankingArtworkTitle title={dataset.title} />}{cardSubtitle}</div></div>
      <div className={`${styles.chartBody} ${paper.body}`}>
        {placeWatermark && <ChartSubBar styleOptions={watermarkOptions} />}
        {previewTab === "tier" && <TierListRankingView {...rankingProps} mode={presentation.tierMode ?? "spread"} change={tierMode => style({ tierMode })} />}
        {previewTab === "podium" && <PodiumLeaderboardView {...rankingProps} />}
        {previewTab === "gap" && <GapToLeaderRankingView {...rankingProps} sample={sample} formatDifference={formatStudioScoreDifference}
          anchorId={presentation.gapAnchorId} chooseAnchor={gapAnchorId => style({ gapAnchorId })} />}
        {previewTab === "dot" && <ClevelandDotRankingView {...rankingProps} referenceLine={activeRefLine} />}
        {previewTab === "ci" && <SingleCiWhiskerView {...rankingProps} formatDifference={formatStudioScoreDifference} />}
        {previewTab === "quadrant" && <SingleQuadrantMatrixView sortDirection={sortDirection} costPlot={costPlot} setScale={xScaleMode => style({ xScaleMode })} metric={dataset.metric} costLabel={dataset.costLabel ?? "每任务成本（USD）"} formatLabel={formatStudioScore} customColors={customColors} dark={dark} figureStyle={figureStyle} />}
        {previewTab === "distribution" && <StudioScoreDistribution sample={sample} figureStyle={figureStyle} models={displayModels} metric={dataset.metric} scoreUnit={scoreSuffix.trim()} sortDirection={sortDirection} dark={dark} />}
        {previewTab === "budget" && <StudioBudgetCoverage key={activeBoard.id} field={appearance.budget} commit={appearance.commitBudget} budget={budget} costLabel={dataset.costLabel ?? "每任务成本（USD）"} dark={dark} figureStyle={figureStyle} framePlotHeight={appearance.presentation.figureStyle?.frame?.plotHeight} />}
        {previewTab === "lollipop" && <LollipopRankingChart sortDirection={sortDirection} models={displayModels} metric={dataset.metric} formatLabel={formatStudioScore} dark={dark} figureStyle={figureStyle} highlightIds={visibleHighlights} referenceLine={activeRefLine ?? null} />}
        {previewTab === "provider" && <ProviderAggregateView sort={presentation.providerSort ?? "bestScore"} setSort={providerSort => style({ providerSort })} sortDirection={sortDirection} models={displayModels} metric={dataset.metric} costLabel={dataset.costLabel} formatLabel={formatStudioScore} customColors={customColors} dark={dark} figureStyle={figureStyle} />}
        {previewTab === "provider-distribution" && <StudioProviderDistribution key={activeBoard.id} selection={publication.strip} models={displayModels}
          metric={dataset.metric} sortDirection={sortDirection} scoreSuffix={scoreSuffix} dark={dark} figureStyle={figureStyle} />}
        {previewTab === "multi" && <MultiModelCompareView key={activeBoard.id} selection={multi} sortDirection={sortDirection}
          models={displayModels} metric={dataset.metric} costLabel={dataset.costLabel ?? "每任务成本（USD）"}
          formatLabel={formatStudioScore} formatDifference={formatStudioScoreDifference} dark={dark} figureStyle={figureStyle} />}
      </div>
    </div>}

    {previewTab === "index" && <StudioIndex editor={editor} appearance={appearance} publication={publication} sample={sample}
      figureStyle={rawStyle} movePreviewRows={movePreviewRows} direct={direct} />}

    {previewTab === "cost" && (
      <div className={motion.panelSwitch}>
        <div className={styles.cardHeader}>
          <div key={activeBoard.id} className={`${styles.cardTitleGroup} ${motion.gridSwitch}`}>
            <h2 className={styles.scoreTitle} data-frame-role="title"><span aria-hidden="true" />{dataset.metric} vs. {costLabel}</h2>
            {cardSubtitle}
          </div>
        </div>
        <div className={`${styles.chartBody} ${paper.body}`}>
          <CostChart
            sortDirection={sortDirection}
            plot={costPlot}
            metric={dataset.metric}
            selectedProvider={null}
            labelMode={labelMode}
            onLabelModeChange={sample ? undefined : labelPreference => style({ labelPreference })}
            connectEfforts={connectEfforts} onConnectEffortsChange={sample ? undefined : connectEfforts => style({ connectEfforts })}
            customColors={customColors}
            costLabel={dataset.costLabel}
            yBaselineMode={yBaselineMode}
            dark={dark}
            styleOptions={placeWatermark ? watermarkOptions : { ...watermarkOptions, showWatermark: false }}
          />
        </div>
      </div>
    )}

    {previewTab === "compare" && (
      <div className={motion.panelSwitch}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <h2 className={styles.scoreTitle} data-frame-role="title"><span aria-hidden="true" />双模型正面 PK 对比</h2>
          </div>
        </div>
        {showWatermark && placeWatermark && (
          <div className={styles.chartWatermarkBody}><ChartSubBar styleOptions={watermarkOptions} /></div>
        )}
        {!sample && comparison.hasPicks && !comparison.canCompare && displayModels.length >= 2 && (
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
  </StylePreview.Provider>;
}
