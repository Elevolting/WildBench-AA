import { MatrixData } from "./matrix-data-table";
import { canvasRememberKey, FigureCanvasViewport } from "../../figure-canvas-viewport";
import { activeFigurePaper } from "../../../../shared/figure-frame";
import { FrameContent } from "../../figure-frame-content";
import { paints } from "../../../../shared/figure-style";
import { memo, type RefObject } from "react";
import { figureTypeStyle, frameData, framePaperStyle } from "../../figure-frame-render";
import paper from "../../figure-frame-layout.module.css";
import { ChartSubBar } from "../../score-chart";
import { MatrixArtworkContext } from "../../matrix-artwork";
import { matrixViews as MATRIX_TABS, type MatrixPresentation } from "../../matrix-presentation";
import { isMatrixEvaluationMeasure, type MatrixAppearance, type MatrixPosterSettings, type NewMatrixParticipant } from "../../matrix-store";
import { MatrixImageNotice } from "./matrix-image-notice";
import {FrozenGainChart} from "../gain-work-controls";
import { StylePreview } from "../../chart-library/chart-preview";
import { MatrixTablePreview, MatrixWeightedPreview } from "./studio-matrix-table-preview";
import type { MatrixPreviewProperties } from "./matrix-preview-context";
import { MatrixCanvasSelect, useMatrixCanvasSelection } from "./matrix-canvas-selection";
import { matrixTableColumns, matrixTableLegend } from "./matrix-table-emphasis";
import { MatrixBoxSource } from "./studio-matrix-box-source";
import { StudioIntervalMatrixView } from "./studio-interval-matrix-view";
import { MatrixNativeSource } from "./studio-matrix-native-source";
import { figureCardStyle, figureEdge, studioFigureDefaults } from "../../figure-paint";
import { repaintMatrix, type MatrixVisuals } from "./studio-matrix-visuals";
import { handoffMarkdownScope } from "./matrix-publication";
import { MatrixScorePanel } from "./matrix-score-panel";
import { MetricView } from "../../chart-library/metric-views";
import { MatrixAaRawStackView, MatrixBenchmarkGroupedView, MatrixRadarView, MatrixSlopeRankView } from "../../studio-matrix-extra-views";
import { MatrixMultiPanelPosterView } from "./studio-matrix-poster";
import { MatrixCoverageView, MatrixRankDistributionView } from "../../studio-matrix-coverage";
import { MatrixSensitivityView } from "../../studio-matrix-sensitivity";
import { StudioChartTabs } from "../../studio-tabs";
import { MatrixDumbbellView, MatrixStackedBreakdownView, MatrixWinRateMatrixView } from "../../studio-advanced-comparisons";
import { MatrixOverlayGainView } from "../../studio-overlay-views";
import { MatrixRowComparison } from "./studio-matrix-row-comparison";
import styles from "../../builder.module.css";
import motion from "../../motion.module.css";

function footerLabel({ presentation: { viewMode, cellStyle, figureStyle }, draft: { spec, columnIds }, publication }: MatrixVisuals): string {
  switch (viewMode) {
    case "table": {
      const { visible } = matrixTableColumns(spec.measures, columnIds, figureStyle?.frame);
      return matrixTableLegend(cellStyle, visible.map(index => spec.measures[index]), spec.kind);
    }
    case "coverage": return "已测 / 参评 · 仅统计可见对象的评测分数列";
    case "rank-distribution": return "按可见参评对象排名 · 同分并列";
    case "waterfall": return "按双方共同测量且权重大于零的基准计算贡献";
    case "weight-sensitivity": return "共同参评样本 · 模型排榜工作台";
    case "overlay-gain": return publication.combinationRoster ? "作者对照：同一配置的增强列 − 基础列；不代表已核实的组合增益或成员贡献。" : "增益 Δ = 增强分 − 基础分 · 百分比差值以百分点计";
    case "bench-group": return "按基准并列对比 · 模型排榜工作台";
    case "poster": return "各分面使用独立原始刻度 · 模型排榜工作台";
    case "dumbbell": return spec.measures.some(m => m.role === "uncertainty")
      ? "测量区间取自原表上下界 · 模型排榜工作台" : "每项基准独立刻度并标注极差 Δ · 模型排榜工作台";
    case "winrate": return "按非平局共同基准计算两两胜率 · 模型排榜工作台";
    case "stacked": return "按方向归一化与正权重汇总能力构成 · 模型排榜工作台";
    case "raw-stack": return "分项按原始值堆叠 · 模型排榜工作台";
    case "group": return "按模型分组对比 · 模型排榜工作台";
    case "radar": return "各指标按优劣方向归一化 · 模型排榜工作台";
    case "slope": return "各列独立排名 · 模型排榜工作台";
    case "delta": return "差值按优劣方向计算 · 模型排榜工作台";
    case "weighted-bar": return "按左侧基准权重实时汇总排名 · 模型排榜工作台";
  }
}

