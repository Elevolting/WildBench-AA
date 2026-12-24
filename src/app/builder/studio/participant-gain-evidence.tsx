"use client";
import {useState} from "react";
import {gainAssayFields,gainFieldNames,readGainClaim,type GainOption,type GainClaim,type GainQuantity} from "../../../shared/participant-gain";
type TextKey="benchmark"|"version"|"split"|"taskSet"|"samples"|"sampleCount"|"metric"|"unit"|"aggregation"|"protocol";
const empty:Record<TextKey,string>={benchmark:"",version:"",split:"",taskSet:"",samples:"",sampleCount:"",metric:"",unit:"",aggregation:"",protocol:""};

export function GainEvidenceEditor({side,option,saved,apply,clear}:{side:string;option:GainOption;saved?:GainClaim;apply:(claim:GainClaim)=>void;clear:()=>void}){
  const [fields,setFields]=useState<Record<TextKey,string>>(()=>saved?{...saved.assay,sampleCount:String(saved.assay.sampleCount)}:{...empty,...option.existingAssay,sampleCount:option.existingAssay?.sampleCount===undefined?"":String(option.existingAssay.sampleCount),metric:option.metric,unit:option.unit});
  const [quantity,setQuantity]=useState<GainQuantity>(saved?.assay.quantity??"score"),[scope,setScope]=useState<GainClaim["scope"]>(saved?.scope??"unspecified");
  const [ref,setRef]=useState(saved?.measurementRef??""),[value,setValue]=useState(saved?String(saved.record.value):""),[err,setErr]=useState("");
  function edit(fn:()=>void){clear();setErr("");fn();}
  function register(){try{
    if(option.state!=="registered"||option.value===null||option.edited||option.original!==undefined&&option.original!==option.value)throw new Error("该行缺测、未参、配置不绑定或现值不是原测；不能登记成同一测量。");
    if(value.trim()!==String(option.value))throw new Error("请按来源中这条记录的真实原数核对；不换算，不以零补空。");
    if(!/^[1-9]\d{0,15}$/.test(fields.sampleCount))throw new Error("请填写本次实际样本数（正整数）及具体样本集合标识。");
    const c=readGainClaim({level:"author",record:{...option.record,value:option.value},assay:{...fields,sampleCount:Number(fields.sampleCount),better:option.better,quantity},scope,measurementRef:ref});
    for(const k of ["benchmark","version","taskSet","samples","sampleCount"] as const)if(option.existingAssay?.[k]!==undefined&&c.assay[k]!==option.existingAssay[k])throw new Error("声明与原记录已有的"+gainFieldNames[k]+"不同，不能覆盖。");
    apply(c);setErr("");
  }catch(e){setErr(e instanceof Error?e.message:"未能登记本条原测。");}}
  return <details><summary>{side}：{saved?"已登记作者口径（未独核）":"逐项登记这条原测的依据"}</summary>
    <p>各自核对原报告的具体行／测次。不能以相同链接、同一样本数或显示后缀代替原始依据。编辑任一项后须重新登记。</p>
    <label>实际测次或报告定位（{side}）<input maxLength={512} value={ref} onChange={e=>edit(()=>setRef(e.target.value))}/></label>
    <label>核对原数（{side}）<input inputMode="decimal" placeholder={option.value===null?"缺测":String(option.value)} value={value} onChange={e=>edit(()=>setValue(e.target.value))}/></label>
    {gainAssayFields.filter((k):k is TextKey=>k!=="quantity"&&k!=="better").map(k=><label key={k}>{gainFieldNames[k]}（{side}）{option.existingAssay&&Object.hasOwn(option.existingAssay,k)?" · 已登记原字段":""}
      <input value={fields[k]} readOnly={!!option.existingAssay&&Object.hasOwn(option.existingAssay,k)} maxLength={240} onChange={e=>{const text=e.currentTarget.value;edit(()=>setFields(f=>({...f,[k]:text})));}}/></label>)}
    <p>原登记方向：{option.better==="higher"?"越高越好":"越低越好"}。原单位{option.unit?"："+option.unit:"未登记；新填单位仅为作者声明"}。</p>
    <label>指标类别（{side}）<select value={quantity} onChange={e=>{const q=e.currentTarget.value as GainQuantity;edit(()=>{setQuantity(q);setScope("unspecified");});}}>
      <option value="score">得分／质量</option><option value="cost">实际调用成本</option><option value="time">实测耗时</option></select></label>
    <label>观测范围（{side}）<select value={scope} onChange={e=>{const v=e.currentTarget.value as GainClaim["scope"];edit(()=>setScope(v));}}>
      <option value="unspecified">尚未登记</option>
      {quantity==="score"?<option value="result">此条实际评测结果</option>:quantity==="cost"?<option value="all-actual-calls">该条记录的全部实际调用（含全部成员）</option>:<option value="end-to-end">从任务开始到最终结果的端到端实测</option>}
      <option value="partial">仅部分／分阶段，不能算完整增益</option></select></label>
    {quantity==="cost"&&<p>单位请按原登记「币种/分母」，例如 USD/task；不作汇率及分母换算。</p>}
    <button type="button" onClick={register}>我已分别核对原测，登记{side}依据</button>{err&&<p role="alert">{err}</p>}
  </details>;
}
