"use client";

import type { Dispatch, SetStateAction } from "react";
import { nativeFormatNotice, nativeUtcInputNotice } from "../../../shared/charts/native-unit-display";
import { isNativeObservationSpec } from "../../../shared/charts/native-observation-order";
import type { ChartMeasure, ChartSpec, ValueFormat } from "./chart-spec";
import { BenchmarkEditionFields } from "./benchmark-edition-editor";
import builderStyles from "../builder.module.css";

function AxisCard({ title, axis, reversed, linearNumbersOnly = false, linearOnly = false, nativeUnits = false, onChange }: { title: string; axis: ChartMeasure; reversed: boolean; linearNumbersOnly?: boolean; linearOnly?: boolean; nativeUnits?: boolean; onChange: (axis: ChartMeasure) => void }) {
  const note=nativeUnits ? nativeFormatNotice(axis) : "";
  return <fieldset className={builderStyles.editorSection}>
    <legend>{title}</legend>
    <div className={builderStyles.fieldGrid}>
      <label className={builderStyles.field}>标签<input type="text" value={axis.label} onChange={event => onChange({ ...axis, label: event.target.value })} /></label>
      <label className={builderStyles.field}>登记单位（不换算）
        <input type="text" maxLength={32} value={axis.unit ?? ""}
          onChange={event => onChange({ ...axis, unit: event.target.value || undefined })} />
      </label>
      <label className={builderStyles.field}>格式<select value={axis.format} onChange={event => onChange({ ...axis, format: event.target.value as ValueFormat })}>
        <option value="number">数字</option><option value="usd">美元</option><option value="percent">百分比</option>{!linearNumbersOnly && <option value="date">日期</option>}
      </select></label>
      <label className={builderStyles.field}>尺度<select value={axis.scale} onChange={event => onChange({ ...axis, scale: event.target.value as ChartMeasure["scale"] })}>
        <option value="linear">线性</option>{!linearNumbersOnly && !linearOnly && <option value="log">对数</option>}
      </select></label>
      <label className={builderStyles.field}>表现方向<select value={axis.better} onChange={event => onChange({ ...axis, better: event.target.value as ChartMeasure["better"] })}>
        <option value="higher">越高越好</option><option value="lower">越低越好</option>
      </select></label>
      {reversed && <label><input type="checkbox" checked={axis.reversed} onChange={event => onChange({ ...axis, reversed: event.target.checked })} /> 反转坐标轴</label>}
    </div>
    {nativeUnits && axis.format === "date" ? <p role="status">{note || nativeUtcInputNotice}{note && "请核对登记单位。"}</p> : note && <p role="status">{note}可改选“数字”，或核对登记单位。</p>}
  </fieldset>;
}

function TernaryMeasureFields({ measures, onChange }: { measures: readonly ChartMeasure[]; onChange: (measures: ChartMeasure[]) => void }) {
  return <section className={builderStyles.editorSection}><h3>三个组成项</h3>
    <div className={builderStyles.fieldGrid}>
      <label className={builderStyles.field}>所属总量<input id="chart-ternary-component" type="text" maxLength={80}
        value={measures[0].componentOf ?? ""}
        onChange={event => onChange(measures.map(measure => ({ ...measure, componentOf: event.target.value })))} /></label>
      <label className={builderStyles.field}>共同单位<input id="chart-ternary-unit" type="text" maxLength={32}
        value={measures[0].unit ?? ""}
        onChange={event => onChange(measures.map(measure => ({ ...measure, unit: event.target.value })))} /></label>
      {measures.map((measure, index) => <label key={index} className={builderStyles.field}>组成项 {index + 1}
        <input id={`chart-ternary-measure-${index}`} type="text" value={measure.label}
          onChange={event => onChange(measures.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} />
      </label>)}
      <label className={builderStyles.field}>数值格式<select id="chart-ternary-format" value={measures[0].format}
        onChange={event => onChange(measures.map(measure => ({ ...measure, format: event.target.value as ValueFormat })))}>
        <option value="number">数字</option><option value="usd">美元</option><option value="percent">百分比</option>
      </select></label>
    </div>
  </section>;
}

/** Route metric/axis fields only. The parent owns the draft, row IDs, validation
 * and application; controls continue to emit the original functional updates. */
export function ChartMeasureFields({draft,setDraft}:{
  draft:ChartSpec;setDraft:Dispatch<SetStateAction<ChartSpec>>;
}){
  if(draft.kind==="benchmark-editions")return <BenchmarkEditionFields spec={draft}
    onChange={update=>setDraft(current=>current.kind==="benchmark-editions"?update(current):current)}/>;
  if(draft.kind==="ternary")return <TernaryMeasureFields measures={draft.measures}
    onChange={measures=>setDraft(current=>current.kind==="ternary"?{...current,measures}:current)}/>;

  let cards;
  if(draft.kind==="band-line"){
    cards=<div className={builderStyles.metaGrid}>{(["x","measure"] as const).map(key=>
      <div key={key} className={builderStyles.axisCard}>
        <AxisCard title={key==="x"?"X 轴配置（数值或 UTC 日期）":"中值与上下界共用纵轴"} axis={draft[key]}
          nativeUnits reversed linearOnly linearNumbersOnly={key==="measure"}
          onChange={axis=>setDraft(current=>current.kind==="band-line"?{...current,[key]:axis}:current)}/>
      </div>)}</div>;
  }else if(draft.kind==="area-bubble"){
    cards=<div className={builderStyles.metaGrid}>{(["x","y","measure"] as const).map((key,i)=>
      <div key={key} className={builderStyles.axisCard}>
        <AxisCard title={["X 轴配置","Y 轴配置","面积编码"][i]} axis={draft[key]} nativeUnits
          linearNumbersOnly reversed={key!=="measure"}
          onChange={value=>setDraft(current=>current.kind==="area-bubble"?{...current,[key]:value}:current)}/>
      </div>)}</div>;
  }else if("points" in draft){
    cards=<div className={builderStyles.metaGrid}>{(["x","y"] as const).map(key=>
      <div key={key} className={builderStyles.axisCard}>
        <AxisCard title={key==="x"?"X 轴配置":"Y 轴配置"} axis={draft[key]} reversed={true}
          onChange={axis=>setDraft(current=>"points" in current?{...current,[key]:axis}:current)}/>
      </div>)}</div>;
  }else if("measures" in draft){
    cards=<div className={builderStyles.metaGrid}>{draft.measures.map((axis,index)=>
      <div key={index} className={builderStyles.axisCard}>
        <AxisCard title={`指标 ${index+1}`} axis={axis}
          reversed={draft.kind==="baseline"||draft.kind==="paired"||draft.kind==="cumulative"}
          onChange={next=>setDraft(current=>"measures" in current?{...current,measures:current.measures.map((item,i)=>
            i===index?next:current.kind==="paired"?{...item,reversed:next.reversed}:item)}:current)}/>
      </div>)}</div>;
  }else{
    cards=<div className={builderStyles.axisCard}>
      <AxisCard title="指标配置" axis={draft.measure} nativeUnits={isNativeObservationSpec(draft)} reversed={true}
        linearNumbersOnly={draft.kind==="histogram"||draft.kind==="bullet"}
        onChange={axis=>setDraft(current=>"measure" in current?{...current,measure:axis}:current)}/>
    </div>;
  }
  return <section className={builderStyles.editorSection}><h3>坐标轴配置</h3>{cards}</section>;
}