function authoredRows(visuals: MatrixVisuals) {
  const edited = new Set(visuals.presentation.figureStyle?.rowColors?.map(({ id }) => id));
  return visuals.publication.visibleIndices.map(index => edited.has(visuals.draft.rowIds?.[index] ?? ""));
}

function matrixMarkPaint(visuals: MatrixVisuals) {
  const { figureStyle, rowColors } = visuals.comparisonProps;
  const style = figureStyle ?? visuals.displayStyle;
  if (!style) return;
  const base = figureStyle?.background ?? studioFigureDefaults(visuals.presentation.theme).background;
  const shared = paints(style, "background") || paints(style, "palette");
  const rows = authoredRows(visuals);
  const active = rowColors.map((_, index) => shared || rows[index]);
  return { style, base, active };
}

function matrixEdges(visuals: MatrixVisuals) {
  const paint = matrixMarkPaint(visuals);
  if (!paint) return;
  return visuals.comparisonProps.rowColors.map((color, index) => paint.active[index]
    ? figureEdge(paint.style, color, paint.base) : undefined);
}

const MatrixComparisonChart = memo(function MatrixComparisonChart({ visuals }: { visuals: MatrixVisuals }) {
  const { comparisonProps, visibleParticipation, previewLabels } = visuals;
  switch (visuals.presentation.viewMode) {
    case "group": {
      return <MetricView spec={{ ...comparisonProps.spec, kind: "group" }} figureStyle={comparisonProps.figureStyle}
        dark={comparisonProps.figureStyle ? comparisonProps.dark : undefined}
        rowColors={comparisonProps.rowColors} authoredRows={authoredRows(visuals)} />;
    }
    case "dumbbell": return <MatrixDumbbellView {...comparisonProps} />;
    case "winrate": {
      const { spec } = comparisonProps;
      const comparable = spec.measures.some((measure, index) => isMatrixEvaluationMeasure(measure)
        && spec.rows.filter(row => row.values[index] != null).length >= 2);
      return comparable ? <MatrixWinRateMatrixView {...comparisonProps} rowLabels={previewLabels} />
        : <MatrixImageNotice>至少需要两个模型在同一评测指标上有分数，才能比较胜率。</MatrixImageNotice>;
    }
    case "coverage": return <MatrixCoverageView {...comparisonProps} rowLabels={previewLabels} participation={visibleParticipation} />;
    case "rank-distribution": return <MatrixRankDistributionView {...comparisonProps} rowLabels={previewLabels} participation={visibleParticipation} />;
    case "slope": return <MatrixSlopeRankView {...comparisonProps} outlines={matrixEdges(visuals)} rowLabels={previewLabels} participation={visibleParticipation} />;
    default: return null;
  }
});

