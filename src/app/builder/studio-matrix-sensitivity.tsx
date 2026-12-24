import { useStylePreview } from "./chart-library/chart-preview";
import { MatrixImageNotice } from "./studio/_matrix/matrix-image-notice";
import { useMemo, useState } from "react";
import { formatExactValue, type ChartMeasure, type MetricChartSpec } from "../../shared/charts/chart-spec";
import { figureSurface, figureEdge } from "./figure-paint";
import { paintValue, type FigureStyle } from "../../shared/figure-style";
import type { MatrixSensitivitySettings } from "../../shared/matrix-presentation";
import { prepareSensitivity, sensitivityEnvelope, sensitivityLeaders, sensitivityScore, type SensitivityRow } from "./matrix-sensitivity";
import type { MatrixParticipation } from "./matrix-store";
import { sensitivityMeasures } from "../../shared/matrix-chart-selections";
import styles from "./matrix-sensitivity.module.css";

interface Props {
  figureStyle?: FigureStyle;
  spec: MetricChartSpec;
  rowLabels: readonly string[];
  dark: boolean;
  participation: MatrixParticipation;
  settings: MatrixSensitivitySettings | undefined;
  onChange: (settings: MatrixSensitivitySettings) => void;
}

interface MeasureChoice {
  column: number;
  measure: ChartMeasure;
}

const ticks = [0, 0.25, 0.5, 0.75, 1];
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 4 });
const points = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const x = (weight: number) => 46 + 424 * weight;
const y = (score: number) => 150 - 126 * score;

function weightJunctionLabels(junctions: readonly { point: number }[]) {
  const groups = new Map<string, number[]>();
  for (const { point } of junctions) {
    const label = percent.format(point);
    const group = groups.get(label);
    if (group) group.push(point);
    else groups.set(label, [point]);
  }
  const labels = new Map<number, string>();
  for (const [label, group] of groups) {
    let formatted = group.map(() => label);
    for (let digits = 5; new Set(formatted).size < group.length; digits++) {
      const precise = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: digits });
      formatted = group.map(point => precise.format(point));
    }
    group.forEach((point, index) => labels.set(point, formatted[index]));
  }
  return labels;
}

function leaderNames(leaders: readonly SensitivityRow[], rowLabels: readonly string[]): string {
  return leaders.map(row => rowLabels[row.index]).join("、");
}

export function MatrixSensitivityView(props: Props) {
  const sample = useStylePreview();
  const selection = sensitivityMeasures(props.spec.measures, props.settings);
  if (!selection) return <MatrixImageNotice id={sample ? undefined : "studio-matrix-sensitivity-unavailable"}>至少需要两个不同的评测指标。</MatrixImageNotice>;
  return <SensitivityComparison {...props} {...selection} />;
}

