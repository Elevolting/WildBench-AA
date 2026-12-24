import {CoordinateTickFigure,coordinateX,coordinateY} from "./coordinate-tick-figure";
import { nativeAxisSummary, nativeDisplayFormat, nativeExactValue as exact } from "../../../shared/charts/native-unit-display";
import { paintValue, type FigureStyle } from "../../../shared/figure-style";
import { bandPartialScaleNotice, bandProjection } from "../../../shared/charts/band-line";
import { bandXAxisLabel as xLabel, bandXDisplay } from "../../../shared/charts/band-x-display";
import { type BandLineChartSpec, type ChartMeasure } from "../../../shared/charts/chart-spec";
import s from "./band-line.module.css";
const x=(f:number)=>coordinateX("band",f),y=(f:number)=>coordinateY("band",f);
const preference=(m:ChartMeasure)=>m.format==="date"?(m.better==="lower"?"较早优先":"较晚优先"):(m.better==="lower"?"越低越好":"越高越好");
function BandX({value,axis}:{value:number;axis:ChartMeasure}){
  const v=bandXDisplay(value,nativeDisplayFormat(axis));
  if(v.kind==="scalar")return <span className={s.scalar}>{v.text}</span>;
  return <time dateTime={v.iso} className={s.utc}><span>{v.day}</span>{v.clock && <><wbr/><span>{v.clock}</span></>}</time>;
}
function DetailNumber({label,value,axis}:{label:string;value:number|null;axis:ChartMeasure}){
  const text=exact(value,axis);
  return <td role="cell" data-long-number={text.length>6 || undefined}><span className={s.mobileLabel} aria-hidden="true">{label}</span><span className={s.scalar}>{text}</span></td>;
}
function Shapes({ projection:p, ink }: {projection:ReturnType<typeof bandProjection>;ink:string}) {
  return <>
    {p.bands.map((part,i) => {
      if (part.length===1) {
        const v=part[0], a=x(v.x), lo=y(v.low), hi=y(v.high);
        return <path data-band={i} key={v.id} d={`M${a} ${lo} V${hi} M${a-2.5} ${lo} H${a+2.5} M${a-2.5} ${hi} H${a+2.5}`}
          fill="none" stroke={ink} strokeWidth="1.5" />;
      }
      const vertices=[...part.map(v=>[x(v.x),y(v.high)]),...[...part].reverse().map(v=>[x(v.x),y(v.low)])];
      return <polygon key={part[0].id} data-band={i} points={vertices.map(pt=>pt.join(",")).join(" ")} fill={ink} fillOpacity=".2" stroke={ink} strokeWidth=".7"/>;
    })}
    {p.lines.map((part,i)=><g key={part[0].id} data-line={i}>
      {part.length>1 && <polyline points={part.map(pt=>x(pt.x)+","+y(pt.y)).join(" ")} fill="none" stroke={ink} strokeWidth="2"/>}
      {part.map(pt=><circle key={pt.id} data-observation={pt.id} cx={x(pt.x)} cy={y(pt.y)} r="2.8" fill={ink}/>)}
    </g>)}
  </>;
}
export function BandLineThumbnail({spec}:{spec:BandLineChartSpec}) {
  const p=bandProjection(spec.rows,spec.x.reversed,spec.measure.reversed);
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 500 240" className={s.thumbnail}><Shapes projection={p} ink="currentColor"/></svg>;
}
export function BandLineView({spec,style}:{spec:BandLineChartSpec; style?:FigureStyle}) {
  const p=bandProjection(spec.rows,spec.x.reversed,spec.measure.reversed);
  const partialNote=bandPartialScaleNotice(p);
  const ink=paintValue(style,"accent") ?? "#7c3aed";
  return <section className={s.figure} aria-label="区间带折线" data-testid="editable-band-line">
    <p><strong>X · {nativeAxisSummary(spec.x,xLabel(spec.x))}</strong> · {preference(spec.x)}；<strong>Y · {nativeAxisSummary(spec.measure)}</strong> · {preference(spec.measure)}</p>
    <p>中线为中值，阴影为已登记的上下界；单点区间用须线。图按 X 升序连线，原记录顺序不改。
      缺中值断中线，缺任一界断区间带；标记「此前断开」则两者均断开。</p>
    {p.domain ? <>
      <CoordinateTickFigure kind="band" domain={p.domain} xAxis={spec.x} yAxis={spec.measure} title={spec.title} label="区间带和中线；逐条原观测、缺测和断点见下方明细" className={s.plot}>
        <Shapes projection={p} ink={ink}/>
      </CoordinateTickFigure>
      <p>X（左 → 右）：<BandX value={spec.x.reversed?p.domain.maxX:p.domain.minX} axis={spec.x}/> → <BandX value={spec.x.reversed?p.domain.minX:p.domain.maxX} axis={spec.x}/>；
        Y（下 → 上）：{exact(spec.measure.reversed?p.domain.maxY:p.domain.minY,spec.measure)} → {exact(spec.measure.reversed?p.domain.minY:p.domain.maxY,spec.measure)}。</p>
      {partialNote && <p>{partialNote}</p>}
    </> : <p>{partialNote || "没有可定位的纵值，中线与区间带不绘制。"}</p>}
    <p>{spec.rows.length} 条原观测 · 中值连续段 {p.lines.length} · 区间连续段 {p.bands.length}。</p>
    <div className={s.detail}><table role="table" className={s.data} data-png-measure-table=""><caption>原观测（作者录入顺序{spec.x.format==="date"?"；UTC 零点仅显示日期":""}）</caption>
      <thead role="rowgroup"><tr role="row">
        {["名称 · 厂商","X · "+xLabel(spec.x),"下界","中值","上界","此前断开"].map((t,i)=><th key={i} role="columnheader" scope="col">{t}</th>)}
      </tr></thead>
      <tbody role="rowgroup">{spec.rows.map(r=><tr key={r.id} role="row"><th role="rowheader" scope="row">{r.name} · {r.provider}</th>
        <td role="cell" className={s.xValue}><span className={s.mobileLabel} aria-hidden="true">X · {xLabel(spec.x)}</span><BandX value={r.x} axis={spec.x}/></td>
        <DetailNumber label="下界" value={r.low} axis={spec.measure}/><DetailNumber label="中值" value={r.value} axis={spec.measure}/><DetailNumber label="上界" value={r.high} axis={spec.measure}/>
        <td role="cell" className={s.gap}><span className={s.mobileLabel} aria-hidden="true">此前断开</span>{r.breakBefore?"是":"否"}</td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}
