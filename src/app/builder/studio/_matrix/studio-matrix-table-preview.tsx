import { memo } from "react";
import { formatValue, type ValueFormat } from "../../chart-library/chart-spec";
import { columnLeaders } from "../../markdown-export";
import { ModelAttributionMark } from "../../model-attribution-mark";
import { ScoreChart } from "../../score-chart";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import { isScoreMeasure, normalizeColumn, toWeightedRankedModels } from "../../weighted-ranking";
import styles from "../../builder.module.css";
import motion from "../../motion.module.css";

function formatCell(value: number | null, format: ValueFormat): string {
  return value === null ? "—" : formatValue(value, format);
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
  const { previewSpec: spec, weightedRows, displayAverage, isNormalizedWeighted, weightedFormat } = visuals.publication;
  const { cellStyle } = visuals.presentation;
  const { rowColors: previewRowColors } = visuals.comparisonProps;
  const leaders = cellStyle === "heatmap" ? [] : spec.measures.map((m, idx) => columnLeaders(spec.rows, idx, m.better));
  const normalizedByCol = cellStyle === "academic" ? [] : spec.measures.map((m, idx) => normalizeColumn(spec.rows, idx, m.better));
  const validWeighted = !displayAverage ? [] : [...new Set(weightedRows.map((item) => item.weightedScore).filter((v): v is number => v !== null))].sort((a, b) => b - a);
  const bestWeighted = validWeighted[0] ?? null;
  const secondWeighted = validWeighted[1] ?? null;

  return (
    <div data-figure-pan={sample || undefined} className={`${styles.paperTableWrap} ${motion.panelSwitch}`}>
      <table className={styles.paperTable}>
        <thead>
          <tr>
            <th>模型 / 配置</th>
            {spec.measures.map((m, idx) => (
              <th key={idx}>
                <div>{m.label}</div>
                <small>{isScoreMeasure(m) ? (m.better === "higher" ? "↑ 越高越好" : "↓ 越低越好") : "统计信息 · 不计分"}</small>
              </th>
            ))}
            {displayAverage && (
              <th>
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
              <tr key={originalIndex}>
                <td>
                  <div className={styles.paperModelCell}>
                    <span className={styles.paperAccentBar} style={{ backgroundColor: color }} />
                    <ModelAttributionMark model={row} size={18} />
                    <div>
                      <strong>{row.name}</strong>
                      <span>{row.provider}</span>
                    </div>
                  </div>
                </td>
                {spec.measures.map((m, cIdx) => {
                  const val = row.values[cIdx];
                  const norm = normalizedByCol[cIdx]?.[originalIndex] ?? null;
                  const isBest = val !== null && leaders[cIdx]?.best === val;
                  const isSecond = !isBest && val !== null && leaders[cIdx]?.second === val;
                  const formatted = formatCell(val, m.format);

                  if (cellStyle === "heatmap") {
                    return (
                      <td key={cIdx} style={heatmapCellStyle(norm, visuals.comparisonProps.dark)}>
                        {formatted}
                      </td>
                    );
                  }
                  if (cellStyle === "bars" && val !== null && norm !== null) {
                    return (
                      <td key={cIdx} className={isBest ? styles.paperBestCell : undefined}>
                        <div className={styles.cellBarWrap}>
                          <span>{formatted}</span>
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
                      key={cIdx}
                      className={isBest ? styles.paperBestCell : isSecond ? styles.paperSecondCell : undefined}
                    >
                      {formatted}
                    </td>
                  );
                })}
                {displayAverage && (
                  <td className={isBestWeighted ? styles.paperBestCell : isSecondWeighted ? styles.paperSecondCell : undefined}>
                    {formatCell(weightedScore, weightedFormat)}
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
