import { participantLabelScope } from "../../../../shared/participant-display";
import { paints, paintValue, type FigureStyle } from "../../../../shared/figure-style";
import { figureRows, rankingPaint } from "../../figure-paint";
import { useCallback, useMemo, useState } from "react";
import { rankingThemes } from "../../../../shared/ranking-presentation";
import { resolveModelColor } from "../../color-palette";
import { useModelColors } from "../../model-colors";
import { rankingColorSource, rankingProviderColors } from "../../_leaderboards/ranking-artwork";
import { rankingChartData, costPlotCount } from "../../_leaderboards/ranking-chart-data";
import { serviceLabel } from "../../../../shared/ranking-query";
import { formatScore, knownCostModels } from "../../model-ranking";
import { collectCustomEfforts } from "../../../../shared/catalog/model-label";
import { publicationSource, selectRankingPublication } from "../../ranking-publication";
import { useRankingQuery } from "../../ranking-browser-state";
import { studioComparison } from "../../_leaderboards/ranking-comparison";
import { multiModelSelection } from "../../_leaderboards/multi-model-selection";
import { currentExample, datedSubtitleWithoutPrintedSource } from "../../../../shared/catalog/ranking-snapshot-data";
import { formatStudioSubtitle } from "../../studio-subtitle";
import type { StudioRankingEditor } from "./studio-ranking-editor";
import type { RankingAppearance } from "./use-ranking-appearance";

