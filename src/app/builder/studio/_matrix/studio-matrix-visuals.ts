import { paints, type FigureStyle } from "../../../../shared/figure-style";
import { figureDark, figureRows, studioFigure } from "../../figure-paint";
import { framePaint } from "../../figure-frame-render";
import { matrixDisplayStyle } from "./matrix-figure-roles";
import { useMemo } from "react";
import { resolveModelColorList } from "../../color-palette";
import { useCustomProviders } from "../../custom-logos";
import { artworkFor } from "../../matrix-artwork";
import { gainIssue, rawStackIssue } from "../../../../shared/charts/matrix-chart-compatibility";
import { MATRIX_PRESETS } from "./matrix-documents";
import type { MatrixPresentation } from "../../../../shared/matrix-presentation";
import { matrixPublication } from "./matrix-publication";
import { matrixRowLabels } from "../../matrix-row-labels";
import type { MatrixDraft } from "../../matrix-store";
import { modelColorOverride, type ModelColorsSnapshot } from "../../model-colors";

export type MatrixVisuals = ReturnType<typeof useMatrixVisuals>;

export function useMatrixVisuals(draft: MatrixDraft, presentation: MatrixPresentation, savedModelColors: ModelColorsSnapshot["colors"]) {
  const customProviders = useCustomProviders();
  const publication = useMemo(() => matrixPublication(draft, presentation), [draft, presentation]);
  return useMemo(() => {
    const { visibleIndices, previewSpec } = publication;
    const { spec, presetId, appearance, artwork } = draft;
    const { paletteMode, protagonistIndex, comparisonIndex, participation, overlayPair } = appearance;
    const { theme, viewMode, figureStyle } = presentation;
    const visibleIndexByRow = new Map(visibleIndices.map((index, visibleIndex) => [index, visibleIndex]));
    const hiddenCount = spec.rows.length - visibleIndices.length;
    const visibleProtagonist = protagonistIndex === null ? null : visibleIndexByRow.get(protagonistIndex) ?? null;
    const visibleComparison = comparisonIndex === null ? null : visibleIndexByRow.get(comparisonIndex) ?? null;
    const rowLabels = matrixRowLabels(spec.rows);
    const previewLabels = visibleIndices.map(index => rowLabels[index]);
    const gainPair = overlayPair ?? { base: 0, enhanced: 1 };
    const chartIssue = viewMode === "overlay-gain" ? gainIssue(spec.measures, gainPair, publication.combinationRoster)
      : viewMode === "raw-stack" ? rawStackIssue(previewSpec, MATRIX_PRESETS.find(item => item.id === presetId)?.spec) : null;
    const visibleParticipation = Object.fromEntries(Object.entries(participation).map(([column, rows]) => [
      column, rows?.flatMap(index => {
        const visibleIndex = visibleIndexByRow.get(index);
        return visibleIndex === undefined ? [] : [visibleIndex];
      }),
    ]));
    // Positional color keys keep duplicate and editable model names independent.
    const colorTargets = spec.rows.map((row, index) => {
      const imported = artworkFor(artwork, row);
      return { provider: row.provider, name: row.name, colorKey: `row-${index}`,
        cardColor: imported ? imported.cardColor : modelColorOverride(row, savedModelColors), brandColor: imported?.color };
    });
    const highlightedNames = [protagonistIndex, comparisonIndex].map(index => index === null || !visibleIndexByRow.has(index) ? "" : colorTargets[index].colorKey);
    const providerColors = Object.fromEntries(Object.entries(customProviders).map(([name, entry]) => [name, entry.color]));
    const paletteNames = paletteMode === "duo" ? highlightedNames :
      paletteMode === "protagonist-brand" ? highlightedNames.filter(Boolean) : highlightedNames.slice(0, 1).filter(Boolean);
    const baseRowColors = resolveModelColorList(colorTargets, paletteMode, {}, providerColors, paletteNames, theme === "dark");
    const rowColors = matrixRowPaint(draft, baseRowColors, figureStyle);
    const previewRowColors = visibleIndices.map(index => rowColors[index]);
    const displayStyle = matrixDisplayStyle(presentation, publication.rankedRows.length);
    const globalStyle = studioFigure(framePaint(displayStyle, figureStyle?.frame), theme);
    // The fixed-side chart must identify same-name configurations in the visible ink.
    // Use established full-roster public labels, without altering stored names or values.
    const comparisonSpec = draft.fixedSideOrigin ? { ...previewSpec, rows: previewSpec.rows.map((row, index) =>
      ({ ...row, name: previewLabels[index] })) } : previewSpec;
    const comparisonProps = { spec: comparisonSpec, figureStyle: globalStyle, dark: figureDark(globalStyle, theme === "dark"), rowColors: previewRowColors,
      protagonistIndex: visibleProtagonist, comparisonIndex: visibleComparison };
    return {
      draft, presentation, displayStyle, publication, comparisonProps, gainPair, chartIssue,
      hiddenCount, visibleIndexByRow, visibleParticipation, rowLabels, previewLabels, baseRowColors, rowColors,
    };
  }, [draft, presentation, publication, customProviders, savedModelColors]);
}

function matrixRowPaint(draft: MatrixDraft, baseRowColors: readonly string[], style?: FigureStyle) {
  const paint = style && figureRows(style, draft.rowIds ?? []);
  return baseRowColors.map((color, index) => {
    const id = draft.rowIds?.[index] ?? "";
    return paint?.single.get(id) ?? draft.appearance.rowColorOverrides[`row-${index}`] ??
      (!style || !paints(style, "palette") ? color : paint?.colors.get(id) ?? style.palette[index % style.palette.length]);
  });
}

/** Repaint exactly the active publication, including its hidden/participation
 * policy and displayed order. Never recompute weights or mutate the source. */
export function repaintMatrix(view: MatrixVisuals, figureStyle?: FigureStyle): MatrixVisuals {
  const rowColors = matrixRowPaint(view.draft, view.baseRowColors, figureStyle);
  const presentation = { ...view.presentation, figureStyle };
  const displayStyle = matrixDisplayStyle(presentation, view.publication.rankedRows.length);
  const globalStyle = studioFigure(framePaint(displayStyle, figureStyle?.frame), view.presentation.theme);
  return {
    ...view, rowColors, presentation, displayStyle,
    comparisonProps: { ...view.comparisonProps, figureStyle: globalStyle,
      dark: figureDark(globalStyle, view.presentation.theme === "dark"),
      rowColors: view.publication.visibleIndices.map(index => rowColors[index]) },
  };
}
