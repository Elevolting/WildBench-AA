"use client";
import {useEffect,useRef,useState} from "react";
import {benchmarkParticipantKey} from "../../../shared/benchmark-participant";
import type {MatrixDraft} from "../../../shared/matrix-document";
import {gainProblemText} from "../../../shared/participant-gain";
import {currentGainWork} from "../../../shared/participant-gain-work";
import type {GainSheet} from "../../../shared/participant-gain-file";
import {storageDigest} from "../storage-receipts";
import {joinedHeaders,matrixHandoffKey} from "../work-session-headers";
import {GainFigure} from "./participant-gain-figure";
import {MatrixImageNotice} from "./_matrix/matrix-image-notice";
import {prepareGainMatrixCreate} from "./create-gain-matrix";
import {FixedCreateUnconfirmed} from "./create-fixed-side-matrix";
import type {GainTarget} from "./participant-gain-target";

export function GainCreateControl({target,sheet}:{target:GainTarget;sheet:GainSheet}){
  const [ok,setOk]=useState(false),[state,setState]=useState<"idle"|"busy"|"hold"|"done">("idle"),[msg,setMsg]=useState("");
  const live=useRef(false),running=useRef(false),task=useRef<Awaited<ReturnType<typeof prepareGainMatrixCreate>>|undefined>(undefined);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  async function go(read:boolean){if(running.current||(read?!task.current:!ok||state!=="idle"))return;
    running.current=true;setState("busy");setMsg("");
    try{if(!read)task.current=await prepareGainMatrixCreate(target,sheet,()=>live.current);
      const made=await(read?task.current!.verify():task.current!.commit());
      if(live.current){setState("done");setMsg("已核实独立增益图 v"+made.version+"。仅新作写入；原测未动。");}
    }catch(e){if(live.current){setState(read||e instanceof FixedCreateUnconfirmed?"hold":"idle");setMsg(e instanceof Error?e.message:"不能核对本次创建。");}}
    finally{running.current=false;}}
  return <details><summary>新建可编辑的独立增益图</summary>
    <p>新作品只有两行来源观测与一个指标，不把差值登记成第三个实验。
      原记录、两份作者声明及新行列映射留在此本地工作；修改数值或配置后，不继续宣称原实测增益。</p>
    <label><input type="checkbox" disabled={state!=="idle"} checked={ok} onChange={e=>setOk(e.currentTarget.checked)}/>确认在当前库另建「{sheet.title}」，不覆盖来源</label>
    {state==="hold"?<button type="button" onClick={()=>void go(true)}>仅只读核对原新建回执</button>:
      <button type="button" onClick={()=>void go(false)} disabled={!ok||state!=="idle"}>新建独立增益图</button>}
    {msg&&<p role="status">{msg}</p>}{state==="done"&&<button type="button" onClick={()=>{
      const lib=target.input.source.pin.library;if(joinedHeaders()["X-WildBench-Library"]!==lib||!task.current){setMsg("已切换工作库，未打开。");return;}
      try{sessionStorage.setItem(matrixHandoffKey,JSON.stringify([lib,task.current.id]));
        // A full document navigation re-joins the checked new work via the one-time handoff.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/builder/studio?open="+encodeURIComponent(task.current.id));}
      catch{setMsg("请从本库作品中心按新标题打开。");}
    }}>打开增益图编辑</button>}
  </details>;
}

/** A full local file remains readable as a self-contained author declaration; expose private pointers only inside the exact original joined work. */
export function FrozenGainChart({draft,library,workId,sample=false}:{draft:MatrixDraft;library?:string;workId?:string;sample?:boolean}){
  const [checked,setChecked]=useState<{draft:MatrixDraft;hashes:Map<string,string>}>(),o=draft.gainOrigin;
  useEffect(()=>{let here=true;if(o){const unique=[...new Set(draft.spec.rows.flatMap(r=>r.participant?[benchmarkParticipantKey(r.participant)]:[]))];
    void Promise.all(unique.map(async k=>[k,await storageDigest(k)] as const)).then(pairs=>{
      if(here)setChecked({draft,hashes:new Map(pairs.flatMap(([k,h])=>h?[[k,h] as [string,string]]:[]))});
    }).catch(()=>{if(here)setChecked(undefined);});}return()=>{here=false;};},[draft,o]);
  if(!o)return null;const original=library===o.baseline.record.source.library&&workId===o.copyId;
  return <FrozenGainPaper draft={draft} hashes={checked?.draft===draft?checked.hashes:undefined} original={original} sample={sample}/>;
}
/** Exactly the figure mounted inside the editable Studio paper. Pending hashes must never hand out a placeholder PNG. */
export function FrozenGainPaper({draft,hashes,original,sample=false}:{draft:MatrixDraft;hashes?:ReadonlyMap<string,string>;original:boolean;sample?:boolean}){
  const now=hashes?currentGainWork(draft,hashes):undefined;
  const waitText=(now?.copyMeasureChanged?"副本列的用途、比较组、所属总量或数值格式已改变，已撤下原差值。":now?.result.kind==="blocked"?gainProblemText(now.result.reason):"正在核对副本当前参评身份。")+" 不输出未经支持的差值；可在数据表查看当前副本。";
  return <section aria-label="独立组合增益图" style={{overflowWrap:"anywhere",maxWidth:"100%"}}>
    {draft.privateHandoff?<p>私有交接作者档案 · 当前为新库独立副本；包内核对不代表已连接原库或独立实测。</p>:!sample&&!original&&<p>当前为本地文件中的作者声明；未核对原库，不会自动转接任何作品。</p>}
    {now?.result.kind==="delta"&&now.left&&now.right?<GainFigure title={draft.spec.title} left={now.left} right={now.right} result={now.result}/>:
      sample?<p role="status">{waitText}</p>:<MatrixImageNotice>{waitText}</MatrixImageNotice>}
  </section>;
}
export function FrozenGainOriginDetails({draft,library,workId}:{draft:MatrixDraft;library?:string;workId?:string}){
  const o=draft.gainOrigin;if(!o)return null;const original=library===o.baseline.record.source.library&&workId===o.copyId;
  const archived=!!draft.privateHandoff && library===draft.privateHandoff.library;
  return <details data-export-exclude="true"><summary>核对这两条冻结原记录与作者声明</summary>
      {archived&&<p>原记录由交接包保留；当前编辑新库独立副本，不连接原库。</p>}
      <p>原作品 v{o.baseline.record.source.version}。此处保留建立副本时的数据，不能把后来的编辑当作重新测量。</p>
      {[o.baseline,o.combination].map((c,i)=><div key={i}><strong>{i?"组合":"单项"}原登记 {c.record.value} {c.assay.unit}</strong>
        <p>{c.assay.benchmark} · {c.assay.version} · {c.assay.split} · {c.assay.taskSet} · {c.assay.samples}（{c.assay.sampleCount}） · {c.assay.aggregation} · {c.assay.protocol}；作者声明，未独核。</p>
        {(original||archived)&&<small>原作 {c.record.source.id}，原行／指标 {c.record.row} / {c.record.column}，原测次 {c.record.run}；作者记录定位 {c.measurementRef}。对应副本行 {o.copyRows[i]}。</small>}</div>)}
    </details>;
}
