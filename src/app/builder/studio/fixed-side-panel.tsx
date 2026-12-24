"use client";
import { useState } from "react";
import { fixedSideRows,readFixedChoice,writeFixedChoice,type FixedSelection } from "../../../shared/participant-fixed-side";
import { participantCaption,participantLabelScope } from "../../../shared/participant-display";
import { downloadJson } from "../download-json";
import {FixedSideCreateControl,fixedControlKey} from "./fixed-side-create-control";
import type {FixedTarget} from "./fixed-side-source-target";
import styles from "./fixed-side-panel.module.css";
import controls from "../builder.module.css";
import { ChevronDown } from "lucide-react";

function unitOf(m:{unit:string;measure?:{format:string}}){return m.unit || (m.measure?.format==="percent"?"%":m.measure?.format==="usd"?"USD":m.measure?.format==="date"?"UTC 毫秒":"");}
const states={registered:"已登记原值",missing:"缺测","not-entered":"未参评",unbound:"原测配置不符","no-source":"无来源记录","choose-run":"须选择来源行／测次"};
export function FixedSidePanel({begin}:{begin:()=>FixedTarget}){
  const [target,setTarget]=useState<FixedTarget>(),[choice,setChoice]=useState<FixedSelection>();
  const [file,setFile]=useState(""),[error,setError]=useState("");
  function close(){setTarget(undefined);setChoice(undefined);setFile("");setError("");}
  function open(){try{
    const t=begin(),anchor=t.source.roster.find(r=>r.participant.members.length===2),metric=t.source.metrics[0];
    if(!anchor||!metric)throw new Error("当前可见来源没有两成员组合或可选原指标。");
    setTarget(t);setChoice({anchorRowId:anchor.rowId,slot:0,columnId:metric.id,picks:[]});setError("");
  }catch(e){setError(e instanceof Error?e.message:"无法打开来源。");}}
  function act(fn:()=>void){try{if(!target?.current())throw new Error("原工作库、作品或版本已变化。请关闭后重新打开，不借用新版。");fn();setError("");}
    catch(e){setError(e instanceof Error?e.message:"读取失败。");}}
  const data=target?.source,roster=data?participantLabelScope(data.roster):[],anchor=roster.find(r=>r.rowId===choice?.anchorRowId);
  const output=data&&choice?fixedSideRows(data,choice):[],metric=data?.metrics.find(c=>c.id===choice?.columnId);
  const ids=new Set<string>(),anchors=roster.filter(r=>r.participant.members.length===2&&!ids.has(r.participant.id)&&!!ids.add(r.participant.id));
  return <section className={styles.panel} aria-label="组合固定侧对照">
    <button type="button" id="studio-fixed-side-toggle" className={controls.iconBtn} aria-expanded={Boolean(target)} onClick={target?close:open}>{target?"关闭固定侧对照":"固定一侧，比较实际组合"} <ChevronDown size={14} /></button>
    {target&&data&&choice&&anchor&&metric&&<div className={`${styles.body} ${controls.formControls}`}>
      <h4>固定一侧的组合对照矩阵</h4><p>{data.title} · 来源 v{data.pin.version}。只读可见原行；不同配置不借值，重复记录不平均。未登记完整测量口径不表示可计算增益。</p>
      <label>参照配置<select id="studio-fixed-side-anchor" value={anchor.rowId} onChange={e=>{const id=e.currentTarget.value;act(()=>setChoice({...choice,anchorRowId:id,picks:[]}));}}>
        {anchors.map(r=><option key={r.rowId} value={r.rowId}>{r.name} · {participantCaption(r)}</option>)}</select></label>
      <label>固定成员位置<select value={choice.slot} onChange={e=>{const slot=Number(e.currentTarget.value) as 0|1;act(()=>setChoice({...choice,slot,picks:[]}));}}>
        {anchor.participant.members.map((m,i)=><option key={i} value={i}>固定第{i+1}位：{m.kind==="harness"?"Harness":"模型"} {m.name} · {m.role}{m.effort?" · "+m.effort:""}</option>)}</select></label>
      <label>原指标<select value={choice.columnId} onChange={e=>{const id=e.currentTarget.value;act(()=>setChoice({...choice,columnId:id,picks:[]}));}}>
        {data.metrics.map(m=><option key={m.id} value={m.id}>{m.label}{unitOf(m)?" · "+unitOf(m):""}</option>)}</select></label>
      {metric.displaySuffix&&<small>原稿数值显示后缀：{metric.displaySuffix.trim()}（仅显示设置，不是独立核验的计量口径）。</small>}
      <div className={styles.scroll}><table><caption>{metric.label}{unitOf(metric)?" · "+unitOf(metric):""}（{metric.better==="higher"?"越高越好":"越低越好"}）</caption>
        <thead><tr><th scope="col">参评配置</th><th scope="col">实际登记／状态</th><th scope="col">选用的原记录</th></tr></thead>
        <tbody>{output.map(row=><tr key={row.entrant.participant.id}><th scope="row">{row.entrant.name}<small>{row.caption}</small></th>
          <td>{row.state==="registered"?String(row.value)+(metric.displaySuffix??""):states[row.state]}</td><td>
          {row.records.length>1&&<label>选择原记录<select value={row.selected?JSON.stringify([row.selected.sourceRowId,row.selected.runId]):""}
            onChange={e=>{const v=e.currentTarget.value;act(()=>{const picks=choice.picks.filter(p=>p.participantId!==row.entrant.participant.id);
              const r=row.records.find(r=>JSON.stringify([r.sourceRowId,r.runId])===v);
              if(r)picks.push({participantId:row.entrant.participant.id,sourceRowId:r.sourceRowId,runId:r.runId});setChoice({...choice,picks});});}}>
            <option value="">请选择，不自动取最高</option>
            {row.records.map((r,i)=><option key={JSON.stringify([r.sourceRowId,r.runId])} value={JSON.stringify([r.sourceRowId,r.runId])}>来源 {i+1} · {r.runId} · {r.state==="registered"?String(r.value)+(metric.displaySuffix??""):states[r.state]}</option>)}</select></label>}
          {row.selected?<><span>{row.selected.origin}</span><small>原行：{row.selected.sourceRowId}；测次／行记录：{row.selected.runId}</small></>:row.records.length?"尚未选定":"该配置没有此指标的来源记录"}</td></tr>)}</tbody>
      </table></div>
      <FixedSideCreateControl key={fixedControlKey(target,choice)} target={target} choice={choice}/>
      <p>选择文件只记库、作品版本及行列／测次标识，不含成绩和成员私有设置；不是作品备份，不会改写来源。</p>
      <button type="button" onClick={()=>act(()=>downloadJson(writeFixedChoice(data,choice),"fixed-side-source-v"+data.pin.version+".json"))}>下载本地对照选择 JSON</button>
      <details><summary>从原版本恢复对照选择</summary><label>粘贴选择 JSON<textarea value={file} onChange={e=>setFile(e.currentTarget.value)} /></label>
        <button type="button" disabled={!file} onClick={()=>act(()=>{setChoice(readFixedChoice(data,file));setFile("");})}>核对来源并应用选择</button></details>
    </div>}{error&&<p role="alert">{error}</p>}
  </section>;
}
