import { MatrixImageNotice } from "./studio/_matrix/matrix-image-notice";
import { formatValue, type MetricChartSpec, type MetricRow } from "./chart-library/chart-spec";
import { chartSurfaceTokens } from "./chart-theme";
import { countRankGroups, rankMatrixColumns } from "./matrix-rank-distribution";
import type { MatrixParticipation } from "./matrix-store";
import { ModelAttributionMark } from "./model-attribution-mark";
import styles from "./matrix-coverage.module.css";

interface MatrixCoverageProps {
  spec: MetricChartSpec;
  dark: boolean;
  participation: MatrixParticipation;
  rowLabels: readonly string[];
}

function ModelName({ row, label }: { row: MetricRow; label: string }) {
  return <span className={styles.modelName}><ModelAttributionMark model={row} size={18} />{label}</span>;
}

export function MatrixCoverageView({ spec, dark, participation, rowLabels }: MatrixCoverageProps) {
  const tokens = chartSurfaceTokens(dark);
  const columns = rankMatrixColumns(spec, participation);
  if (!columns.length) return <MatrixImageNotice>添加评测分数列后可查看评测覆盖。</MatrixImageNotice>;
  return <div id="studio-matrix-coverage" className={styles.view} style={{ color: tokens.ink }}>
    <p className={styles.caption} style={{ color: tokens.muted }}>已测包含 0 分。— 为参评未测，× 为未参评。仅统计可见对象的评测分数列。</p>
    <div className={styles.scroll}>
      <table className={styles.coverage} aria-label="评测覆盖图" style={{ borderColor: tokens.border }}>
        <thead style={{ backgroundColor: tokens.subtleSurface }}>
          <tr>
            <th scope="col">模型</th>
            {columns.map(({ measure, column, measured, entered }) => <th scope="col" key={column}>
              {measure.label}<small style={{ color: tokens.inkSecondary }}>已测 {measured}/{entered}</small>
            </th>)}
            <th scope="col">已测 / 参评</th>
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
                return <td key={column} data-coverage-column={column} data-coverage-status={result.status}>
                  <span className={styles.status} title={label} role="img" aria-label={label} style={{
                    backgroundColor: result.status === "ranked" ? tokens.positiveBg : tokens.subtleSurface,
                    color: result.status === "ranked" ? tokens.positive : tokens.inkSecondary,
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

const groupLabels = ["第 1 名", "第 2–3 名", "第 4 名起", "参评未测", "未参评"] as const;
const groupColors = ["#6d28d9", "#a78bfa", "#c4b5fd", "#64748b", "#e2e8f0"] as const;
const groupText = ["#ffffff", "#111318", "#111318", "#ffffff", "#111318"] as const;

export function MatrixRankDistributionView({ spec, dark, participation, rowLabels }: MatrixCoverageProps) {
  const tokens = chartSurfaceTokens(dark);
  const columns = rankMatrixColumns(spec, participation);
  if (!columns.length) return <MatrixImageNotice>添加评测分数列后可查看名次分布。</MatrixImageNotice>;
  return <div id="studio-matrix-rank-distribution" className={styles.view} style={{ color: tokens.ink }}>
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
            {counts.map((count, group) => count > 0 && <span key={group} data-rank-group={group}
              title={`${groupLabels[group]} · ${count} 项`}
              style={{ flexGrow: count, backgroundColor: groupColors[group], color: groupText[group] }}>{count}</span>)}
          </div>
        </li>;
      })}
    </ul>
  </div>;
}
