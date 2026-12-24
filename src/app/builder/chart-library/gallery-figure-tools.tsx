import { LinearYDisplayControl } from "./linear-y-display-control";
import { ChartAnnotationPanel } from "./chart-annotation-panel";
import { annotationAxes } from "../../../shared/charts/author-annotations";
import { PointLabelPlacementControl } from "./point-label-placement-control";
import { pointLabelSource } from "../../../shared/charts/point-label-offsets";
import { acceptsLinearXDisplay, acceptsLinearYDisplay } from "../../../shared/charts/chart-axis-display";
import { readFigureAspectGeometry, readFigureViewport } from "../figure-frame-content";
import { figureRankColumnKey, galleryFigureTableRowKey } from "../../../shared/figure-frame";
import { type RefObject, type ComponentProps } from "react";
import { withFigureFrame } from "../../../shared/figure-style";
import { FigureFrameEditor } from "../figure-frame-editor";
import { FigureStyleEditor } from "../figure-style-editor";
import { type ChartAppearance } from "../../../shared/charts/chart-document";
import { type LibraryCard } from "./chart-library-session";
import { styleKey } from "./figure-field";
import type { ChartSpec } from "../../../shared/charts/chart-spec";
import { StylePreview, useChartChoices } from "./chart-preview";
import { galleryStyleSlots } from "./metric-paint";
import { resolveModelColorList } from "../color-palette";
import { chartDrawing, ChartSheet } from "./chart-library-artwork";
import type { joinedCharts } from "./joined-charts";

// A matching data-frame-role by itself does not make a legend movable.
// These views consume the legend position and render distinct top/bottom slots.
const movableGalleryLegendKinds = new Set<ChartSpec["kind"]>([
  "category", "group", "stack", "share", "radar", "paired", "quarter", "heatmap",
  "scatter", "frontier", "linked", "line", "step", "calibration",
]);

type FigureToolsProps = {
  drawing: ReturnType<typeof chartDrawing>;
  current: LibraryCard;
  library?: string;
  shared?: ReturnType<typeof joinedCharts>;
  card: RefObject<HTMLElement | null>;
  choices: ReturnType<typeof useChartChoices>;
  builtInId?: string;
  disabled: boolean;
  updateAppearance: (patch: Partial<ChartAppearance>) => void;
  applyFigure: ComponentProps<typeof FigureStyleEditor>["onApply"];
};

