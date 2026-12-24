import {CoordinateTickFigure,coordinateX,coordinateY} from "./coordinate-tick-figure";
import { nativeAxisSummary, nativeExactValue as exact, nativeQuantity } from "../../../shared/charts/native-unit-display";
import { nativeAxisCaption } from "../../../shared/figure-frame";
import { paintValue, type FigureStyle } from "../../../shared/figure-style";
import { bubbleProjection, bubbleZeroAreaNotice } from "../../../shared/charts/area-bubble";
import { type AreaBubbleChartSpec } from "../../../shared/charts/chart-spec";
import s from "./area-bubble.module.css";

const keys=["X","Y","面积"] as const;
function AxisLabel({axis}:{axis:AreaBubbleChartSpec["x"]}) {
  const label=nativeAxisCaption(axis), u=axis.unit;
  const tail=u && [`（${u}）`,`(${u})`,u].find(s=>label.endsWith(s));
  // Only group the exact authored glyphs; never rewrite a historical label.
  return tail ? <>{label.slice(0,-tail.length)}<span className={s.unit}>{tail}</span></> : <>{label}</>;
}
function Amount({channel,value,axis}:{channel:typeof keys[number];value:number|null;axis:AreaBubbleChartSpec["x"]}) {
  const n=exact(value,axis);
  return <td role="cell" data-long-scalar={n.length>6 || undefined}><span className={s.key} aria-hidden="true">{channel}</span><span>{n}</span></td>;
}
const plotX=(f:number)=>coordinateX("bubble",f),plotY=(f:number)=>coordinateY("bubble",f);
function Shapes({ projection, ink }: { projection: ReturnType<typeof bubbleProjection>; ink: string }) {
  // Paint larger circles underneath; equal coordinates retain independent
  // observation IDs and exact values in the adjacent table.
  const points = [...projection.points].sort((a,b) => b.radius - a.radius);
  return <>{points.map(({ row, x, y, radius }) => {
    const px=plotX(x),py=plotY(y);
    return row.area === 0 ? <path key={row.id} data-observation={row.id} data-zero="true"
      d={`M${px-3.5} ${py} h7 M${px} ${py-3.5} v7`} stroke={ink} strokeWidth="1.6" fill="none">
      <title>{`${row.name} · ${row.provider}：面积 0`}</title></path>
      : <circle key={row.id} data-observation={row.id} cx={px} cy={py} r={radius*21} fill={ink} fillOpacity=".50" stroke={ink} strokeWidth=".75">
        <title>{`${row.name} · ${row.provider}：X ${row.x}、Y ${row.y}、面积量 ${row.area}`}</title></circle>;
  })}</>;
}
export function AreaBubbleThumbnail({ spec }: { spec: AreaBubbleChartSpec }) {
  const p = bubbleProjection(spec.rows,spec.x.reversed,spec.y.reversed);
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 500 250" className={s.thumbnail}><Shapes projection={p} ink="currentColor"/></svg>;
}
export function AreaBubbleView({ spec, style }: { spec: AreaBubbleChartSpec; style?: FigureStyle }) {
  const p = bubbleProjection(spec.rows,spec.x.reversed,spec.y.reversed);
  const ink = paintValue(style,"accent") ?? "#7c3aed";
  return <section aria-label="面积气泡图" data-testid="editable-area-bubble" className={s.figure}>
    <p>{([["X",spec.x],["Y",spec.y],["圆面积",spec.measure]] as const).map(([channel,m],i)=><span key={channel}>
      {i>0 ? "；" : ""}<strong>{channel} · {nativeAxisSummary(m)}</strong> · {m.better==="lower"?"越低越好":"越高越好"}</span>)}</p>
    <p>圆面积与原值成正比（并非半径），不按优劣反转；十字为有效零。缺坐标或面积的不绘点，明细保留。坐标相同可重叠。</p>
    {p.domain ? <>
      <CoordinateTickFigure kind="bubble" domain={p.domain} xAxis={spec.x} yAxis={spec.y} title={spec.title} label="X 与 Y 定位，圆面积表达第三个量；精确数据见明细" className={s.plot}>
        <Shapes projection={p} ink={ink}/>
      </CoordinateTickFigure>
      <p>X（左 → 右）：{exact(spec.x.reversed?p.domain.maxX:p.domain.minX,spec.x)} → {exact(spec.x.reversed?p.domain.minX:p.domain.maxX,spec.x)}；
        Y（下 → 上）：{exact(spec.y.reversed?p.domain.maxY:p.domain.minY,spec.y)} → {exact(spec.y.reversed?p.domain.minY:p.domain.maxY,spec.y)}。{" "}
        {bubbleZeroAreaNotice(p) ?? ("最大圆面积对应 "+nativeQuantity(p.maxArea,spec.measure))}。</p>
    </> : <p>当前没有坐标与面积都齐全的观测。</p>}
    <p>共 {spec.rows.length} 条 · 已绘 {p.points.length} 条 · 缺项未绘 {p.omitted} 条。</p>
    <div className={s.detail}><table role="table" className={s.data} data-png-measure-table=""><caption>原观测明细</caption><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">名称 · 厂商</th>
      {[spec.x,spec.y,spec.measure].map((m,i) => <th role="columnheader" scope="col" key={i}>{keys[i]} · <AxisLabel axis={m}/></th>)}</tr></thead>
      <tbody role="rowgroup">{spec.rows.map(r => <tr key={r.id} role="row"><th role="rowheader" scope="row">{r.name} · {r.provider}</th>
        <Amount channel="X" axis={spec.x} value={r.x}/><Amount channel="Y" axis={spec.y} value={r.y}/><Amount channel="面积" axis={spec.measure} value={r.area}/></tr>)}</tbody>
    </table></div>
  </section>;
}