interface PreviewActions {
  updatePresentation: (patch: Partial<MatrixPresentation>) => void;
  updateAppearance: (patch: Partial<MatrixAppearance>) => Promise<boolean>;
  savePosterSettings: (patch: Partial<MatrixPosterSettings>) => void;
  saveMetricParticipation: (metric: number, rows: readonly number[] | null) => Promise<boolean>;
  addMetricParticipant: (metric: number, participant: NewMatrixParticipant) => Promise<boolean>;
  updateCellValue: (metric: number, row: number, score: number | null) => Promise<boolean>;
}

export function StudioMatrixPreview({ visuals, previewRef, actions, library, work, properties }: {
  library?: string;
  work: string | null;
  visuals: MatrixVisuals;
  previewRef: RefObject<HTMLElement | null>;
  actions: PreviewActions;
  properties?:MatrixPreviewProperties;
}) {
  const remember = canvasRememberKey("matrix", library, work);
  const {canvasSelector,surface}=useMatrixCanvasSelection(properties);
  const { draft, presentation, publication, comparisonProps, hiddenCount } = visuals;
  const { spec, artwork } = draft;
  const { visibleIndices, publishedRows } = publication;
  const markdownScope = handoffMarkdownScope(draft, presentation);
  const { viewMode, theme } = presentation;
  const { updatePresentation } = actions;
  const frame = activeFigurePaper(presentation.figureStyle?.frame);
  if(draft.gainOrigin){
    // This is a dedicated gain work. Generic normalized/overlay views must not substitute a different comparison.
    const paint=figureCardStyle(comparisonProps.figureStyle);
    const page=<section id="studio-matrix-preview" ref={previewRef} tabIndex={-1} aria-label="组合增益原值预览"
      className={frame?`${styles.aaCard} ${paper.paper}`:styles.aaCard} {...frameData(frame)}
      data-theme={comparisonProps.dark?"dark":theme==="dark"?"aa":theme} style={frame?{...paint,...framePaperStyle(frame)}:paint}>
      <FrameContent frame={frame}><FrozenGainChart draft={draft} library={library} workId={work??undefined}/></FrameContent>
    </section>;
    return <div className={styles.studioPreviewPane}>{frame?<FigureCanvasViewport key={remember} rememberKey={remember} label="增益图画布">{page}</FigureCanvasViewport>:page}</div>;
  }
  if (draft.intervalTransfer) return <div className={styles.studioPreviewPane}>
    <section id="studio-matrix-preview" ref={previewRef} tabIndex={-1} aria-label="区间原值和原名次预览"
      className={styles.aaCard} data-theme={comparisonProps.dark ? "dark" : theme === "dark" ? "aa" : theme}
      style={figureCardStyle(comparisonProps.figureStyle)}>
      <StudioIntervalMatrixView draft={draft} />
    </section>
  </div>;
  if (spec.kind === "baseline" || spec.kind === "cumulative") return <div className={styles.studioPreviewPane}>
    <MatrixArtworkContext.Provider value={artwork}>
      <section id="studio-matrix-preview" ref={previewRef} tabIndex={-1} aria-label="原始观测预览"
        className={frame ? `${styles.aaCard} ${paper.paper}` : styles.aaCard}
        {...frameData(frame)} data-theme={comparisonProps.dark ? "dark" : theme === "dark" ? "aa" : theme}
        style={frame ? { ...figureCardStyle(comparisonProps.figureStyle), ...framePaperStyle(frame) } : figureCardStyle(comparisonProps.figureStyle)}>
        <MatrixPaperContents visuals={visuals} actions={actions} />
      </section>
    </MatrixArtworkContext.Provider>
  </div>;
  const tabs = (
    <StudioChartTabs label="矩阵图表类型" view={viewMode}>
      {MATRIX_TABS.map(([id, label]) => (
        <button key={id} type="button" role="tab" id={`studio-matrix-tab-${id === "weighted-bar" ? "weighted" : id}`}
          className={`${styles.tabBtn} ${motion.interactivePill}`} tabIndex={viewMode === id ? 0 : -1} aria-selected={viewMode === id} onClick={() => updatePresentation({ viewMode: id })}>{label}</button>
      ))}
    </StudioChartTabs>
  );
  const paint = figureCardStyle(comparisonProps.figureStyle);
  const card = (
    <section id="studio-matrix-preview" ref={previewRef} tabIndex={-1} aria-label="多基准对比表预览"
      {...surface}
      className={frame ? `${styles.aaCard} ${paper.paper}` : styles.aaCard}
      {...frameData(frame)} data-theme={comparisonProps.dark ? "dark" : theme === "dark" ? "aa" : theme}
      data-applied-figure={visuals.displayStyle?.version} data-figure-style={comparisonProps.figureStyle?.version}
      data-figure-channels={comparisonProps.figureStyle?.applied?.join(" ")}
      style={frame ? { ...paint, ...framePaperStyle(frame) } : paint}>
      <style>{`#studio-matrix-preview .recharts-tooltip-cursor { display: none; }`}</style>
      <MatrixPaperContents visuals={visuals} actions={actions} properties={properties} />
    </section>
  );

  return (
    <div className={styles.studioPreviewPane}>
      <MatrixScorePanel visuals={visuals}>
        <small id="studio-matrix-publication-count" className={styles.scoreCaption}>
          {markdownScope ? (markdownScope.issue ? `${markdownScope.label} ${markdownScope.issue}` : markdownScope.label) : <>CSV / Markdown · 发布 {publishedRows.length} 行 · 编辑稿 {spec.rows.length} 行
          {hiddenCount > 0 && ` · 隐藏 ${hiddenCount} 行`}
          {visibleIndices.length > publishedRows.length && ` · 未计分 ${visibleIndices.length - publishedRows.length} 行`}
          {viewMode === "weighted-bar" && (publication.completeOnly ? " · 仅完整计分行，按综合分降序" : " · 计分行按综合分降序")}
          {viewMode !== "table" && viewMode !== "weighted-bar" && ` · 全部可见行按${draft.sortByWeighted ? "综合分降序" : "录入顺序"}导出`}</>}
        </small>
        {publication.combinationRoster && <small className={styles.scoreCaption}>组合稿按各列参评名单计分：未参评不进入归一范围或综合分；原值仍保存在可编辑稿中。</small>}
        {draft.boxTransfer && <small className={styles.scoreCaption}>
          CSV / Markdown 仅为表格原值列；完整箱线来源及尾须定义请用可编辑矩阵 JSON。
        </small>}
        <MatrixCanvasSelect properties={properties} buttonRef={canvasSelector} />
      </MatrixScorePanel>
      <MatrixArtworkContext.Provider value={artwork}>
        {tabs}
        {frame ? <FigureCanvasViewport key={remember} rememberKey={remember} label="矩阵画布">
          {card}
        </FigureCanvasViewport> : card}
      </MatrixArtworkContext.Provider>
      <MatrixData visuals={visuals} />
    </div>
  );
}

