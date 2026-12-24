import type { CSSProperties } from "react";
import type { ChartMeasure, MetricRow } from "../../shared/charts/chart-spec";
import { figureSurface } from "./figure-paint";
import { isMatrixEvaluationMeasure } from "./matrix-store";
import { Figure, Mark, segmentColor, type MatrixProps } from "./studio-advanced-comparison-figure";

type RecordCount = { wins: number; losses: number; ties: number };
const emptyCount: RecordCount = { wins: 0, losses: 0, ties: 0 };

function headToHead(a: MetricRow, b: MetricRow, measures: readonly ChartMeasure[]): RecordCount {
  let wins = 0, losses = 0, ties = 0;
  measures.forEach((m, i) => {
    if (!isMatrixEvaluationMeasure(m)) return;
    const left = a.values[i], right = b.values[i];
    if (left == null || right == null) return;
    if (left === right) ties++;
    else if (m.better === "higher" ? left > right : left < right) wins++;
    else losses++;
  });
  return { wins, losses, ties };
}

export function MatrixWinRateMatrixView({ spec, dark, figureStyle, rowColors, rowLabels }: MatrixProps & { rowLabels: readonly string[] }) {
  const tokens = figureSurface(dark, figureStyle);
  const cell: CSSProperties = { padding: "9px 12px", textAlign: "center", borderRadius: 4, whiteSpace: "nowrap" };
  function result({ wins, losses, ties }: RecordCount, key: number) {
    const decisions = wins + losses;
    const common = decisions + ties;
    const background = wins === losses ? tokens.subtleSurface : wins > losses ? tokens.positiveBg : tokens.negativeBg;
    return <td key={key} style={{ ...cell, background }}>
      {decisions ? <><b>{Math.round(wins / decisions * 100)}%</b> · {wins} / {decisions}</> : common ? "全平" : "无共同评测"}
      {common > 0 && <small style={{ display: "block", color: tokens.muted }}>{common} 项共有 · {ties} 平</small>}
    </td>;
  }
  return <Figure dark={dark} figureStyle={figureStyle} title="两两胜率矩阵" note="行模型对列模型，按双方都有原值的评测指标计胜负；各项按自身优劣方向比较。胜率 = 胜 /（胜 + 负），共有项包含平局。综合胜率汇总该行所有对手的胜负场次。">
    <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderSpacing: 3, borderCollapse: "separate" }}>
      <thead><tr><th scope="col" style={cell}>模型 / 对手</th>{rowLabels.map((label, i) => <th scope="col" key={i} style={{ padding: 6, minWidth: 82, overflowWrap: "anywhere" }}><Mark color={rowColors[i] ?? segmentColor(i)} />{label}</th>)}<th scope="col" style={cell}>综合胜率</th></tr></thead>
      <tbody>{spec.rows.map((row, i) => {
        const records = spec.rows.map((opponent, j) => i === j ? emptyCount : headToHead(row, opponent, spec.measures));
        const overall = records.reduce((a, b) => ({ wins: a.wins + b.wins, losses: a.losses + b.losses, ties: a.ties + b.ties }), emptyCount);
        return <tr key={i}><th scope="row" style={{ textAlign: "left", minWidth: 100, overflowWrap: "anywhere" }}><Mark color={rowColors[i] ?? segmentColor(i)} />{rowLabels[i]}</th>
          {records.map((record, j) => i === j ? <td key={j} style={cell} aria-label="自身">—</td> : result(record, j))}
          {result(overall, records.length)}
        </tr>;
      })}</tbody>
    </table></div>
  </Figure>;
}
