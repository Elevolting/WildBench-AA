import { matrixCellKey } from "../../../../shared/matrix-cell-appearance";
import { FigureColumnGroups, FigureGroupedColumns } from "../../figure-column-groups";
import { memo, useContext, type CSSProperties } from "react";
import { figureDecimalTail, figureColumnVisualOrder, figureHeaderUnit, figureVisibleColumnIndices, figureEmphasisForRows, nativeFigureTableRowKey, nativeMatrixFigureColumnKey, nativeMatrixFigureUnit } from "../../../../shared/figure-frame";
import { FrameTableFreezePreview, FrameTableResizePreview, FigureColumnGrip } from "../../chart-library/chart-preview";
import { figureDecimalLabel, figureNumberAlign, figureNumericMinWidth, figureRowEmphasisData, figureTableDecorationData, figureTableDecorationStyle, figureTypeStyle } from "../../figure-frame-render";
import { formatValue, type ValueFormat } from "../../chart-library/chart-spec";
import { columnLeaders } from "../../markdown-export";
import { ModelAttributionMark } from "../../model-attribution-mark";
import { ScoreChart } from "../../score-chart";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import { isScoreMeasure, normalizeColumn, toWeightedRankedModels } from "../../weighted-ranking";
import styles from "../../builder.module.css";
import paper from "../../figure-frame-layout.module.css";
import motion from "../../motion.module.css";

function formatCell(value: number | null, format: ValueFormat): string {
  return value === null ? "—" : formatValue(value, format);
}

const matrixPrecision = Array.from({ length: 9 }, (_, digits) => new Intl.NumberFormat("en-US", {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
}));
function formattedMatrixValue(value: number | null, format: ValueFormat, digits?: number): string {
  if (value === null || digits === undefined || format === "date") return formatCell(value, format);
  const label = matrixPrecision[digits].format(value);
  return format === "percent" ? label + "%" : format === "usd" ? "$" + label : label;
}

function heatmapCellStyle(norm: number | null, isDark: boolean): { backgroundColor: string; fontWeight?: number; color?: string } | undefined {
  if (norm === null) return undefined;
  const alpha = 0.06 + norm * (isDark ? 0.4 : 0.28);
  return {
    backgroundColor: isDark ? `rgba(167, 139, 250, ${alpha.toFixed(3)})` : `rgba(124, 58, 237, ${alpha.toFixed(3)})`,
    fontWeight: norm >= 0.85 ? 700 : undefined,
    color: isDark ? "#f8fafc" : norm >= 0.85 ? "#4c1d95" : undefined,
  };
}

