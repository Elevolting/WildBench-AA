import { matrixDisplayFormat, omittedTableCell } from "./matrix-data-table";
import { participantCaption, participantLabelScope, participantViewFields } from "../../../../shared/participant-display";
import { matrixCellKey } from "../../../../shared/matrix-cell-appearance";
import { FigureColumnGroups, FigureGroupedColumns } from "../../figure-column-groups";
import { memo, useContext, useRef, type CSSProperties } from "react";
import { figureDecimalTail, figureHeaderUnit, figureEmphasisForRows, nativeFigureTableRowKey, nativeMatrixFigureUnit } from "../../../../shared/figure-frame";
import { FrameTableFreezePreview, FrameTableResizePreview, FigureColumnGrip } from "../../chart-library/chart-preview";
import { figureDecimalLabel, figureNumberAlign, figureNumericMinWidth, figureRowEmphasisData, figureTableDecorationData, figureTableDecorationStyle, figureTypeStyle } from "../../figure-frame-render";
import { formatValue, type ValueFormat } from "../../../../shared/charts/chart-spec";
import { matrixTableCellCues, matrixTableColumns } from "./matrix-table-emphasis";
import { ModelAttributionMark } from "../../model-attribution-mark";
import { ScoreChart } from "../../score-chart";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import { isScoreMeasure, toWeightedRankedModels } from "../../weighted-ranking";
import styles from "../../builder.module.css";
import matrixStyles from "../../studio/_matrix/matrix-presentation.module.css";
import paper from "../../figure-frame-layout.module.css";
import motion from "../../motion.module.css";
import type { MatrixPreviewProperties } from "./matrix-preview-context";
import contextStyle from "./matrix-preview-properties.module.css";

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