// The inspector has no reference to any write action. Its visual tree is
// shared with the live chart; controls are omitted rather than only hidden.
const deny = async () => false;
const readOnly: PreviewActions = {
  updatePresentation: () => undefined, updateAppearance: deny, savePosterSettings: () => undefined,
  saveMetricParticipation: deny, addMetricParticipant: deny, updateCellValue: deny,
};

function MatrixPlot({ visuals, actions, properties }: { visuals: MatrixVisuals; actions?: PreviewActions; properties?:MatrixPreviewProperties }) {
  const sample = !actions;
  const { draft, presentation, publication, comparisonProps, gainPair, chartIssue, visibleIndexByRow,
    visibleParticipation, previewLabels } = visuals;
  const { spec, presetId, appearance: { posterSettings, overlayPair } } = draft;
  const { visibleIndices } = publication;
  const { viewMode } = presentation;
  const { updatePresentation, updateAppearance, savePosterSettings, saveMetricParticipation,
    addMetricParticipant, updateCellValue } = actions ?? readOnly;
  const selectedRadarRows = draft.appearance.radarRows ?? spec.rows.slice(0, 5).map((_, index) => index);
  const visibleRadarRows = viewMode !== "radar" ? [] : selectedRadarRows.flatMap(index => {
    const visibleIndex = visibleIndexByRow.get(index);
    return visibleIndex === undefined ? [] : [visibleIndex];
  });

  return <StylePreview.Provider value={sample}>
    {visibleIndices.length === 0 ? <div id={sample ? undefined : "studio-matrix-empty"} className={styles.chartBody}><p className={styles.empty}>暂无可见模型</p></div> : viewMode === "table" ? (
      <MatrixTablePreview visuals={visuals} sample={sample} properties={properties} />
    ) : viewMode === "weighted-bar" ? (
      <MatrixWeightedPreview visuals={visuals} sample={sample} />
    ) : (
      <div key={viewMode} id={!sample && viewMode === "group" ? "studio-matrix-model-group" : undefined}
        className={sample ? styles.chartBody : `${styles.chartBody} ${motion.panelSwitch}`}>
        {viewMode === "poster" && (
          <MatrixMultiPanelPosterView {...comparisonProps} columnIds={draft.columnIds} posterSettings={posterSettings} onPosterSettingsChange={savePosterSettings}
            participation={visibleParticipation} onMetricParticipationChange={saveMetricParticipation} overlayPair={overlayPair}
            onAddMetricParticipant={addMetricParticipant} onMetricScoreChange={(metric, row, score) => updateCellValue(metric, visibleIndices[row], score)} />
        )}
        {viewMode === "raw-stack" && chartIssue && <div id={sample ? undefined : "studio-matrix-raw-stack-incompatible"} role="status">
          <p>{chartIssue}</p>
          {!sample && spec.measures.some(m => m.role === "uncertainty") && <button type="button" id="studio-matrix-open-interval"
            className={styles.chipBtn} onClick={() => updatePresentation({ viewMode: "dumbbell" })}>查看区间图</button>}
        </div>}
        {viewMode === "radar" && <MatrixRadarView {...comparisonProps} rowLabels={previewLabels} selected={visibleRadarRows} edges={matrixEdges(visuals)}
          hiddenSelectionCount={selectedRadarRows.length - visibleRadarRows.length}
          onToggleRow={index => {
            const sourceIndex = visibleIndices[index];
            void updateAppearance({ radarRows: selectedRadarRows.includes(sourceIndex)
              ? selectedRadarRows.filter(row => row !== sourceIndex) : [...selectedRadarRows, sourceIndex] });
          }} />}
        {(viewMode === "waterfall" || viewMode === "delta") &&
          <MatrixRowComparison visuals={visuals} updateAppearance={updateAppearance} />}
        {viewMode === "weight-sensitivity" && <MatrixSensitivityView {...comparisonProps} rowLabels={previewLabels}
          participation={visibleParticipation} settings={presentation.sensitivity}
          onChange={sensitivity => updatePresentation({ sensitivity })} />}
        {viewMode === "raw-stack" && !chartIssue && <MatrixAaRawStackView {...comparisonProps} markPaint={matrixMarkPaint(visuals)}
          options={presentation} onOptionsChange={updatePresentation} />}
        {viewMode === "bench-group" && <MatrixBenchmarkGroupedView {...comparisonProps} rowLabels={previewLabels} participation={visibleParticipation} combinationRoster={publication.combinationRoster}
          options={presentation} onOptionsChange={updatePresentation} />}
        {viewMode === "stacked" && <MatrixStackedBreakdownView {...comparisonProps} weights={publication.effectiveWeights}
          options={presentation} onOptionsChange={updatePresentation} />}
        {viewMode === "overlay-gain" && <MatrixOverlayGainView key={presetId} {...comparisonProps}
          combinationRoster={publication.combinationRoster} rowLabels={previewLabels}
          options={presentation} onOptionsChange={updatePresentation}
          pair={gainPair} onPairChange={pair => updateAppearance({ overlayPair: pair })} />}
        <MatrixComparisonChart visuals={visuals} />
      </div>
    )}
  </StylePreview.Provider>;
}

