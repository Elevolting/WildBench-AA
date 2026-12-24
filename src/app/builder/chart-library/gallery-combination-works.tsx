"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WorkSummary } from "../../../shared/work-library";
import controls from "../builder.module.css";
import { joinedDirectory } from "../joined-item";
import { matrixHandoffKey, pinWorkDestination } from "../work-session-headers";
import { galleryCombinationKind, galleryCombinationWorks, verifyGalleryCombination } from "./gallery-combination-open";

/** Discover saved Studio combination works from the normal gallery without
 * reading their private body on listing or treating them as native templates. */
export function GalleryCombinationWorks({library,blocked,canLeave}:{library:string;blocked:boolean;canLeave:()=>boolean}) {
  const [rows,setRows]=useState<WorkSummary[]>([]),[selected,setSelected]=useState(""),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
  const running=useRef(false),live=useRef(false),chosen=useRef(""),leave=useRef(canLeave);
  useLayoutEffect(()=>{leave.current=canLeave;},[canLeave]);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  async function refresh(){
    if(running.current||blocked)return;
    const owner=pinWorkDestination(library);if(!owner())return;
    running.current=true;setBusy(true);setStatus("");
    try{
      const result=await joinedDirectory(); if(!live.current||!owner())return;
      const found=galleryCombinationWorks(result);setRows(found);chosen.current="";setSelected("");
      setStatus(found.length?`找到 ${found.length} 个已保存组合图候选。` : "当前库没有已保存的独立组合图。");
    }catch(e){if(live.current&&owner())setStatus(e instanceof Error?e.message:"无法读取组合目录。");}
    finally{running.current=false;if(live.current)setBusy(false);}
  }
  async function open(){
    const target=rows.find(row=>row.id===chosen.current);if(!target||running.current||blocked||!leave.current())return;
    const owner=pinWorkDestination(library),still=()=>live.current&&owner()&&chosen.current===target.id&&leave.current();
    running.current=true;setBusy(true);setStatus("");
    try{
      const verified=await verifyGalleryCombination(library,target,still);if(!still())return;
      const ticket=JSON.stringify([verified.library,verified.id]);
      try{sessionStorage.setItem(matrixHandoffKey,ticket);
        // A fresh document consumes the checked work handoff, not the previous editor state.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/builder/studio?open="+encodeURIComponent(verified.id));}
      catch(e){if(sessionStorage.getItem(matrixHandoffKey)===ticket)sessionStorage.removeItem(matrixHandoffKey);throw e;}
    }catch(e){if(live.current&&owner())setStatus(e instanceof Error?e.message:"未能打开组合图，请返回作品中心。");}
    finally{running.current=false;if(live.current)setBusy(false);}
  }
  return <details>
    <summary id="joined-combination-toggle">已保存组合图</summary>
    <p>在 Studio 打开固定侧对照或增益图，继续编辑原工作库里的当前版本。</p>
    <button type="button" id="joined-combination-refresh" className={controls.iconBtn} disabled={blocked||busy} onClick={()=>void refresh()}>读取组合图目录</button>
    <label>组合图候选<select id="joined-combination-select" className={controls.toolSelect} aria-label="选择已保存组合图" value={selected} disabled={blocked||busy} onChange={e=>{chosen.current=e.currentTarget.value;setSelected(chosen.current);}}>
      <option value="">选择作品（{rows.length}）</option>{rows.map(row=><option key={row.id} value={row.id}>{galleryCombinationKind(row.id)} · {row.title} · v{row.version} · {row.id.slice(-8)}</option>)}
    </select></label>
    <button type="button" id="joined-combination-open" className={controls.iconBtn} disabled={blocked||busy||!selected} onClick={()=>void open()}>核对并打开作品当前版</button>
    {status&&<p role="status">{status}</p>}
  </details>;
}
