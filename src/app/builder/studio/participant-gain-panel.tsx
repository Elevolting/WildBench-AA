"use client";
import {GainCreateControl} from "./gain-work-controls";
import {useEffect,useRef,useState} from "react";
import {gainBetween,gainProblemText,type GainOption,type GainClaim} from "../../../shared/participant-gain";
import {gainOptions} from "../../../shared/participant-gain-source";
import {readGainSheet,writeGainSheet} from "../../../shared/participant-gain-file";
import {storageDigest} from "../storage-receipts";
import {downloadJson} from "../download-json";
import {GainEvidenceEditor} from "./participant-gain-evidence";
import {GainFigure} from "./participant-gain-figure";
import type {GainTarget} from "./participant-gain-target";
import styles from "./fixed-side-panel.module.css";
import controls from "../builder.module.css";
import { ChevronDown } from "lucide-react";

interface Choice{key:string;claim?:GainClaim}
export function ParticipantGainPanel({begin}:{begin:()=>GainTarget}){
  const [source,setSource]=useState<{t:GainTarget;rows:GainOption[]}>(),[opening,setOpening]=useState(false),[error,setError]=useState("");
  const [left,setLeft]=useState<Choice>({key:""}),[right,setRight]=useState<Choice>({key:""}),[title,setTitle]=useState("组合相对单项：实测差值"),[file,setFile]=useState(""),[loaded,setLoaded]=useState(0);
  const epoch=useRef(0);useEffect(()=>()=>{epoch.current++;},[]);
  function close(){epoch.current++;setSource(undefined);setOpening(false);setLeft({key:""});setRight({key:""});setFile("");setTitle("组合相对单项：实测差值");setError("");}
  async function open(){const ticket=++epoch.current;setOpening(true);setError("");try{
    const t=begin(),rows=await gainOptions(t.input,storageDigest);if(ticket!==epoch.current)return;
    if(!t.current())throw new Error("来源作品、草稿或版本已变化，请重新打开。");
    setSource({t,rows});
  }catch(e){if(ticket===epoch.current)setError(e instanceof Error?e.message:"不能打开当前作品。");}
    finally{if(ticket===epoch.current)setOpening(false);}}
  function act(f:()=>void){try{if(!source?.t.current())throw new Error("原库、作品或来源版本已变；请重新打开，不借用其他作品的值。");f();setError("");}catch(e){setError(e instanceof Error?e.message:"无法核对来源。");}}
  const a=source?.rows.find(r=>r.key===left.key),b=source?.rows.find(r=>r.key===right.key);
  const verdict=gainBetween(a,b,left.claim,right.claim);
  const state=(r:GainOption)=>r.state==="missing"?"缺测":r.state==="not-entered"?("未参评"+(r.value!==null?"（原登记 "+r.value+"，不计为成绩）":"")):r.state==="unbound"?("配置不绑定"+(r.value!==null?"（当前登记 "+r.value+"）":"")):String(r.value)+(r.displaySuffix??"");
  function field(side:string,solo:boolean,choice:Choice,row:GainOption|undefined,set:(c:Choice)=>void){
    const opts=source!.rows.filter(r=>(r.participant.mode==="solo")===solo);
    return <div><label>{side}原记录<select id={solo ? "studio-gain-baseline" : "studio-gain-combination"} value={choice.key} onChange={e=>{const k=e.currentTarget.value;act(()=>set({key:k}));}}>
      <option value="">逐条选择，不自动配对</option>{opts.map(r=><option key={r.key} value={r.key}>{r.name} · {r.caption} · {r.metric}：{state(r)} · 行／测次 {r.record.run}</option>)}</select></label>
      {!opts.length&&<p>未找到此类具备明确参评身份的可见原记录；不会从同名普通模型补成绩。</p>}
      {row&&<><p>{side}登记原值：{state(row)}。{row.original!==undefined&&row.original!==row.value?"已有原测为 "+row.original+"，当前值不是该次原测。":""}</p>
        <GainEvidenceEditor key={loaded+":"+row.key} side={side} option={row} saved={choice.claim} clear={()=>{if(choice.claim)set({key:choice.key});}}
          apply={claim=>act(()=>set({key:choice.key,claim}))}/></>}
    </div>;
  }
  return <section className={styles.panel} aria-label="组合增益专用图"><button type="button" id="studio-gain-toggle" className={controls.iconBtn} aria-expanded={!!source} onClick={()=>source||opening?close():void open()}>{source||opening?"关闭组合增益图":"组合相对单项：比较实测增益"} <ChevronDown size={14} /></button>
    {source&&<div className={`${styles.body} ${controls.formControls}`}><h4>按实测记录比较组合增益</h4>
      <p>来源：{source.t.input.source.title} · 已存 v{source.t.input.source.pin.version}。只使用明确选定的两条原记录；旧出处不自动成为同口径证明。</p>
      {!source.t.current()&&<p role="status">作品版本或工作库已变；下列只对应打开时的来源。请关闭后重新选择，不保存过期声明。</p>}
      <label>此图标题<input id="studio-gain-title" value={title} maxLength={120} onChange={e=>setTitle(e.target.value)}/></label>
      {field("单项基线",true,left,a,setLeft)}{field("组合",false,right,b,setRight)}
      {verdict.kind==="delta"&&a&&b&&title.trim()?<GainFigure title={title.trim()} left={a} right={b} result={verdict}/>:<p role="status">{verdict.kind==="blocked"?gainProblemText(verdict.reason):"请填写图题。"} 不输出未经支持的增益。</p>}
      {verdict.kind==="delta"&&left.claim&&right.claim&&title.trim()&&<GainCreateControl key={JSON.stringify([title.trim(),left.claim,right.claim])} target={source.t} sheet={{title:title.trim(),baseline:left.claim,combination:right.claim}}/>}
      {left.claim&&right.claim&&<button type="button" onClick={()=>act(()=>downloadJson(writeGainSheet({title:title.trim(),baseline:left.claim!,combination:right.claim!},source.rows),"combination-gain-local.json"))}>下载可编辑本地增益声明 JSON</button>}
      <details><summary>恢复本地增益声明并重新核对原记录</summary><p>本地文件含源库、作品、版本、原行列／测次和作者声明，不属于公开发布。不会连接外部网址。</p>
        <label>本地增益声明 JSON<textarea value={file} onChange={e=>setFile(e.target.value)}/></label><button type="button" disabled={!file} onClick={()=>act(()=>{
          const x=readGainSheet(file,source.rows);setTitle(x.title);setLeft({key:x.left.key,claim:x.baseline});setRight({key:x.right.key,claim:x.combination});setLoaded(n=>n+1);setFile("");
        })}>验证后恢复</button></details>
    </div>}{error&&<p role="alert">{error}</p>}
  </section>;
}