function MatrixHeading({ visuals }: { visuals: MatrixVisuals }) {
  const { draft: { presetId, spec }, presentation: { showSubtitle, figureStyle, viewMode } } = visuals;
  const frame = activeFigurePaper(figureStyle?.frame);
  const titleType = viewMode === "table" ? figureTypeStyle(figureStyle?.frame?.tableType, "title") : undefined;
  const subtitle = showSubtitle && frame?.subtitle !== "hidden" && (!frame || spec.description);
  if (frame?.title === "hidden" && !subtitle) return null;
  return (
    <div key={presetId} className={`${styles.cardHeader} ${motion.gridSwitch}`}>
      <div className={styles.cardTitleGroup}>
        {frame?.title !== "hidden" && <h2 className={styles.scoreTitle} data-frame-role="title" style={titleType} data-figure-type={titleType ? "title" : undefined}><span aria-hidden="true" />{spec.title}</h2>}
        {subtitle && <p className={styles.scoreCaption} data-frame-role="subtitle">{spec.description}</p>}
      </div>
    </div>
  );
}

function MatrixLegend({ visuals, sample = false }: { visuals: MatrixVisuals; sample?: boolean }) {
  const { draft, presentation, comparisonProps, previewLabels } = visuals;
  const { paletteMode } = draft.appearance;
  const { viewMode } = presentation;
  const { protagonistIndex: visibleProtagonist, comparisonIndex: visibleComparison, rowColors: previewRowColors } = comparisonProps;
  return (paletteMode === "duo" || paletteMode === "protagonist-brand") && (viewMode === "table" || viewMode === "weighted-bar") &&
      (visibleProtagonist !== null || visibleComparison !== null) && (
      <ul id={sample ? undefined : "studio-matrix-highlight-legend"} aria-label="模型高亮图例" data-frame-role="legend" className={styles.legend} style={{ listStyle: "none" }}>
        {([
          [visibleProtagonist, "主模型"],
          [visibleComparison, "对照版本"],
        ] as const).map(([index, label]) => index !== null && (
          <li key={label}>
            <span aria-hidden="true" style={{ color: previewRowColors[index] }}>●</span> {label} · {previewLabels[index]}
          </li>
        ))}
      </ul>
    );
}

