import { useRef, useState } from "react";
import builderStyles from "../builder.module.css";
import fieldStyles from "../editor-fields.module.css";
import styles from "./library.module.css";
import type { XYChartSpec } from "../../../shared/charts/chart-spec";
import { DateField, NumericTextInput } from "./chart-edit-inputs";

const observationsPerPage = 20;

function useObservationPage(rows: readonly unknown[]) {
  const [page,setPage]=useState(0);
  const [keys,setKeys]=useState(()=>rows.map((_,i)=>i));
  const nextKey=useRef(keys.length);
  const pageNow=Math.min(page,Math.max(0,Math.ceil(rows.length/observationsPerPage)-1));
  function append() {
    setKeys([...keys,nextKey.current++]);setPage(Math.floor(rows.length/observationsPerPage));
  }
  function remove(index:number) {
    setKeys(keys.filter((_,j)=>index!==j));
  }
  return {pageNow,setPage,keys,append,remove};
}

function ObservationPage({total,page,setPage}: {total:number;page:number;setPage:(page:number)=>void}) {
  return <nav className={`${fieldStyles.toolRow} ${styles.observationPagination}`} aria-label="原始观测分页">
    <button type="button" className={builderStyles.chipBtn} disabled={page===0} onClick={()=>setPage(page-1)}>上一页观测</button>
    <span aria-live="polite">第 {page+1} 页 · 每页 20 条 · 共 {total} 条</span>
    <button type="button" className={builderStyles.chipBtn} disabled={(page+1)*observationsPerPage>=total} onClick={()=>setPage(page+1)}>下一页观测</button>
  </nav>;
}

export function ThresholdObservationFields({draft,onChange}: {
  draft:XYChartSpec & {thresholdHistory:NonNullable<XYChartSpec["thresholdHistory"]>};
  onChange:(next:XYChartSpec)=>void;
}) {
  const source=draft.thresholdHistory;
  const {pageNow,setPage,keys,append,remove}=useObservationPage(source.observations);
  type Row=typeof source.observations[number];
  const change=(i:number,next:Partial<Row>)=>onChange({...draft,thresholdHistory:{...source,
    observations:source.observations.map((row,j)=>i===j?{...row,...next}:row)}});
  return <section className={fieldStyles.editorSection} aria-label="阶梯原始观测编辑">
    <h3>编辑阶梯原始观测</h3><p>更改原始观测或门槛后重新推导阶梯，不删除原始观测与引用。</p>
    <label>门槛指标名<input value={source.indexName??""} onChange={e=>onChange({...draft,thresholdHistory:{...source,indexName:e.target.value||undefined}})}/></label>
    <div>{source.thresholds.map((threshold,i)=><label key={i}>门槛 {i+1}
      <NumericTextInput value={threshold} label={`门槛 ${i+1}`} format="number" onChange={value=>onChange({...draft,thresholdHistory:{...source,
        thresholds:source.thresholds.map((t,j)=>i===j?value??Number.NaN:t)}})} />
      <button type="button" disabled={source.thresholds.length===1}
        onClick={()=>onChange({...draft,thresholdHistory:{...source,thresholds:source.thresholds.filter((_,j)=>j!==i)}})}>移除门槛 {i+1}</button>
    </label>)}</div>
    <button type="button" disabled={source.thresholds.length>=64}
      onClick={()=>onChange({...draft,thresholdHistory:{...source,thresholds:[...source.thresholds,0]}})}>添加门槛</button>
    <button type="button" disabled={source.observations.length>=10000} onClick={()=>{
      append();
      onChange({...draft,thresholdHistory:{...source,observations:[...source.observations,
        {name:"",provider:"",series:"原始观测",x:Number.NaN,y:Number.NaN,progress:Number.NaN}]}});
    }}>添加阶梯观测</button>
    <ObservationPage total={source.observations.length} page={pageNow} setPage={setPage} />
    <div className={fieldStyles.editorTableWrap}><table className={fieldStyles.editorTable}><thead><tr>
      {["名称","厂商","系列","UTC 日期","数值","能力进度","操作"].map(x=><th key={x} scope="col">{x}</th>)}
    </tr></thead><tbody>{source.observations.slice(pageNow*observationsPerPage,(pageNow+1)*observationsPerPage).map((row,local)=>{
      const i=pageNow*observationsPerPage+local;
      return <tr key={keys[i]}>
        {(["name","provider","series"] as const).map((k,n)=><td key={k}><input value={row[k]} required
          aria-label={`观测 ${i+1} ${["名称","厂商","系列"][n]}`} onChange={e=>change(i,{[k]:e.target.value})}/></td>)}
        <td><DateField value={row.x} label={`观测 ${i+1} 日期`} required onChange={value=>change(i,{x:value??Number.NaN})}/></td>
        <td><NumericTextInput value={row.y} label={`观测 ${i+1} 数值`} format={draft.y.format} onChange={value=>change(i,{y:value??Number.NaN})}/></td>
        <td><NumericTextInput value={row.progress} label={`观测 ${i+1} 能力进度`} format="number" onChange={value=>change(i,{progress:value??Number.NaN})}/></td>
        <td><button type="button" disabled={source.observations.length===1} onClick={()=>{
          remove(i);onChange({...draft,thresholdHistory:{...source,observations:source.observations.filter((_,j)=>i!==j)}});
        }}>移除观测 {i+1}</button></td>
      </tr>;
    })}</tbody></table></div>
  </section>;
}