export const MatrixTablePreview = memo(function MatrixTablePreview({ visuals, sample = false, properties }: {
  visuals: MatrixVisuals; sample?: boolean; properties?:MatrixPreviewProperties;
}) {
  const live=sample?undefined:properties;
  const whole=useRef<HTMLButtonElement>(null);
  const tap=useRef<{id:number;x:number;y:number}|null>(null);
  const freezeFirst = useContext(FrameTableFreezePreview) && sample;
  const resizing = Boolean(useContext(FrameTableResizePreview)) && sample;
  const { previewSpec: spec, weightedRows, displayAverage, isNormalizedWeighted, weightedFormat } = visuals.publication;
  const { cellStyle } = visuals.presentation;
  const displayFormat = (measure: typeof spec.measures[number]) => matrixDisplayFormat(measure, visuals.publication.combinationRoster);
  const cellStyles = new Map(visuals.draft.appearance.cellDisplay?.map(cell => [matrixCellKey(cell),cell]));
  const scopedRows=participantLabelScope(visuals.draft.spec.rows);
  const sourceIndex=(previewIndex:number)=>visuals.publication.visibleIndices[previewIndex];
  const cellStyleAt = (row: number,column: number) => cellStyles.get(matrixCellKey({
    row: visuals.draft.rowIds?.[sourceIndex(row)] ?? "", column: visuals.draft.columnIds?.[column] ?? "",
  }));
  const { rowColors: previewRowColors } = visuals.comparisonProps;
  const frame = visuals.presentation.figureStyle?.frame;
  const layout = frame?.table;
  const decoration = frame?.tableDecoration;
  const rowKeys = visuals.draft.spec.rows.map((_, index) => nativeFigureTableRowKey(visuals.draft.rowIds?.[index]));
  const marks = figureEmphasisForRows(rowKeys, frame?.rowEmphasis);
  const type = { header: figureTypeStyle(frame?.tableType, "header"), model: figureTypeStyle(frame?.tableType, "model"), value: figureTypeStyle(frame?.tableType, "value") };
  const { keys, options, visible } = matrixTableColumns(spec.measures, visuals.draft.columnIds, frame);
  const perColumn = options.some(x => !!x);
  const tailWidths = new Map(visible.flatMap(i => {
    const prefs = options[i], measure = spec.measures[i];
    if (prefs?.align !== "decimal" || measure.format === "date") return [];
    return [[i, figureDecimalTail(weightedRows.map(({ row, originalIndex }) => formattedMatrixValue(row.values[i], displayFormat(measure), cellStyleAt(originalIndex,i)?.decimals ?? prefs.digits)))] as const];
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
    figureNumericMinWidth(weightedRows.map(({ row, originalIndex }) => formattedMatrixValue(row.values[i], displayFormat(spec.measures[i]), cellStyleAt(originalIndex,i)?.decimals ?? options[i]?.digits)),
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
  const cues = matrixTableCellCues(spec, cellStyle);
  const validWeighted = !displayAverage ? [] : [...new Set(weightedRows.map((item) => item.weightedScore).filter((v): v is number => v !== null))].sort((a, b) => b - a);
  const bestWeighted = validWeighted[0] ?? null;
  const secondWeighted = validWeighted[1] ?? null;

  return (
    <div data-figure-pan={sample || undefined} data-frame-plot-min-width={fixed ? width + 40 : undefined} data-matrix-page-width={width + 40}
      data-editor-freeze-first={freezeFirst || undefined} tabIndex={freezeFirst || resizing ? 0 : undefined}
      role={freezeFirst || resizing ? "region" : undefined} aria-label={freezeFirst ? "冻结模型列后的横向表格" : resizing ? "可拖列边的横向表格" : undefined} className={`${matrixStyles.paperTableWrap} ${motion.panelSwitch}`}>
      <table data-native-paper="" className={matrixStyles.paperTable + (decoration || marks.size ? " " + paper.tableDecoration : "")} aria-label="Studio 原生矩阵数值表"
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
            <th className={live?contextStyle.headerHit:undefined} style={type.header} data-figure-type={type.header ? "header" : undefined}>
              {live?<button ref={whole} type="button" className={contextStyle.target} id="studio-matrix-table-properties"
                aria-label="模型 / 配置 · 选择整张数值表属性"
                aria-pressed={live.selected?.kind==="table"} onClick={event=>live.open({kind:"table"},event.currentTarget)}>
                模型 / 配置</button>:"模型 / 配置"}
            </th>
            {visible.map(idx => {
              const m = spec.measures[idx];
              const label = options[idx]?.alias ?? m.label;
              const columnId=visuals.draft.columnIds?.[idx];
              const unitNote = visuals.draft.appearance.columnUnitLabels?.[visuals.draft.columnIds?.[idx] ?? ""];
              const registeredVisible=visuals.publication.combinationRoster;
              const unit = registeredVisible ? m.unit : figureHeaderUnit(label, unitNote || options[idx]?.showUnit || visuals.presentation.showObservationMetadata || spec.kind === "baseline" || spec.kind === "cumulative" ? nativeMatrixFigureUnit(m) : undefined);
              return <th key={keys[idx] ?? idx} scope="col" title={m.label} className={live&&columnId?contextStyle.headerHit:undefined}
                aria-label={options[idx]?.alias ? `${options[idx]?.alias}（原指标：${m.label}）` : undefined}
                data-rank-fit-key={sample ? keys[idx] : undefined} style={{ ...type.header, ...(resizing ? { position: "relative" } : {}), ...cellAlign(idx) }} data-figure-type={type.header ? "header" : undefined}>
                <div data-rank-fit-text>{live&&columnId?<button type="button" className={contextStyle.target}
                  data-testid={"studio-matrix-column-properties-" + columnId}
                  aria-label={"选择指标列属性："+m.label}
                  aria-pressed={live.selected?.kind==="column"&&live.selected.columnId===columnId}
                  onClick={event=>live.open({kind:"column",columnId},event.currentTarget)}>{label}</button>:label}</div>
                {registeredVisible ? <small data-rank-fit-text>{unit ? `登记单位：${unit}` : "未登记单位"}</small> : unit && <small data-rank-fit-text>（{unit}）</small>}
                {unitNote && <small data-matrix-unit-note="" data-rank-fit-text>注记：{unitNote}</small>}
                <small data-rank-fit-text>{spec.kind === "cumulative" ? "原始观测 · 不计分" : isScoreMeasure(m) ? (m.better === "higher" ? "↑ 越高越好" : "↓ 越低越好") : "统计信息 · 不计分"}</small>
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
        <tbody onPointerDown={live?event=>{
          tap.current=null;
          if(!event.isPrimary||event.button!==0||!(event.target instanceof Element)||
              event.target.closest("a,button,input,select,textarea,[contenteditable], [role=button]"))return;
          tap.current={id:event.pointerId,x:event.clientX,y:event.clientY};
        }:undefined} onPointerCancel={live?()=>{tap.current=null;}:undefined} onPointerUp={live?event=>{
          const start=tap.current;
          tap.current=null;
          if(start?.id!==event.pointerId||Math.hypot(start.x-event.clientX,start.y-event.clientY)>8||
              event.currentTarget.ownerDocument.getSelection()?.type==="Range"||!whole.current)return;
          live.open({kind:"table"},whole.current);
        }:undefined}>
          {weightedRows.map(({ row, originalIndex, weightedScore, measured, possible, notEntered }) => {
            const source=sourceIndex(originalIndex), caption=participantCaption(scopedRows[source]);
            const color = previewRowColors[originalIndex];
            const isBestWeighted = weightedScore !== null && bestWeighted === weightedScore;
            const isSecondWeighted = !isBestWeighted && weightedScore !== null && secondWeighted === weightedScore;
            return (
              <tr key={originalIndex} {...figureRowEmphasisData(marks.get(rowKeys[source] ?? ""))} data-matrix-output-row={visuals.draft.rowIds?.[source] ?? `legacy-row-${source}`}>
                <td>
                  <div className={matrixStyles.paperModelCell}>
                    <span className={matrixStyles.paperAccentBar} style={{ backgroundColor: color }} />
                    <ModelAttributionMark model={row} size={layout?.logo ?? 18} />
                    <div>
                      <strong style={type.model} data-figure-type={type.model ? "model" : undefined}>{row.name}</strong>
                      {caption && <span data-participant-composition="" style={{display:"block",whiteSpace:"normal",overflowWrap:"anywhere"}}>{caption}</span>}
                      <span>{row.provider}{(visuals.presentation.showObservationMetadata || spec.kind === "baseline" || spec.kind === "cumulative") && row.group && " · " + row.group}</span>
                      {(visuals.presentation.showObservationMetadata || spec.kind === "baseline" || spec.kind === "cumulative") && row.sourceObservation !== undefined &&
                        <span>来源记录 {row.sourceObservation}</span>}
                      {(spec.kind === "baseline" || spec.kind === "cumulative") && row.sourceObservation === undefined &&
                        <span>当前第 {source + 1} 行</span>}
                    </div>
                  </div>
                </td>
                {visible.map(cIdx => {
                  const m = spec.measures[cIdx];
                  const val = row.values[cIdx];
                  const { normalized, leaders } = cues[cIdx] ?? {};
                  const norm = normalized?.[originalIndex] ?? null;
                  const isBest = val !== null && leaders?.best === val;
                  const isSecond = !isBest && val !== null && leaders?.second === val;
                  const override = cellStyleAt(originalIndex,cIdx);
                  const customBackground = override?.color;
                  const colorParts = customBackground?.slice(1).match(/.{2}/g)?.map(part => {
                    const v=Number.parseInt(part,16)/255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;
                  });
                  const legible = colorParts ? 0.2126*colorParts[0]+0.7152*colorParts[1]+0.0722*colorParts[2] > 0.179 ? "#111827" : "#ffffff" : undefined;
                  const align = { ...cellAlign(cIdx), ...(customBackground ? {backgroundColor:customBackground,color:legible}: {}) };
                  const excluded = notEntered?.includes(cIdx) === true || omittedTableCell(visuals, originalIndex, cIdx);
                  const formatted = excluded ? "未参评" : figureDecimalLabel(formattedMatrixValue(val, displayFormat(m), override?.decimals ?? options[cIdx]?.digits), tailWidths.get(cIdx));
                  const display = <span data-rank-fit-value="" data-figure-numeric-token="" data-matrix-not-enrolled={excluded || undefined} style={{...type.value,...(legible?{color:legible}:{})}}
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
                      <td key={cIdx} data-rank-fit-key={fitKey} style={align} className={isBest ? matrixStyles.paperBestCell : undefined}>
                        <div className={matrixStyles.cellBarWrap}>
                          <span>{display}</span>
                          <span className={matrixStyles.cellBarTrack}>
                            <span
                              className={matrixStyles.cellBarFill}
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
                      className={isBest ? matrixStyles.paperBestCell : isSecond ? matrixStyles.paperSecondCell : undefined}
                    >
                      {display}
                    </td>
                  );
                })}
                {displayAverage && (
                  <td className={isBestWeighted ? matrixStyles.paperBestCell : isSecondWeighted ? matrixStyles.paperSecondCell : undefined}>
                    {type.value && weightedScore !== null ? <span style={type.value} data-figure-type="value">{formatCell(weightedScore, visuals.publication.combinationRoster ? "number" : weightedFormat)}</span> : formatCell(weightedScore, visuals.publication.combinationRoster ? "number" : weightedFormat)}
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
  const scopedRows=participantLabelScope(visuals.draft.spec.rows);
  const weightedChartModels = toWeightedRankedModels(rankedRows).map((model, i) => ({
    ...participantViewFields(scopedRows[visuals.publication.visibleIndices[rankedRows[i].originalIndex]]),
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
        formatLabel={(value) => formatCell(value, visuals.publication.combinationRoster ? "number" : weightedFormat)}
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
