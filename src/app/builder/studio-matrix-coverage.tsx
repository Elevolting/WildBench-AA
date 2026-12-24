import { useStylePreview } from "./chart-library/chart-preview";
import { MatrixImageNotice } from "./studio/_matrix/matrix-image-notice";
import { formatValue, type MetricChartSpec, type MetricRow } from "../../shared/charts/chart-spec";
import { markContrast } from "./chart-library/chart-bar-fill";
import { figureEdge, insetEdge, figureSurface, insideLabelColor } from "./figure-paint";
import { paintValue, type FigureStyle } from "../../shared/figure-style";
import { rankRoles as groupLabels, rankColors } from "./studio/_matrix/matrix-figure-roles";
import { countRankGroups, rankMatrixColumns } from "./matrix-rank-distribution";
import type { MatrixParticipation } from "./matrix-store";
import { ModelAttributionMark } from "./model-attribution-mark";
import styles from "./matrix-coverage.module.css";

interface MatrixCoverageProps {
  figureStyle?: FigureStyle;
  spec: MetricChartSpec;
  dark: boolean;
  participation: MatrixParticipation;
  rowLabels: readonly string[];
}

function ModelName({ row, label }: { row: MetricRow; label: string }) {
  return <span className={styles.modelName}><ModelAttributionMark model={row} size={18} />{label}</span>;
}

function coverageLabel(label: string) {
  const unit = /[(（][^()（）]{1,20}[)）]$/u.exec(label);
  if (!unit) return label;
  return <>{label.slice(0, unit.index)}<wbr /><span className={styles.unit}>{unit[0]}</span></>;
}

export function MatrixCoverageView({ spec, dark, figureStyle, participation, rowLabels }: MatrixCoverageProps) {
  const sample = useStylePreview();
  const tokens = figureSurface(dark, figureStyle);
  const palette = paintValue(figureStyle, "palette");
  const columns = rankMatrixColumns(spec, participation);
  if (!columns.length) return <MatrixImageNotice>添加评测分数列后可查看评测覆盖。</MatrixImageNotice>;
  return <div id={sample ? undefined : "studio-matrix-coverage"} className={styles.view} style={{ color: tokens.ink }}>
    <p className={styles.caption} style={{ color: tokens.muted }}>已测包含 0 分。— 为参评未测，× 为未参评。仅统计可见对象的评测分数列。</p>
    <div className={styles.scroll}>
      <table className={styles.coverage} aria-label="评测覆盖图" style={{ borderColor: tokens.border }}>
        <thead style={{ backgroundColor: tokens.subtleSurface }}>
          <tr>
            <th scope="col">模型</th>
            {columns.map(({ measure, column, measured, entered }) => <th scope="col" key={column}>
              {coverageLabel(measure.label)}<small style={{ color: tokens.inkSecondary }}>已测 {measured}/{entered}</small>
            </th>)}
            <th scope="col" className={styles.unit}>已测 / 参评</th>
          </tr>
        </thead>
        <tbody>
          {spec.rows.map((row, index) => {
            const counts = countRankGroups(columns.map(({ results }) => results[index]));
            const measured = counts[0] + counts[1] + counts[2];
            return <tr key={index} data-coverage-row={index}>
              <th scope="row"><ModelName row={row} label={rowLabels[index]} /></th>
              {columns.map(({ results, column, measure }) => {
                const result = results[index];
                const label = result.status === "ranked" ? formatValue(result.value, measure.format)
                  : result.status === "missing" ? "参评未测" : "未参评";
                const slot = result.status === "ranked" ? 0 : result.status === "missing" ? 1 : 2;
                const authored = palette && palette[slot % palette.length];
                return <td key={column} data-coverage-column={column} data-coverage-status={result.status}>
                  <span className={styles.status} title={label} role="img" aria-label={label} style={{
                    backgroundColor: authored ?? (result.status === "ranked" ? tokens.positiveBg : tokens.subtleSurface),
                    color: authored ? insideLabelColor(authored) : result.status === "ranked" ? tokens.positive : tokens.inkSecondary,
                    boxShadow: authored ? insetEdge(figureEdge(figureStyle, authored, tokens.surface)) : undefined,
                  }}>{result.status === "ranked" ? label : result.status === "missing" ? "—" : "×"}</span>
                </td>;
              })}
              <td><strong>{measured}/{measured + counts[3]}</strong></td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </div>;
}

const groupText = ["#ffffff", "#111318", "#111318", "#ffffff", "#111318"] as const;

export function MatrixRankDistributionView({ spec, dark, figureStyle, participation, rowLabels }: MatrixCoverageProps) {
  const sample = useStylePreview();
  const tokens = figureSurface(dark, figureStyle);
  const palette = paintValue(figureStyle, "palette");
  const groupColors = palette ? groupLabels.map((_, i) => palette[i % palette.length]) : rankColors;
  const columns = rankMatrixColumns(spec, participation);
  if (!columns.length) return <MatrixImageNotice>添加评测分数列后可查看名次分布。</MatrixImageNotice>;
  return <div id={sample ? undefined : "studio-matrix-rank-distribution"} className={styles.view} style={{ color: tokens.ink }}>
    <p className={styles.caption} style={{ color: tokens.muted }}>共 {columns.length} 项评测指标。每项按优劣方向独立排名，同分并列并跳过后续名次。</p>
    <ul className={styles.legend} aria-label="名次图例">
      {groupLabels.map((label, index) => <li key={label}><i style={{ backgroundColor: groupColors[index] }} />{label}</li>)}
    </ul>
    <ul className={styles.rankRows} aria-label="各模型名次分布">
      {spec.rows.map((row, index) => {
        const counts = countRankGroups(columns.map(({ results }) => results[index]));
        return <li key={index} data-rank-row={index}>
          <ModelName row={row} label={rowLabels[index]} />
          <div className={styles.rankBar} role="img" aria-label={groupLabels.map((label, index) => `${label} ${counts[index]} 项`).join("，")}>
            {counts.map((count, group) => {
              if (!count) return null;
              const fill = groupColors[group];
              const color = palette ? insideLabelColor(fill) : groupText[group];
              const edge = palette && figureEdge(figureStyle, fill, tokens.surface);
              const previous = counts.slice(0, group).findLastIndex(value => value > 0);
              const seam = palette && previous >= 0 && markContrast(fill, groupColors[previous]) < 3;
              return <span key={group} data-rank-group={group} title={`${groupLabels[group]} · ${count} 项`}
                style={{ flexGrow: count, backgroundColor: fill, color,
                  boxShadow: edge ? insetEdge(edge) : seam ? `inset 1px 0 0 ${color}` : undefined }}>{count}</span>;
            })}
          </div>
          {palette && <small className={styles.breakdown}>
            {groupLabels.flatMap((label, i) => counts[i] ? [label + "：" + counts[i]] : []).join(" · ")}
          </small>}
        </li>;
      })}
    </ul>
  </div>;
}