export function CalibrationObservationFields({draft,onChange}:{
  draft:XYChartSpec & {calibrationObservations:NonNullable<XYChartSpec["calibrationObservations"]>};
  onChange:(next:XYChartSpec)=>void;
}){
  const observations=draft.calibrationObservations;
  const {pageNow,setPage,keys,append,remove}=useObservationPage(observations);
  type Row=typeof observations[number];
  const change=(i:number,next:Partial<Row>)=>onChange({...draft,calibrationObservations:observations.map((row,j)=>i===j?{...row,...next}:row)});
  return <section className={fieldStyles.editorSection} aria-label="校准原始观测编辑">
    <h3>编辑校准原始观测</h3><p>置信度用 0 到 1。拒答与错误分开保存，分箱结果在应用后重新计算。</p>
    <button type="button" disabled={observations.length>=20000} onClick={()=>{
      append();
      onChange({...draft,calibrationObservations:[...observations,{name:"",provider:"",series:"",benchmark:"",confidence:Number.NaN,correct:null}]});
    }}>添加校准观测</button>
    <ObservationPage total={observations.length} page={pageNow} setPage={setPage} />
    <div className={fieldStyles.editorTableWrap}><table className={fieldStyles.editorTable}><thead><tr>
      {["名称","厂商","系列","基准","置信度","结果","操作"].map(x=><th key={x} scope="col">{x}</th>)}
    </tr></thead><tbody>{observations.slice(pageNow*observationsPerPage,(pageNow+1)*observationsPerPage).map((row,local)=>{
      const i=pageNow*observationsPerPage+local;
      return <tr key={keys[i]}>
        {(["name","provider","series","benchmark"] as const).map((k,n)=><td key={k}><input value={row[k]} required
          aria-label={`观测 ${i+1} ${["名称","厂商","系列","基准"][n]}`} onChange={e=>change(i,{[k]:e.target.value})}/></td>)}
        <td><NumericTextInput value={row.confidence} label={`观测 ${i+1} 置信度`} format="number" onChange={value=>change(i,{confidence:value??Number.NaN})}/></td>
        <td><select aria-label={`观测 ${i+1} 结果`} value={row.correct===null?"skip":row.correct?"yes":"no"}
          onChange={e=>change(i,{correct:e.target.value==="skip"?null:e.target.value==="yes"})}>
          <option value="skip">拒答</option><option value="yes">正确</option><option value="no">错误</option></select></td>
        <td><button type="button" disabled={observations.length===1} onClick={()=>{
          remove(i);onChange({...draft,calibrationObservations:observations.filter((_,j)=>i!==j)});
        }}>移除观测 {i+1}</button></td>
      </tr>;
    })}</tbody></table></div>
  </section>;
}