function MatrixPaperContents({ visuals, actions, referenceWidth, properties }: { visuals: MatrixVisuals; actions?: PreviewActions; referenceWidth?: number; properties?:MatrixPreviewProperties }) {
  const { draft: { spec }, presentation: { figureStyle, footerMode } } = visuals;
  const frame = activeFigurePaper(figureStyle?.frame);
  const nativeRaw = spec.kind === "baseline" || spec.kind === "cumulative";
  const order = nativeRaw ? "排序：按原始录入顺序；— 为缺测，非综合排名。" : visuals.presentation.viewMode === "table"
    ? (visuals.draft.sortByWeighted ? "排序：按加权综合分从高到低；并列分值同等，— 为缺测。" : "排序：按原始录入顺序；— 为缺测。") : null;
  const source = footerMode !== "hidden" && frame?.source !== "hidden" && (
    <div className={styles.cardFooter} data-frame-role="source" data-export-exclude={footerMode === "export-hide" ? "true" : undefined}>
      <span>来源：{spec.source}</span>
      <span>{nativeRaw ? matrixTableLegend(visuals.presentation.cellStyle, spec.measures, spec.kind) : footerLabel(visuals)}</span>
      {order && <span data-frame-role="sort">{order}</span>}
    </div>
  );
  const mark = frame && frame.watermark !== "hidden" && <ChartSubBar styleOptions={{ showWatermark: true }} />;
  const plot = nativeRaw ? <MatrixTablePreview visuals={visuals} /> : <MatrixPlot visuals={visuals} actions={actions} properties={properties} />;
  return <FrameContent frame={frame} referenceWidth={referenceWidth}>
    {frame?.source === "top" && source}
    <MatrixHeading visuals={visuals} />
    {visuals.draft.privateHandoff&&<p style={{overflowWrap:"anywhere"}}>私有交接作者档案 · 当前为新库独立副本；包内核对不代表已连接原库或独立实测。</p>}
    <MatrixBoxSource transfer={visuals.draft.boxTransfer} spec={spec} columnIds={visuals.draft.columnIds} />
    <MatrixNativeSource spec={spec} />
    {frame?.watermark === "top" && mark}
    {frame?.legend !== "bottom" && frame?.legend !== "hidden" && <MatrixLegend visuals={visuals} sample={!actions} />}
    {frame ? <div className={paper.body}>{plot}</div> : plot}
    {frame?.legend === "bottom" && <MatrixLegend visuals={visuals} sample={!actions} />}
    {frame?.watermark === "bottom" && mark}
    {frame?.source !== "top" && source}
  </FrameContent>;
}