export const MatrixTablePreview = memo(function MatrixTablePreview({ visuals, sample = false }: { visuals: MatrixVisuals; sample?: boolean }) {
  const freezeFirst = useContext(FrameTableFreezePreview) && sample;
  const resizing = Boolean(useContext(FrameTableResizePreview)) && sample;
  const { previewSpec: spec, weightedRows, displayAverage, isNormalizedWeighted, weightedFormat } = visuals.publication;
  const { cellStyle } = visuals.presentation;
  const cellStyles = new Map(visuals.draft.appearance.cellDisplay?.map(cell => [matrixCellKey(cell),cell]));
  const cellStyleAt = (row: number,column: number) => cellStyles.get(matrixCellKey({
    row: visuals.draft.rowIds?.[row] ?? "", column: visuals.draft.columnIds?.[column] ?? "",
  }));
  const { rowColors: previewRowColors } = visuals.comparisonProps;
  const frame = visuals.presentation.figureStyle?.frame;
  const layout = frame?.table;
  const decoration = frame?.tableDecoration;
  const rowKeys = visuals.draft.spec.rows.map((_, index) => nativeFigureTableRowKey(visuals.draft.rowIds?.[index]));
  const marks = figureEmphasisForRows(rowKeys, frame?.rowEmphasis);
  const type = { header: figureTypeStyle(frame?.tableType, "header"), model: figureTypeStyle(frame?.tableType, "model"), value: figureTypeStyle(frame?.tableType, "value") };
  const keys = spec.measures.map((m, i) => nativeMatrixFigureColumnKey(visuals.draft.columnIds?.[i], m));
  const byKey = new Map(frame?.rankColumns?.map(item => [item.key, item]));
  const options = keys.map(key => key ? byKey.get(key) : undefined);
  const perColumn = options.some(x => !!x);
  const included = new Set(figureVisibleColumnIndices(options));
  const visible = figureColumnVisualOrder(keys, frame?.rankOrder).filter(index => included.has(index));
  const tailWidths = new Map(visible.flatMap(i => {
    const prefs = options[i], measure = spec.measures[i];
    if (prefs?.align !== "decimal" || measure.format === "date") return [];
    return [[i, figureDecimalTail(weightedRows.map(({ row, originalIndex }) => formattedMatrixValue(row.values[i], measure.format, cellStyleAt(originalIndex,i)?.decimals ?? prefs.digits)))] as const];
  }));
  // A deliberately laid-out paper must account for the whole table before
  // either a narrow preview or capture measures it. Keep legacy/unframed
  // tables responsive and preserve explicit widths and editor-only freeze.
  const fittedPaper = Boolean(frame && !frame.tableOnly && (frame.ratio !== "auto" || frame.trimExtraPaper) &&
    (layout || perColumn || frame.rankOrder?.length));
  const fixed = freezeFirst || resizing || fittedPaper || visible.some(i => options[i]?.width !== undefined);
  const modelWidth = freezeFirst ? 124 : 145;
  // On a wide paper the fixed table algorithm spreads excess width over all
  // explicitly-sized columns. Reserve that extra room for the model names
  // whenever the author has sized a metric column. The table's minimum still
  // reserves the full nominal model width and every numeric content floor.
  const stretchModel = fittedPaper && !freezeFirst && !resizing && visible.some(i => options[i]?.width !== undefined);
  const pad = layout?.paddingX ?? 12;
  const widths = visible.map(i => Math.max(92, options[i]?.width ?? 0, 42 + 2 * pad,
    figureNumericMinWidth(weightedRows.map(({ row, originalIndex }) => formattedMatrixValue(row.values[i], spec.measures[i].format, cellStyleAt(originalIndex,i)?.decimals ?? options[i]?.digits)),
      frame?.tableType?.value?.size ?? layout?.fontSize ?? 13, pad, tailWidths.get(i))));
  const width = modelWidth + widths.reduce((sum, n) => sum + n, 0) + (displayAverage ? 180 : 0);
  const paperStyle = {
    ...figureTableDecorationStyle(decoration),
    ...(fixed ? { tableLayout: "fixed", minWidth: width, ...(freezeFirst || resizing ? { width } : {}) } : {}),
    ...(layout ? { "--native-paper-row": layout.rowHeight + "px", "--native-paper-heading": layout.headerHeight + "px",
      "--native-paper-font": layout.fontSize + "px", "--native-paper-line": layout.lineHeight + "px",
      "--native-paper-px": layout.paddingX + "px", "--native-paper-py": layout.paddingY + "px" } : {}),
  } as CSSProperties;
  const cellAlign = (i: number) => ({ textAlign: figureNumberAlign(options[i]?.align), verticalAlign: options[i]?.vertical });
  const leaders = cellStyle === "heatmap" ? [] : spec.measures.map((m, idx) => columnLeaders(spec.rows, idx, m.better));
  const normalizedByCol = cellStyle === "academic" ? [] : spec.measures.map((m, idx) => normalizeColumn(spec.rows, idx, m.better));
  const validWeighted = !displayAverage ? [] : [...new Set(weightedRows.map((item) => item.weightedScore).filter((v): v is number => v !== null))].sort((a, b) => b - a);
  const bestWeighted = validWeighted[0] ?? null;
  const secondWeighted = validWeighted[1] ?? null;

  return (
    <div data-figure-pan={sample || undefined} data-frame-plot-min-width={fixed ? width + 40 : undefined} data-matrix-page-width={width + 40}
      data-editor-freeze-first={freezeFirst || undefined} tabIndex={freezeFirst || resizing ? 0 : undefined}
      role={freezeFirst || resizing ? "region" : undefined} aria-label={freezeFirst ? "冻结模型列后的横向表格" : resizing ? "可拖列边的横向表格" : undefined} className={`${styles.paperTableWrap} ${motion.panelSwitch}`}>
      <table className={styles.paperTable + (decoration || marks.size ? " " + paper.tableDecoration : "")} aria-label="Studio 原生矩阵数值表"
        {...figureTableDecorationData(decoration)} style={fixed || layout || decoration ? paperStyle : undefined}
        data-native-paper-density={layout?.density} data-native-paper-columns={perColumn || undefined}
        data-native-paper-fit={fittedPaper || undefined}>
        {visible.some(i => options[i]?.headerGroup)
          ? <FigureGroupedColumns columns={visible.map(i => options[i])} widths={fixed ? widths : undefined}
            headWidth={fixed && !stretchModel ? modelWidth : undefined} tailWidth={displayAverage ? (fixed ? 180 : null) : undefined} />
          : fixed && <colgroup><col style={stretchModel ? undefined : { width: modelWidth }} />{visible.map((i, j) => <col key={keys[i] ?? i} style={{ width: widths[j] }} />)}
            {displayAverage && <col style={{ width: 180 }} />}</colgroup>}
        <thead>
          <FigureColumnGroups columns={visible.map(index => options[index])} tail={displayAverage} style={type.header} />
          <tr>
            <th style={type.header} data-figure-type={type.header ? "header" : undefined}>模型 / 配置</th>
            {visible.map(idx => {
              const m = spec.measures[idx];
              const label = options[idx]?.alias ?? m.label;
              const unitNote = visuals.draft.appearance.columnUnitLabels?.[visuals.draft.columnIds?.[idx] ?? ""];
              const unit = figureHeaderUnit(label, unitNote || options[idx]?.showUnit || visuals.presentation.showObservationMetadata ? nativeMatrixFigureUnit(m) : undefined);
              return <th key={keys[idx] ?? idx} scope="col" title={m.label}
                aria-label={options[idx]?.alias ? `${options[idx]?.alias}（原指标：${m.label}）` : undefined}
                data-rank-fit-key={sample ? keys[idx] : undefined} style={{ ...type.header, ...(resizing ? { position: "relative" } : {}), ...cellAlign(idx) }} data-figure-type={type.header ? "header" : undefined}>
                <div data-rank-fit-text>{label}</div>
                {unit && <small data-rank-fit-text>（{unit}）</small>}
                {unitNote && <small data-matrix-unit-note="" data-rank-fit-text>注记：{unitNote}</small>}
                <small data-rank-fit-text>{isScoreMeasure(m) ? (m.better === "higher" ? "↑ 越高越好" : "↓ 越低越好") : "统计信息 · 不计分"}</small>
                {resizing && <FigureColumnGrip column={keys[idx]} label={m.label} width={widths[visible.indexOf(idx)]} />}
              </th>;
            })}
            {displayAverage && (
              <th style={type.header} data-figure-type={type.header ? "header" : undefined}>
                <div>加权综合分</div>
                <small>{!isNormalizedWeighted ? "↑ 同单位加权" : "↑ 归一化加权(0-100)"}</small>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {weightedRows.map(({ row, originalIndex, weightedScore, measured, possible }) => {
            const color = previewRowColors[originalIndex];
            const isBestWeighted = weightedScore !== null && bestWeighted === weightedScore;
            const isSecondWeighted = !isBestWeighted && weightedScore !== null && secondWeighted === weightedScore;
            return (
              <tr key={originalIndex} {...figureRowEmphasisData(marks.get(rowKeys[originalIndex] ?? ""))} data-matrix-output-row={visuals.draft.rowIds?.[originalIndex] ?? `legacy-row-${originalIndex}`}>
                <td>
                  <div className={styles.paperModelCell}>
                    <span className={styles.paperAccentBar} style={{ backgroundColor: color }} />
                    <ModelAttributionMark model={row} size={layout?.logo ?? 18} />
                    <div>
                      <strong style={type.model} data-figure-type={type.model ? "model" : undefined}>{row.name}</strong>
                      <span>{row.provider}{visuals.presentation.showObservationMetadata && row.group && " · " + row.group}</span>
                      {visuals.presentation.showObservationMetadata && row.sourceObservation !== undefined &&
                        <span>原图第 {row.sourceObservation} 点</span>}
                    </div>
                  </div>
                </td>
                {visible.map(cIdx => {
                  const m = spec.measures[cIdx];
                  const val = row.values[cIdx];
                  const norm = normalizedByCol[cIdx]?.[originalIndex] ?? null;
                  const isBest = val !== null && leaders[cIdx]?.best === val;
                  const isSecond = !isBest && val !== null && leaders[cIdx]?.second === val;
                  const override = cellStyleAt(originalIndex,cIdx);
                  const customBackground = override?.color;
                  const colorParts = customBackground?.slice(1).match(/.{2}/g)?.map(part => {
                    const v=Number.parseInt(part,16)/255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;
                  });
                  const legible = colorParts ? 0.2126*colorParts[0]+0.7152*colorParts[1]+0.0722*colorParts[2] > 0.179 ? "#111827" : "#ffffff" : undefined;
                  const align = { ...cellAlign(cIdx), ...(customBackground ? {backgroundColor:customBackground,color:legible}: {}) };
                  const formatted = figureDecimalLabel(formattedMatrixValue(val, m.format, override?.decimals ?? options[cIdx]?.digits), tailWidths.get(cIdx));
                  const display = <span data-rank-fit-value="" data-figure-numeric-token="" style={{...type.value,...(legible?{color:legible}:{})}}
                    data-figure-type={type.value && val !== null ? "value" : undefined}>{formatted}</span>;
                  const fitKey = sample ? keys[cIdx] : undefined;

                  if (cellStyle === "heatmap") {
                    return (
                      <td key={cIdx} data-rank-fit-key={fitKey} style={{ ...heatmapCellStyle(norm, visuals.comparisonProps.dark), ...align }}>
                        {display}
                      </td>
                    );
                  }
                  if (cellStyle === "bars" && val !== null && norm !== null) {
                    return (
                      <td key={cIdx} data-rank-fit-key={fitKey} style={align} className={isBest ? styles.paperBestCell : undefined}>
                        <div className={styles.cellBarWrap}>
                          <span>{display}</span>
                          <span className={styles.cellBarTrack}>
                            <span
                              className={styles.cellBarFill}
                              style={{ width: `${Math.max(8, Math.round(norm * 100))}%`, backgroundColor: color }}
                            />
                          </span>
                        </div>
                      </td>
                    );
                  }
                  return (
                    <td
                      key={cIdx} data-rank-fit-key={fitKey} style={align}
                      className={isBest ? styles.paperBestCell : isSecond ? styles.paperSecondCell : undefined}
                    >
                      {display}
                    </td>
                  );
                })}
                {displayAverage && (
                  <td className={isBestWeighted ? styles.paperBestCell : isSecondWeighted ? styles.paperSecondCell : undefined}>
                    {type.value && weightedScore !== null ? <span style={type.value} data-figure-type="value">{formatCell(weightedScore, weightedFormat)}</span> : formatCell(weightedScore, weightedFormat)}
                    <small> · 覆盖 {measured}/{possible}</small>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});

export const MatrixWeightedPreview = memo(function MatrixWeightedPreview({ visuals, sample = false }: { visuals: MatrixVisuals; sample?: boolean }) {
  const { rankedRows, isNormalizedWeighted, weightedFormat } = visuals.publication;
  const { rowColors: previewRowColors, dark } = visuals.comparisonProps;
  if (!rankedRows.length) return (
    <div id={sample ? undefined : "studio-matrix-empty-weighted"} className={styles.chartBody}>
      <p className={styles.empty}>暂无可计分模型，请检查指标权重和完整记录选项。</p>
    </div>
  );
  const weightedChartModels = toWeightedRankedModels(rankedRows).map((model, i) => ({
    ...model, color: previewRowColors[rankedRows[i].originalIndex], scoreNote: ` · ${rankedRows[i].measured}/${rankedRows[i].possible}`,
  }));
  return (
    <div className={`${styles.chartBody} ${motion.panelSwitch}`}>
      <ScoreChart
        models={weightedChartModels}
        metric={(!isNormalizedWeighted ? "加权综合分" : "归一化加权指数 (0–100)") + " · 已测/计分指标"}
        selectedProvider={null}
        sample={sample} plotId={sample ? "figure-weighted-plot" : "studio-matrix-weighted-chart"}
        sortDirection="desc"
        formatLabel={(value) => formatCell(value, weightedFormat)}
        styleOptions={{
          dark, figureStyle: visuals.comparisonProps.figureStyle, localOverrides: visuals.displayStyle?.localOnly,
          orientation: weightedChartModels.length > 8 ? "horizontal" : "vertical",
          barRadius: 4,
          showGrid: true,
        }}
      />
    </div>
  );
});
