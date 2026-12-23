"use client";
import {useEffect,useRef,useState} from "react";
import {fixedSideRows,writeFixedChoice,type FixedSelection} from "../../../shared/participant-fixed-side";
import {joinedHeaders,matrixHandoffKey} from "../work-session-headers";
import type {FixedTarget} from "./fixed-side-source-target";
import {prepareFixedMatrixCreate,FixedCreateUnconfirmed} from "./create-fixed-side-matrix";

export function FixedSideCreateControl({target,choice}:{target:FixedTarget;choice:FixedSelection}){
  const [title,setTitle]=useState("固定侧组合对照"),[confirmed,setConfirmed]=useState(false),[state,setState]=useState<"idle"|"busy"|"hold"|"done">("idle"),[msg,setMsg]=useState("");
  const live=useRef(false),running=useRef(false),task=useRef<Awaited<ReturnType<typeof prepareFixedMatrixCreate>>|undefined>(undefined);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const rows=fixedSideRows(target.source,choice),blocked=rows.some(r=>r.state==="choose-run"||r.state==="unbound")||rows.length>200;
  async function create(readOnly:boolean){
    if(running.current||(readOnly?!task.current:state!=="idle"||blocked||!confirmed||!title.trim()))return;
    running.current=true;setState("busy");setMsg("");
    try{
      if(!readOnly)task.current=await prepareFixedMatrixCreate(target,choice,title.trim(),()=>live.current);
      const op=task.current!;const result=await (readOnly?op.verify():op.commit());if(!live.current)return;
      setState("done");setMsg("已核实独立矩阵 v"+result.version+"；原作品没有被修改。");
    }catch(e){if(live.current){setState(readOnly||e instanceof FixedCreateUnconfirmed?"hold":"idle");setMsg(e instanceof Error?e.message:"新建失败。");}}
    finally{running.current=false;}
  }
  const locked=state!=="idle";
  return <details><summary>另存为可编辑固定侧矩阵</summary>
    <p>新建独立行列和版本。只复制已选实际记录，保留本地原库／原作版本映射；未参评的原数不计为成绩。副本改值或换配置不改原测，不是公开发布。</p>
    <label>新矩阵标题<input value={title} maxLength={100} disabled={locked} onChange={e=>{setTitle(e.currentTarget.value);setConfirmed(false);}}/></label>
    <label><input type="checkbox" checked={confirmed} disabled={locked||blocked} onChange={e=>setConfirmed(e.currentTarget.checked)}/>确认按当前已选指标及 {rows.length} 个配置新建独立作品，不覆盖原作</label>
    {blocked&&<p>请先解决未指定的测次或不绑定的原测；本次一次最多 200 个组合。</p>}
    {state==="hold"?<button type="button" onClick={()=>void create(true)}>只读核对原新建</button>:
      <button type="button" disabled={locked||blocked||!confirmed||!title.trim()} onClick={()=>void create(false)}>新建可编辑固定侧矩阵</button>}
    {msg&&<p role="status">{msg}</p>}{state==="done"&&<button type="button" onClick={()=>{
      if(joinedHeaders()["X-WildBench-Library"]!==target.source.pin.library||!task.current){setMsg("已切换工作库，未打开。");return;}
      try{sessionStorage.setItem(matrixHandoffKey,JSON.stringify([target.source.pin.library,task.current.id]));
        // A full document navigation re-joins the checked new work via the one-time handoff.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/builder/studio?open="+encodeURIComponent(task.current.id));}catch{setMsg("请从当前库的作品中心按新标题打开。");}
    }}>打开独立矩阵编辑</button>}
  </details>;
}
export function fixedControlKey(target:FixedTarget,choice:FixedSelection){return writeFixedChoice(target.source,choice);}
