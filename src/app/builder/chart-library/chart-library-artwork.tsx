"use client";

import { useContext, useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { ArrowUpRight } from "lucide-react";
import { activeFigurePaper } from "../../../shared/figure-frame";
import { acceptsLinearXDisplay, acceptsLinearYDisplay } from "../../../shared/charts/chart-axis-display";
import { supportsModelSelection } from "../../../shared/charts/chart-definitions";
import { paints, paintValue, resolveFigure, withFigureFrame } from "../../../shared/figure-style";
import { chartArtwork, chartBackground, chartDefaults, chartPaintScope, chartPalette, liveSeries } from "./chart-surface";
import { FrameContent } from "../figure-frame-content";
import { figureTableTitleProps, frameData, framePaint, framePaperStyle } from "../figure-frame-render";
import { figureCardStyle, figureDark } from "../figure-paint";
import { ChartSubBar } from "../chart-sub-bar";
import { CorrelationView, CumulativeView } from "./sample-statistics-views";
import { BenchmarkEditionView } from "./benchmark-edition-view";
import { BaselineView, PairedView, QuarterView } from "./comparison-views";
import { PersonalityView } from "./personality-views";
import { BandLineView } from "./band-line-view";
import { AreaBubbleView } from "./area-bubble-view";
import { BulletView } from "./bullet-view";
import { HistogramView } from "./histogram-view";
import { BoxView, IntervalView } from "./interval-views";
import { FrameLegend, FrameTable, FrameTableFreezePreview, FrameTableResizePreview, TightPaperControls, useStylePreview } from "./chart-preview";
import { chartStyleMode, metricKey } from "./metric-paint";
import { MetricView, type MetricAppearance } from "./metric-views";
import { ModelSelection } from "./model-selection";
import { PaperToolBoundary, PaperTool } from "./paper-controls";
import { separatesCumulativeControls } from "../../../shared/charts/cumulative-paper";
import { TernaryView } from "./ternary-view";
import { xyGroups, XYView } from "./xy-view";
import type { ChartAppearance } from "../../../shared/charts/chart-document";
import type { ChartSpec } from "../../../shared/charts/chart-spec";
import styles from "./library.module.css";
import builderStyles from "../builder.module.css";
import motion from "../motion.module.css";
import paper from "../figure-frame-layout.module.css";

// Do not edit the template bytes or overwrite a user-edited description.
// Adapt only the sample captions that explicitly describe the original paint.
const templatePaintHints = new Map([
  ["cost-stack", ["柱色识别厂商", "柱色表示模型"]],
  ["performance-history", ["每条线沿用模型厂商色", "每条线对应一个模型"]],
  ["threshold-history", ["采用 AA Progress Index 门槛及对应颜色", "对应不同的 AA Progress Index 门槛"]],
  ["release-variants", ["实线连接同一发布的推理档位", "同色线连接同一发布的推理档位"]],
  ["paired-versions", ["同一模型用同一厂商色", "同一厂商使用相同色位"]],
]);

export function changesLine(style?: ChartAppearance["figureStyle"]) {
  return paints(style, "lineStyle") || !!style?.series?.some(item => item.lineStyle);
}

export function chartCaption(spec: ChartSpec, builtInId: string | undefined) {
  const hint = builtInId && templatePaintHints.get(builtInId);
  return hint ? spec.description.replace(hint[0], hint[1]) : spec.description;
}

/** The chart library and Studio work center render the same authored
 * appearance. The projected values below must never be saved as the work. */
export function chartDrawing(spec: ChartSpec, appearance: ChartAppearance) {
  const { theme: cardTheme, labelPosition, figureStyle } = appearance;
  const defaults = chartDefaults(appearance, spec.kind);
  const xy = "points" in spec && spec.kind !== "quarter" ? spec : undefined;
  const radar = spec.kind === "radar" ? spec : undefined;
  const groups = xy && xyGroups(xy).entries;
  const roster = groups?.map(item => item.label) ?? radar?.rows.map(row => metricKey(row));
  const visible = liveSeries(figureStyle, roster);
  // A renamed series can hide the last local color. That must not hide the paper as well.
  const projected = framePaint(visible ?? withFigureFrame(undefined, figureStyle?.frame), figureStyle?.frame);
  const whole = resolveFigure(chartPaintScope(spec.kind, projected), defaults);
  const customSkin = paints(whole, "background");
  // Only when the column itself represents a benchmark can its color be
  // assigned by benchmark. Rotating the axes restores model color controls.
  const byMeasure = spec.kind === "group" && appearance.groupAxis !== "benchmark" && appearance.groupColor === "benchmark";
  const customMarks = chartPalette(spec.kind, projected);
  const position = paintValue(whole, "labelPosition") ?? labelPosition;
  const dark = figureDark(whole, cardTheme === "dark");
  const mode = chartStyleMode(spec.kind);
  const customPalette = !paints(whole, "palette") && projected?.series?.some(entry => entry.color) ? "单系列覆盖" : mode === "heatmap" ? "自定色阶" : mode === "ink" ? "自定强调色" :
    mode === "correlation" ? "自定正负色" : "自定色板";
  const theme = customSkin ? dark ? "dark" : "aa" : cardTheme;
  return { spec, appearance, defaults, xy, radar, groups, roster, projected, whole, customSkin, customMarks,
    position, dark, mode, customPalette, theme, byMeasure } as const;
}

type ChartViewProps = MetricAppearance & { spec: ChartSpec; onWeightsChange: (weights: number[]) => void; onSelect: (indices: number[]) => void; selectionVisible: boolean; authorProof?: boolean; authoredPlotGeometry?: boolean; protectedIntervalView?: boolean };

export function ChartView(props: ChartViewProps) {
  return <FrameLegend.Provider value={props.library?.settings.figureStyle?.frame?.legend ?? "auto"}>
    <ChartArtwork {...props} />
  </FrameLegend.Provider>;
}

type ChartSheetProps = Omit<ComponentProps<typeof ChartPaper>, "children" | "spec" | "frame"> &
  Partial<Pick<ChartViewProps, "onSelect" | "onWeightsChange" | "onGalleryColumnActivate" | "selectionVisible" |
    "authorProof" | "authoredPlotGeometry" | "protectedIntervalView">> & {
    update?: (patch: Partial<ChartAppearance>) => void;
  };

const readOnly = () => {};

/** One projection drives the live editor, style and frame proofs, and pinned batch output. */
export function ChartSheet({ drawing, update, onSelect, onWeightsChange, selectionVisible,
    onGalleryColumnActivate, authorProof, authoredPlotGeometry, protectedIntervalView, ...paper }: ChartSheetProps) {
  const { spec, appearance, projected, dark, position } = drawing;
  return <ChartPaper {...paper} spec={spec} drawing={drawing} frame={paper.place === "style" ? undefined : appearance.figureStyle?.frame}>
    <ChartView spec={spec} library={{ settings: { ...appearance, figureStyle: projected }, update: update ?? readOnly }}
      paletteMode={appearance.paletteMode} labelPosition={position} dark={dark} selectionVisible={!!selectionVisible}
      onSelect={onSelect ?? readOnly} onWeightsChange={onWeightsChange ?? readOnly} onGalleryColumnActivate={onGalleryColumnActivate}
      authorProof={authorProof} authoredPlotGeometry={authoredPlotGeometry} protectedIntervalView={protectedIntervalView} />
  </ChartPaper>;
}

function ChartArtwork({ spec, onWeightsChange, onSelect, selectionVisible, authorProof, authoredPlotGeometry, protectedIntervalView, ...appearance }: ChartViewProps) {
  const sample = useStylePreview();
  const style = chartArtwork(spec.kind, appearance.library?.settings);
  const selection = selectionVisible && supportsModelSelection(spec) &&
    <PaperTool name="selection"><ModelSelection spec={spec} onSelect={onSelect} /></PaperTool>;
  if (spec.kind === "ternary") return <>{selection}<TernaryView spec={spec} style={style} /></>;
  if (spec.kind === "cumulative") return <>{selection}<CumulativeView spec={spec} style={style} /></>;
  if (spec.kind === "rank-correlation") return <>{selection}<CorrelationView spec={spec} style={style} /></>;
  if (spec.kind === "benchmark-editions") return <BenchmarkEditionView spec={spec} figureStyle={style} paletteMode={appearance.paletteMode} dark={!!appearance.dark} />;
  if (spec.kind === "quarter") return <QuarterView spec={spec} style={style} />;
  if (spec.kind === "paired") return <PairedView spec={spec} style={style} />;
  if (spec.kind === "baseline") return <BaselineView spec={spec} style={style} />;
  if (spec.kind === "heatmap" || spec.kind === "personality-tree" || spec.kind === "personality-ranking" || spec.kind === "fingerprint" || spec.kind === "trait-elo") {
    return <PersonalityView spec={spec} style={style} onWeightsChange={onWeightsChange} weightsDisabled={!selectionVisible} />;
  }
  if ("points" in spec && !spec.points.length) {
    return <p className={styles.empty}>{spec.kind === "calibration" ? "当前观测中没有达到 20 个有效回答的分箱。" : "当前观测中没有达到所设能力门槛的对象。"}</p>;
  }
  if (spec.kind === "band-line") return <BandLineView spec={spec} style={style} />;
  if (spec.kind === "area-bubble") return <AreaBubbleView spec={spec} style={style} />;
  if (spec.kind === "bullet") return <BulletView spec={spec} style={style} />;
  if (spec.kind === "histogram") return <HistogramView spec={spec} style={style} />;
  if (spec.kind === "box") return <BoxView spec={spec} style={style} registeredUnits={appearance.library?.settings.showRegisteredAxisUnits}
    surface={appearance.library && chartBackground(appearance.library.settings)} />;
  if (spec.kind === "interval") return <IntervalView spec={spec} style={style} registeredUnits={appearance.library?.settings.showRegisteredAxisUnits}
    protectedInterval={protectedIntervalView} />;
  if ("points" in spec) return <XYView spec={spec} figureStyle={style} registeredUnits={appearance.library?.settings.showRegisteredAxisUnits} xDisplay={acceptsLinearXDisplay(spec) ? appearance.library?.settings.xDisplay : undefined} xTickDecimals={acceptsLinearXDisplay(spec) ? appearance.library?.settings.xTickDecimals : undefined} yDisplay={acceptsLinearYDisplay(spec) ? appearance.library?.settings.yDisplay : undefined} yTickDecimals={acceptsLinearYDisplay(spec) ? appearance.library?.settings.yTickDecimals : undefined} sample={sample} authorProof={authorProof} authoredPlotGeometry={authoredPlotGeometry} pointLabelOffsets={appearance.library?.settings.pointLabelOffsets} annotations={appearance.library?.settings.annotations} />;
  const library = appearance.library;
  const view = library && style !== library.settings.figureStyle ?
    { ...library, settings: { ...library.settings, figureStyle: style } } : library;
  return <>{selection}<MetricView {...appearance} library={view} spec={spec} selection={spec.selection} sample={sample} /></>;
}

/** Match the normal chart card's displayed provenance in Work Center.
 * This is the chart's existing caption, not a lookup of private measurements
 * or a change to the separate public snapshot/export boundary. */
export function ChartSourceNote({ spec, gallery = false, inert = false }: { spec: ChartSpec; gallery?: boolean; inert?: boolean }) {
  const Foot = gallery ? "footer" : "div";
  return <Foot inert={inert} className={styles.source} data-frame-role="source">
    <span>{spec.source}
      {"measures" in spec && spec.kind !== "benchmark-editions" && spec.valuesEdited &&
        <> · <strong id={gallery ? "library-values-edited" : undefined}>数据已编辑</strong></>}
    </span>
    {spec.referenceUrl !== "#" && <a href={spec.referenceUrl} target="_blank" rel="noreferrer">参考图表 <ArrowUpRight size={12} /></a>}
  </Foot>;
}

interface InlineChartTitle {
  value?: string;
  start: () => void;
  change: (text: string) => void;
  save: () => void;
  cancel: () => void;
  available: boolean;
}

/** The gallery, inspector and Studio share the paper. Workspace tools live outside its theme. */
export function ChartPaper({ spec, drawing, frame: documentFrame, place, children, cardRef, locked, pending, origin, referenceWidth, builtInId, rangeControlHost, plotResizePreview, inlineTitle, inlineTitleTrigger }: {
  spec: ChartSpec;
  drawing: ReturnType<typeof chartDrawing>;
  frame: NonNullable<ChartAppearance["figureStyle"]>["frame"];
  place: "gallery" | "studio" | "sample" | "style";
  children: ReactNode;
  cardRef?: Ref<HTMLElement>;
  locked?: boolean;
  pending?: boolean;
  origin?: string;
  referenceWidth?: number;
  rangeControlHost?: HTMLDivElement | null;
  /** Only the figure dialog can add a local, non-exporting plot control. */
  plotResizePreview?: boolean;
  builtInId?: string;
  inlineTitle?: InlineChartTitle;
  inlineTitleTrigger?: Ref<HTMLButtonElement>;
}) {
  const { whole, theme, customMarks, projected } = drawing;
  const readingPreview = useContext(FrameTableFreezePreview);
  const sizingPreview = Boolean(useContext(FrameTableResizePreview));
  const frame = place === "sample" && (readingPreview || sizingPreview) ? undefined : activeFigurePaper(documentFrame);
  const gallery = place === "gallery";
  const separateTools = separatesCumulativeControls(spec, frame) ||
    (gallery && frame && spec.kind !== "cumulative" && rangeControlHost !== undefined);
  const sample = place === "sample" || place === "style";
  const tightGallery = Boolean(frame?.trimExtraPaper && (gallery || sample));
  const [tightControls, setTightControls] = useState<HTMLDivElement | null>(null);
  const titleType = figureTableTitleProps(spec.kind === "matrix" ? documentFrame?.tableType : undefined);
  const useTitle = frame?.title !== "hidden";
  const useCaption = frame?.subtitle !== "hidden" && !!spec.description;
  const titleId = !useTitle || sample ? undefined : gallery ? "library-chart-title" : "work-chart-title";
  // The host dialogs also have header/footer rules. Keep these slots plain in
  // the two nested previews so dialog-specific backgrounds cannot affect PNG.
  const Head = gallery ? "header" : "div";
  const watermark = frame && <ChartSubBar styleOptions={{ showWatermark: true }} />;
  const source = <ChartSourceNote spec={spec} gallery={gallery} inert={locked || sample} />;
  const artwork = <section id={place === "studio" ? "work-chart" : undefined} ref={cardRef} inert={sample && !readingPreview && !sizingPreview && !plotResizePreview}
    className={`${styles.card} ${builderStyles.aaCard}${place === "style" ? " " + styles.styleSample : ""}${frame ? " " + paper.paper : ""}`} data-theme={theme}
    {...frameData(frame)} data-figure-style={whole?.version} data-figure-channels={whole?.applied?.join(" ")}
    style={frame ? { ...figureCardStyle(whole), ...framePaperStyle(frame) } : figureCardStyle(whole)}
    aria-label={titleId ? undefined : spec.title} aria-labelledby={titleId} data-chart-kind={spec.kind}>
    <FrameContent frame={frame} referenceWidth={referenceWidth} naturalPlotPreview={plotResizePreview && frame?.ratio === "auto" && !frame.trimExtraPaper}>
    {frame?.watermark === "top" && watermark}
    {(useTitle || useCaption) && <Head className={styles.cardHead}>
      <div inert={locked}>
        {useTitle && <>
          {(separateTools || inlineTitle?.value === undefined) && <h2 data-frame-role="title" id={titleId} {...titleType} onDoubleClick={inlineTitle?.available ? inlineTitle.start : undefined}>
            <span aria-hidden="true" />{spec.title.includes("\n") ? <b className={styles.authoredTitleBreaks}>{spec.title}</b> : spec.title}</h2>}
          <PaperTool name="title">{inlineTitle?.value !== undefined ? <div className={styles.inlineTitleForm} data-export-exclude="true">
          <h2 id={separateTools ? undefined : titleId} className={styles.inlineTitleLabel}>更改图表标题</h2>
          <textarea id={gallery ? "library-title-draft" : undefined} autoFocus rows={2} aria-label="更改图表标题" maxLength={100} value={inlineTitle.value}
            onChange={event=>inlineTitle.change(event.target.value)}
            onKeyDown={event=>{
              if (event.nativeEvent.isComposing || event.keyCode===229 || (event.key!=="Enter" && event.key!=="Escape") ||
                  (event.key==="Enter" && event.shiftKey)) return;
              event.preventDefault();event.stopPropagation();
              if (event.key==="Escape") inlineTitle.cancel();
              else if (!event.repeat) inlineTitle.save();
            }} />
          <small className={styles.inlineTitleHint}>Shift + Enter 换行。保存前不改原图。</small>
          <button type="button" onClick={inlineTitle.cancel}>取消</button>
          <button type="button" onClick={inlineTitle.save} disabled={!inlineTitle.value.trim()}>保存标题</button>
        </div> :
            inlineTitle && <button id={gallery ? "library-title-quick-edit" : undefined} ref={inlineTitleTrigger}
              data-export-exclude="true" type="button" className={builderStyles.iconBtn}
            onClick={inlineTitle.start} disabled={!inlineTitle.available}>改标题</button>}</PaperTool>
        </>}
        {useCaption && <p data-frame-role="subtitle">{customMarks || (spec.kind === "linked" && changesLine(projected))
          ? chartCaption(spec, builtInId) : spec.description}</p>}
      </div>
    </Head>}
    {frame?.source === "top" && source}
    <div className={`${styles.cardBody}${gallery ? " " + motion.panelSwitch : ""}${frame ? " " + paper.body : ""}`}
      key={origin} id={gallery ? "library-chart-body" : undefined} inert={locked || pending}>
      <FrameTable.Provider value={documentFrame}>{children}</FrameTable.Provider>
    </div>
    {place !== "style" && (!frame || frame.source === "bottom") && source}
    {frame?.watermark === "bottom" && watermark}
    </FrameContent>
  </section>;
  const framedArtwork = tightGallery ? <TightPaperControls.Provider value={sample ? null : rangeControlHost === undefined ? tightControls : rangeControlHost}>
    {artwork}
    {!sample && rangeControlHost === undefined && <div ref={setTightControls} data-export-exclude="true"
      className={styles.tightPaperControls} inert={locked || pending} />}
  </TightPaperControls.Provider> : artwork;
  return separateTools ? <PaperToolBoundary proof={sample} external={gallery ? rangeControlHost : undefined}
    locked={locked} pending={pending}>{framedArtwork}</PaperToolBoundary> : framedArtwork;
}