export function useStudioPublication(editor: StudioRankingEditor, appearance: RankingAppearance) {
  const { activeBoard, dataset } = editor;
  const { presentation, patch: style, watermarkPosition, generationArrow } = appearance;
  const { topN, theme, figureStyle, paletteMode, showWatermark, watermarkText, xScaleMode, labelPreference, referenceLabel, highlightIds } = presentation;
  const rankingQuery = useRankingQuery();
  const studioPreview = appearance.preview;
  const previewTab = studioPreview?.view ?? "index";
  // A strip inspection is a transient view choice. Keep the modal in sync
  // with that row, never with another work or library of the same name.
  const scope = JSON.stringify([editor.numberScope()?.library, activeBoard.id, previewTab]);
  const [stripChoice, setStripChoice] = useState<{ scope: string; key: string }>();
  const chooseStrip = useCallback((key: string) => setStripChoice({ scope, key }), [scope]);
  const strip = { key: stripChoice?.scope === scope ? stripChoice.key : null, select: chooseStrip };
  const scoreSuffix = studioPreview?.scoreSuffix ?? "";
  const preserveOrder = dataset.displayOrder === "manual";
  const sortDirection = dataset.sortDirection ?? "desc";
  const watermarkOptions = { showWatermark, watermarkText, watermarkPosition };
  const { customColors, artwork } = activeBoard;

  const colorSource = useModelColors();
  const modelColorsError = colorSource.error;
  const customEfforts = useMemo(() => collectCustomEfforts(dataset.models), [dataset.models]);
  const { coloredRows, visibleRows, displayModels, paintSelection } = useMemo(() => {
    const rows = dataset.models.map((model, index) => ({ ...model, index }));
    const { orderedRows, displayModels: selected } = selectRankingPublication(
      rows, { sortDirection, displayOrder: dataset.displayOrder }, "visible", String(topN),
    );
    const hasHero = selected.some(({ rowId }) => rowId && highlightIds.includes(rowId));
    const heroMode = paletteMode === "protagonist" || paletteMode === "protagonist-brand";
    const palette = heroMode && highlightIds.length && !hasHero ? "provider" : paletteMode;
    const first = selected[0]?.rowId;
    const colors = highlightIds.length || !first ? highlightIds : [first];
    const coloredRows = participantLabelScope(dataset.models).map((model, index) => ({
      ...model,
      color: model.customColor ?? resolveModelColor(
        { ...model, colorKey: model.rowId, ...rankingColorSource(model, artwork, colorSource.colors, customColors[model.provider]) },
        index, palette, {}, customColors, colors, theme === "dark",
      ),
    }));
    const usage = rankingPaint(previewTab);
    // The style dialog uses this same, already resolved publication. Never re-sort
    // a preview or infer a work row from a label, a rank or a filtered position.
    const paintSelection = (style?: FigureStyle) => {
      const paint = usage !== "aggregate" && style && figureRows(style, rows.map(row => row.rowId));
      return selected.map(row => {
        const model = coloredRows[row.index];
        if (!paint || !style) return model;
        const id = model.rowId ?? "";
        const fallback = usage === "marker" || !paints(style, "palette") ? model.color : model.customColor ?? paint.colors.get(id) ??
          style.palette[row.index % style.palette.length];
        return { ...model, color: paint.single.get(id) ?? fallback };
      });
    };
    return {
      coloredRows,
      visibleRows: orderedRows.map(row => coloredRows[row.index]),
      displayModels: paintSelection(figureStyle),
      paintSelection,
    };
  }, [dataset.models, dataset.displayOrder, sortDirection, topN, highlightIds, paletteMode, colorSource, customColors, artwork, theme, figureStyle, previewTab]);
  const hiddenCount = coloredRows.length - visibleRows.length;
  const blank = dataset.models.length === 0;
  const comparison = studioComparison(displayModels.map(row => row.rowId ?? ""), activeBoard.id, rankingQuery,
    presentation.comparison, value => style({ comparison: value }));

  const multi = multiModelSelection(displayModels, presentation.multiSelection, ids => style({ multiSelection: ids }));
  const costed = knownCostModels(displayModels);
  const costLabel = dataset.costLabel ?? "每任务成本（USD）";
  const { rows: publicationSourceRows, plot: costPlot, budget, canExportImage } = rankingChartData({
    view: previewTab, models: displayModels, costed, comparison, multi, gapAnchorId: presentation.gapAnchorId, scale: xScaleMode, costLabel,
  });
  const highlighted = publicationSourceRows.filter(row => row.rowId && highlightIds.includes(row.rowId));
  const visibleHighlights = highlighted.flatMap(row => row.rowId ? [row.rowId] : []);
  const arrowEndpoints = generationArrow.enabled && generationArrow.from && generationArrow.to
    ? { from: generationArrow.from, to: generationArrow.to }
    : undefined;
  const arrowEndpointsVisible = arrowEndpoints && displayModels.some(({ rowId }) => rowId === arrowEndpoints.from) &&
    displayModels.some(({ rowId }) => rowId === arrowEndpoints.to);
  const highlightSummary = highlighted.length ? `高亮 ${highlighted.map(serviceLabel).join(" / ")}` : "";
  const source = publicationSource(dataset, publicationSourceRows);
  const datedIndexSubset = previewTab === "index" &&
    dataset.source === currentExample.source && dataset.sourceUrl === currentExample.sourceUrl &&
    dataset.models.length === currentExample.models.length &&
    displayModels.length > 0 && displayModels.length < dataset.models.length;
  function subtitleText(studioSubtitle: typeof dataset.studioSubtitle) {
    // The built-in source already describes its selection size. Suppress only
    // a generated second count for that exact rendered scope, not authored text.
    const sourceAlreadyCounts = studioSubtitle?.primary?.preset === "source" &&
      studioSubtitle.primary.text === undefined &&
      dataset.sourceUrl === currentExample.sourceUrl && source === currentExample.source &&
      displayModels.length === currentExample.models.length;
    const caption = formatStudioSubtitle(
      { metric: dataset.metric, studioSubtitle, source }, publicationSourceRows.length,
      previewTab === "cost" ? [costPlotCount(costPlot), costLabel] :
        [dataset.metric, previewTab === "index" && !sourceAlreadyCounts && !datedIndexSubset ? `共 ${displayModels.length} 项` : "", previewTab === "index" ? highlightSummary : ""],
      highlightSummary,
    );
    return datedIndexSubset ? [`本次上图 ${displayModels.length} 项`, caption].filter(Boolean).join(" · ") : caption;
  }
  const subtitle = subtitleText(dataset.studioSubtitle);
  const originalSubtitle = dataset.studioSubtitle;
  // Even a renamed copy keeps the dated origin. When the source is printed,
  // omit its generated subtitle duplicate without touching authored segments.
  const subsetPrintedSubtitle = datedIndexSubset && originalSubtitle?.primary?.preset === "source" &&
    originalSubtitle.primary.text === undefined ?
    { ...originalSubtitle, primary: { preset: "hidden" as const } } : undefined;
  const projectedSubtitle = datedSubtitleWithoutPrintedSource(dataset) ?? subsetPrintedSubtitle;
  const subtitleWithPrintedSource = projectedSubtitle === undefined ? subtitle : subtitleText(projectedSubtitle);
  const labelMode = labelPreference ?? (costed.length <= 12 ? "all" : "frontier");
  const themeBg = paintValue(figureStyle, "background") ?? rankingThemes.find((item) => item.id === theme)?.bg ?? "#ffffff";
  const parsedRefValue = appearance.reference.value;
  const activeRefLine =
    parsedRefValue !== null && Number.isFinite(parsedRefValue)
      ? { value: parsedRefValue, label: referenceLabel.trim() || "参考线" }
      : null;

  function formatStudioScore(value: number): string {
    const base = dataset.metric === "分钟 / 任务" && Number(value.toFixed(1)) === value ? value.toFixed(1) : formatScore(value);
    return scoreSuffix ? `${base}${scoreSuffix}` : base;
  }

  function formatStudioScoreDifference(value: number): string {
    return scoreSuffix === "%" ? `${formatScore(value)} 个百分点` : formatStudioScore(value);
  }

  return {
    studioPreview, previewTab, strip, scoreSuffix, preserveOrder, sortDirection, watermarkOptions, modelColorsError, customEfforts,
    providerColors: rankingProviderColors(artwork, customColors),
    visibleHighlights, coloredRows, visibleRows, displayModels, paintSelection, hiddenCount, blank, comparison, multi, source, costPlot, budget,
    chartRows: publicationSourceRows, chartCount: publicationSourceRows.length,
    figureTargets: new Set(publicationSourceRows.flatMap(row => row.rowId ? [row.rowId] : [])),
    arrowEndpoints, arrowEndpointsVisible, costed, canExportImage, costLabel, subtitle, subtitleWithPrintedSource, labelMode, themeBg, activeRefLine,
    formatStudioScore, formatStudioScoreDifference,
  };
}

export type StudioPublication = ReturnType<typeof useStudioPublication>;