function SensitivityComparison({ spec, rowLabels, dark, figureStyle, participation, settings, onChange, choices, a, b }: Props & {
  choices: readonly MeasureChoice[];
  a: MeasureChoice;
  b: MeasureChoice;
}) {
  const sample = useStylePreview();
  const tokens = figureSurface(dark, figureStyle);
  const committed = settings?.weightA ?? 50;
  const [previousWeight, setPreviousWeight] = useState(committed);
  const [weight, setWeight] = useState(committed);
  if (previousWeight !== committed) {
    setPreviousWeight(committed);
    setWeight(committed);
  }
  const pool = useMemo(() => prepareSensitivity(spec, participation, a.column, b.column), [spec, participation, a.column, b.column]);
  const envelope = useMemo(() => pool.rows.length >= 2 ? sensitivityEnvelope(pool.rows) : null, [pool.rows]);
  const junctionLabels = useMemo(() => weightJunctionLabels(envelope?.junctions ?? []), [envelope]);
  const sole = pool.rows.length === 1 ? pool.rows[0] : null;
  const metricA = a.measure.label;
  const metricB = b.measure.label;
  const weightRatio = weight / 100;
  const current = envelope ? sensitivityLeaders(pool.rows, weightRatio) : null;
  const scored = [...pool.rows].sort((left, right) => sensitivityScore(right, weightRatio) - sensitivityScore(left, weightRatio));
  const authored = paintValue(figureStyle, "accent");
  const accent = authored ?? (dark ? "#c4b5fd" : "#6d28d9");
  const edge = authored && figureEdge(figureStyle, authored, tokens.surface);
  const curve = envelope?.junctions.map(({ point, score }) => `${x(point)},${y(score)}`).join(" ");

  function commitWeight() {
    if (weight !== committed) onChange({ metricA, metricB, weightA: weight });
  }

  return <div id={sample ? undefined : "studio-matrix-weight-sensitivity"} className={styles.view} style={{ color: tokens.ink }}>
    {!sample && <div className={styles.controls} data-export-exclude="true">
      <label>指标 A<select id="studio-sensitivity-metric-a" value={metricA} onChange={event => onChange({ metricA: event.target.value, metricB, weightA: weight })}>
        {choices.map(({ measure }) => <option key={measure.label} disabled={measure.label === metricB}>{measure.label}</option>)}
      </select></label>
      <label>指标 B<select id="studio-sensitivity-metric-b" value={metricB} onChange={event => onChange({ metricA, metricB: event.target.value, weightA: weight })}>
        {choices.map(({ measure }) => <option key={measure.label} disabled={measure.label === metricA}>{measure.label}</option>)}
      </select></label>
      <label className={styles.slider}>指标 A 权重<input id="studio-sensitivity-weight-a" type="range" min={0} max={100} step={1} value={weight}
        aria-valuetext={`A ${weight}%，B ${100 - weight}%`} onChange={event => setWeight(Number(event.target.value))}
        onPointerUp={commitWeight} onKeyUp={commitWeight} onBlur={commitWeight} /></label>
    </div>}
    <p className={styles.summary} id={sample ? undefined : "studio-sensitivity-weights"}><b>A {metricA} · {weight}%</b><b>B {metricB} · {100 - weight}%</b></p>
    <p className={styles.note} style={{ color: tokens.muted }} id={sample ? undefined : "studio-sensitivity-coverage"}>
      共同参评且两项有值 {pool.rows.length}/{spec.rows.length} 个可见对象 · 参评不足 {pool.excluded} 个 · 参评但缺测 {pool.missing} 个
    </p>
    <p className={styles.note} style={{ color: tokens.muted }}>
      两项分别按共同样本的优劣方向归一化至 0–100，再按试验权重合成。A 越{a.measure.better === "higher" ? "高" : "低"}越好，B 越{b.measure.better === "higher" ? "高" : "低"}越好。试验权重单独保存。
    </p>
    {envelope && (pool.constantA || pool.constantB) && <p className={styles.note} id={sample ? undefined : "studio-sensitivity-constant"}>
      {[pool.constantA && "A", pool.constantB && "B"].filter(Boolean).join("、")} 的原值全相同，统一记作 50 分，在共同样本中无区分度。
    </p>}
    {current && envelope ? <>
      <p id={sample ? undefined : "studio-sensitivity-leaders"} className={styles.leaders} aria-live="polite">
        <strong>{current.leaders.length > 1 ? "并列榜首" : "榜首"} · {points.format(current.score * 100)} 分</strong>
        {current.leaders.map(row => <span key={row.index}>
          {rowLabels[row.index]} · A {formatExactValue(row.rawA, a.measure.format)} · B {formatExactValue(row.rawB, b.measure.format)}
        </span>)}
      </p>
      <svg role="img" aria-label="A 权重从 0% 到 100% 时的最高得分" id={sample ? undefined : "studio-sensitivity-plot"} className={styles.plot} viewBox="0 0 496 198">
        <text x={x(0)} y={13} fill={tokens.inkSecondary}>最高得分</text>
        {ticks.map(tick => <g key={tick} fill={tokens.muted}>
          <line x1={x(0)} x2={x(1)} y1={y(tick)} y2={y(tick)} stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
          <line x1={x(tick)} x2={x(tick)} y1={y(0)} y2={y(1)} stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
          <text x={x(0) - 9} y={y(tick) + 4} textAnchor="end">{tick * 100}</text>
          <text x={x(tick)} y={173} textAnchor="middle">{percent.format(tick)}</text>
        </g>)}
        <text x={x(.5)} y={190} textAnchor="middle" fill={tokens.inkSecondary}>A 的权重</text>
        {edge && <polyline fill="none" stroke={edge} strokeWidth={5} points={curve} />}
        <polyline fill="none" stroke={accent} strokeWidth={3} points={curve} />
        {envelope.tiesAtPoint.map(({ point, score }) => <circle key={point} cx={x(point)} cy={y(score)} r={4} fill={tokens.surface} stroke={accent} strokeWidth={2} />)}
        <line x1={x(weightRatio)} x2={x(weightRatio)} y1={y(0)} y2={y(1)} stroke={tokens.inkSecondary} strokeDasharray="4 4" />
        <circle cx={x(weightRatio)} cy={y(current.score)} r={5} fill={accent} stroke={edge || tokens.surface} strokeWidth={1.5} />
      </svg>
      <table className={styles.table} aria-label="最高得分的权重区间">
        <thead><tr><th scope="col">A 权重区间</th><th scope="col">区间内榜首</th></tr></thead>
        <tbody>{envelope.segments.map(({ start, end, leaders }) => <tr key={start} data-weight-segment={start}>
          <th scope="row">{junctionLabels.get(start)} – {junctionLabels.get(end)}</th>
          <td>{leaderNames(leaders, rowLabels)}{leaders.length > 1 && "（区间内并列）"}</td>
        </tr>)}</tbody>
      </table>
      {envelope.tiesAtPoint.length > 0 && <ul className={styles.ties} aria-label="交汇处并列">
        {envelope.tiesAtPoint.map(({ point, leaders }) => <li key={point} data-weight-tie={point}>A {junctionLabels.get(point)} 并列 · {leaderNames(leaders, rowLabels)}</li>)}
      </ul>}
      {!sample && <details className={styles.details} data-export-exclude="true">
        <summary id="studio-sensitivity-details">查看共同样本原值与得分</summary>
        <div className={styles.scroll}><table className={styles.table}>
          <thead><tr><th scope="col">模型</th><th scope="col">A 原值 / 归一分</th><th scope="col">B 原值 / 归一分</th><th scope="col">加权分</th></tr></thead>
          <tbody>{scored.map(row => <tr key={row.index} data-sensitivity-row={row.index}>
            <th scope="row">{rowLabels[row.index]}</th>
            <td>{formatExactValue(row.rawA, a.measure.format)} / {points.format(row.a * 100)}</td>
            <td>{formatExactValue(row.rawB, b.measure.format)} / {points.format(row.b * 100)}</td>
            <td>{points.format(sensitivityScore(row, weightRatio) * 100)}</td>
          </tr>)}</tbody>
        </table></div>
      </details>}
    </> : sole ? <div id={sample ? undefined : "studio-sensitivity-singleton"} className={styles.leaders} role="status">
      <strong>唯一共同对象 · {rowLabels[sole.index]}</strong>
      <span>A {formatExactValue(sole.rawA, a.measure.format)} · B {formatExactValue(sole.rawB, b.measure.format)}</span>
      <MatrixImageNotice style={{ margin: 0 }}>目前只有一个共同对象，无法比较名次或确定权重切换点。</MatrixImageNotice>
    </div> : <MatrixImageNotice>这两个指标没有符合条件的共同对象。</MatrixImageNotice>}
  </div>;
}
