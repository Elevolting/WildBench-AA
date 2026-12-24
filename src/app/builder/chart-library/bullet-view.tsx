import { nativeAxisSummary, nativeExactValue } from "../../../shared/charts/native-unit-display";
import { paintValue, type FigureStyle } from "../../../shared/figure-style";
import { bulletScale, type BulletObservation } from "../../../shared/charts/bullet";
import { type BulletChartSpec } from "../../../shared/charts/chart-spec";
import styles from "./bullet.module.css";

type Scale = ReturnType<typeof bulletScale>;
function Marks({ spec, row, scale, ink }: { spec: BulletChartSpec; row: BulletObservation; scale: Scale; ink: string }) {
  // Leave room beyond the domain endpoints, so a 0 or a boundary-aligned
  // target is not cropped by the viewport. Distinguish zero bar from no bar.
  const x = (value: number) => 6 + scale.at(value) * 628;
  return <>
    {spec.bands.map((b, i) => <rect key={i} x={Math.min(x(b.low), x(b.high))} y="5"
      width={Math.abs(x(b.high) - x(b.low))} height="22" fill="currentColor"
      opacity={.10 + .34 * (i + 1) / spec.bands.length}><title>{b.label}</title></rect>)}
    <line x1={x(0)} x2={x(0)} y1="3" y2="29" stroke="currentColor" strokeDasharray="2 2" />
    {row.actual !== null && (row.actual === 0
      ? <circle data-mark="actual-zero" cx={x(0)} cy="16" r="3.5" fill={ink} />
      : <rect data-mark="actual" x={Math.min(x(0), x(row.actual))} y="12" height="8"
        width={Math.abs(x(row.actual) - x(0))} fill={ink} />)}
    {row.target !== null && <path data-mark="target" d={`M${x(row.target)} 2 V30 M${x(row.target) - 3} 2 h6`} stroke="currentColor" strokeWidth="2" fill="none" />}
  </>;
}

export function BulletThumbnail({ spec }: { spec: BulletChartSpec }) {
  const scale = bulletScale(spec.bands, spec.rows, spec.measure.reversed);
  if (!spec.rows.length) return null;
  const row = spec.rows.find(r => r.actual !== null && r.actual !== 0) ?? spec.rows[0];
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 640 34" preserveAspectRatio="none" className={styles.thumbnail}>
    <Marks spec={spec} row={row} scale={scale} ink="currentColor" /></svg>;
}

export function BulletView({ spec, style }: { spec: BulletChartSpec; style?: FigureStyle }) {
  const { measure, rows } = spec;
  const scale = bulletScale(spec.bands, rows, measure.reversed);
  const number = (v: number) => nativeExactValue(v, measure);
  const numberOrMissing = (v: number | null) => v === null ? "缺测" : number(v);
  const ink = paintValue(style, "accent") ?? "#7c3aed";
  return <section aria-label="子弹图" className={styles.figure} data-testid="editable-bullet">
    <p><strong>{nativeAxisSummary(measure)}</strong> · {measure.better === "higher" ? "越高越好" : "越低越好"} · {measure.reversed ? "横轴反向" : "横轴正向"}</p>
    <p>实心条为实际值（点为有效零），刻线为目标。各行用同一尺度；缺测不绘标记，超出背景区段的值仍按实值显示。</p>
    <div className={styles.ends}><span>{number(measure.reversed ? scale.high : scale.low)}</span><span>{number(measure.reversed ? scale.low : scale.high)}</span></div>
    <ol className={styles.rows}>{rows.map(row => <li key={row.id} data-bullet-row={row.id}>
      <div className={styles.detail}><strong>{row.name} · {row.provider}</strong><span>实际 {numberOrMissing(row.actual)} · 目标 {numberOrMissing(row.target)}</span></div>
      <svg viewBox="0 0 640 34" preserveAspectRatio="none" className={styles.plot} role="img" aria-label={`${row.name}：实际 ${numberOrMissing(row.actual)}，目标 ${numberOrMissing(row.target)}`}>
        <Marks spec={spec} row={row} scale={scale} ink={ink}/>
      </svg>
    </li>)}</ol>
    <p>背景区段（按数值升序）：{spec.bands.map(b => `${b.label} ${number(b.low)}～${number(b.high)}`).join("；")}</p>
  </section>;
}