export function GalleryFigureTools({ drawing, current, library, shared, card, choices, builtInId,
    disabled, updateAppearance, applyFigure }: FigureToolsProps) {
  const work = shared?.read();
  const { spec, xy, mode, defaults, radar, groups, byMeasure, dark, appearance } = drawing;
  const { figureStyle, paletteMode } = appearance;
  const frame = figureStyle?.frame;
  // Model paint also depends on the live provider library, not just the spec.
  const colors = radar && resolveModelColorList(radar.rows, paletteMode, {}, {}, [], dark);
  const series = galleryStyleSlots(spec, groups, colors, byMeasure, choices.values);
  const labelledPoints = pointLabelSource(spec);
  const noteAxes = annotationAxes(spec);
  const line = spec.kind === "line" || spec.kind === "step";
  return <>
    {noteAxes && <ChartAnnotationPanel key={JSON.stringify([library,current.id,noteAxes.x.unit,noteAxes.y.unit,noteAxes.x.scale,noteAxes.y.scale,noteAxes.x.format,noteAxes.y.format])}
      axes={noteAxes} value={current.appearance.annotations} blocked={disabled}
      onApply={annotations => updateAppearance({ annotations })} />}
    {labelledPoints?.length ? <PointLabelPlacementControl
      key={JSON.stringify([library, current.id])} points={labelledPoints}
      value={current.appearance.pointLabelOffsets} disabled={disabled}
      commit={pointLabelOffsets => updateAppearance({ pointLabelOffsets })} /> : null}
    {xy && acceptsLinearXDisplay(spec) && <LinearYDisplayControl axis="x"
      key={JSON.stringify(["x", current.id, work?.base?.version, library, current.appearance.xDisplay, current.appearance.xTickDecimals])}
      value={current.appearance.xDisplay} tickDecimals={current.appearance.xTickDecimals} samples={xy.points.map(point => point.x)} unit={xy.x.unit ?? xy.x.label}
      disabled={disabled} apply={xDisplay => updateAppearance({ xDisplay })}
      applyTickDecimals={xTickDecimals => updateAppearance({ xTickDecimals })} />}
    {xy && acceptsLinearYDisplay(spec) && <LinearYDisplayControl key={JSON.stringify([current.id, work?.base?.version, library, current.appearance.yDisplay, current.appearance.yTickDecimals])}
      value={current.appearance.yDisplay} tickDecimals={current.appearance.yTickDecimals} samples={xy.points.map(point => point.y)} unit={xy.y.unit ?? xy.y.label}
      disabled={disabled} apply={yDisplay => updateAppearance({ yDisplay })}
      applyTickDecimals={yTickDecimals => updateAppearance({ yTickDecimals })} />}

    <FigureFrameEditor sourcePlacement watermarkPlacement legendPlacement={movableGalleryLegendKinds.has(spec.kind)} plotResize={line && spec.points.length > 0} tableRows={spec.kind === "matrix" ? spec.rows.map(row => ({
        key: galleryFigureTableRowKey(row), label: row.name + " · " + row.provider,
      })) : undefined} rankMeasures={spec.kind === "matrix" ? spec.measures.map(m => ({ key: figureRankColumnKey(m), label: m.label, unit: m.unit, numeric: m.format !== "date" })) : undefined} owner={current.id} libraryId={library} value={frame}
      revision={work?.base?.version} disabled={disabled}
      slotExportHead={!choices.mismatch && library && work?.base?.version && work.base.id === current.id ? {
        library: library, kind: "chart", id: work.base.id, version: work.base.version,
      } : undefined} readAppliedSlotCard={() => shared?.read() === work && !choices.mismatch ? card.current : null}
      readAspectInk={() => readFigureAspectGeometry(card.current)} readAspectViewport={() => readFigureViewport(card.current)}
      renderPreview={(sheet, _paperPreview, referenceWidth, savedSlotProof, naturalPlotPreview) => {
        const sample = chartDrawing(spec, { ...appearance, figureStyle: withFigureFrame(figureStyle, sheet) });
        return <StylePreview.Provider value={true}>
          <ChartSheet drawing={sample} place="sample" referenceWidth={referenceWidth} builtInId={builtInId}
            plotResizePreview={line && (sheet.ratio !== "auto" || sheet.trimExtraPaper || naturalPlotPreview)}
            authorProof={savedSlotProof} authoredPlotGeometry={line && sheet.ratio === "auto" && !sheet.trimExtraPaper} />
        </StylePreview.Provider>;
      }}
      onApply={value => {
        const next = withFigureFrame(figureStyle, value);
        if (styleKey(next) === styleKey(figureStyle)) return;
        if (applyFigure(next) === false) throw new Error("作品或待稿已变化，请核对后再应用外框。");
      }} />
    <FigureStyleEditor workKey={current.id} workTitle={spec.title} libraryId={library} value={figureStyle}
      revision={work?.base?.version} confirmedUndo={work?.confirmedUndo}
      mode={mode} series={series} defaults={defaults}
      disabled={disabled}
      renderPreview={draft => {
        const next = withFigureFrame(draft, frame);
        const sample = chartDrawing(spec, { ...appearance, figureStyle: next });
        return <StylePreview.Provider value={true}>
          <ChartSheet drawing={sample} place="style" builtInId={builtInId} />
        </StylePreview.Provider>;
      }}
      onApply={applyFigure} />
  </>;
}