export function MatrixFigurePreview({ source, style, placement, referenceWidth }: {
  source: MatrixVisuals; style?: MatrixPresentation["figureStyle"]; placement?: boolean; referenceWidth?: number;
}) {
  const visuals = repaintMatrix(source, style);
  const { theme, viewMode } = visuals.presentation;
  if(visuals.draft.gainOrigin)return <div className={styles.aaCard} data-theme={visuals.comparisonProps.dark?"dark":theme==="dark"?"aa":theme}
    style={figureCardStyle(visuals.comparisonProps.figureStyle)}><FrozenGainChart draft={visuals.draft} sample/></div>;
  if (visuals.draft.intervalTransfer) return <div className={styles.aaCard}
    data-theme={visuals.comparisonProps.dark ? "dark" : theme === "dark" ? "aa" : theme}
    style={figureCardStyle(visuals.comparisonProps.figureStyle)}>
    <StudioIntervalMatrixView draft={visuals.draft} />
  </div>;
  const frame = placement ? activeFigurePaper(visuals.presentation.figureStyle?.frame) : undefined;
  if (frame) return <MatrixArtworkContext.Provider value={visuals.draft.artwork}>
    <section className={`${styles.aaCard} ${paper.paper}`} {...frameData(frame)}
      data-theme={visuals.comparisonProps.dark ? "dark" : theme === "dark" ? "aa" : theme}
      style={{ ...figureCardStyle(visuals.comparisonProps.figureStyle), ...framePaperStyle(frame) }}>
      <MatrixPaperContents visuals={visuals} referenceWidth={referenceWidth} />
    </section>
  </MatrixArtworkContext.Provider>;
  return <MatrixArtworkContext.Provider value={visuals.draft.artwork}>
    <div className={styles.aaCard} data-figure-thumbnail={viewMode === "table" || viewMode === "weighted-bar" ? viewMode : undefined} data-theme={visuals.comparisonProps.dark ? "dark" : theme === "dark" ? "aa" : theme}
      data-applied-figure={visuals.displayStyle?.version} data-figure-style={visuals.comparisonProps.figureStyle?.version} data-figure-channels={visuals.comparisonProps.figureStyle?.applied?.join(" ")} style={figureCardStyle(visuals.comparisonProps.figureStyle)}>
      <MatrixHeading visuals={visuals} />
      <MatrixBoxSource transfer={visuals.draft.boxTransfer} spec={visuals.draft.spec} columnIds={visuals.draft.columnIds} />
      <MatrixNativeSource spec={visuals.draft.spec} />
      {visuals.presentation.figureStyle?.frame?.legend !== "hidden" && <MatrixLegend visuals={visuals} sample />}
      {visuals.draft.spec.kind === "baseline" || visuals.draft.spec.kind === "cumulative" ? <MatrixTablePreview visuals={visuals} sample /> : <MatrixPlot visuals={visuals} />}
    </div>
  </MatrixArtworkContext.Provider>;
}
