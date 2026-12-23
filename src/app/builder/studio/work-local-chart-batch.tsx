"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { localChartBatchChoices, enqueueLocalCharts, runLocalChartBatch, archiveLocalChartBatch, localRasterRecovery, mayRetryLocalChart, localChartBatchKindNames, type LocalChartBatchJob } from "../../../shared/local-chart-batch";
import type { WorkSummary } from "../../../shared/work-library";
import { joinedHeaders, watchJoinedRead } from "../work-session-headers";
import { capturePngSettings, type PinnedPngSettings } from "../chart-library/export-chart-png";
import { renderLocalChartBatchPng } from "./local-chart-batch-render";
import ui from "./work-history-panel.module.css";
import workspace from "../builder.module.css";
import { BatchWindowChanged, captureLocalBatchPaper, localBatchFontName, sameBatchWindow, watchBatchWindow, type LocalBatchPaper } from "./local-chart-batch-paper";

const statusLabel:Record<string,string>={queued:"待导出",running:"导出中",success:"成功",failed:"失败",cancelled:"已取消"};
export function WorkLocalChartBatch({library,works}:{library:string;works:WorkSummary[]}) {
  const modal=useRef<HTMLDialogElement>(null),button=useRef<HTMLButtonElement>(null),token=useRef<symbol|null>(null),operation=useRef<AbortController|null>(null);
  const [picked,setPicked]=useState<WorkSummary[]>([]),[jobs,setJobs]=useState<LocalChartBatchJob[]>([]);
  const [pngSettings,setPngSettings]=useState<(PinnedPngSettings & {readonly paper:LocalBatchPaper})|null>(null);
  const [busy,setBusy]=useState<""|"render"|"zip">(""),[stopping,setStopping]=useState(false),[issue,setIssue]=useState("");
  const {eligible,unlisted}=localChartBatchChoices(works,jobs.length?[]:picked);
  const success=jobs.filter(j=>Boolean(j.result)).length;
  const unfinished=jobs.some(j=>["queued","running"].includes(String(j.status)));
  function joined(){return modal.current?.open===true && joinedHeaders()["X-WildBench-Library"]===library;}
  useLayoutEffect(()=>()=>{operation.current?.abort();operation.current=null;token.current=null;},[library]);
  function toggle(w:WorkSummary,on:boolean) {
    if(jobs.length||busy||!joined())return;
    if(on && picked.length>=16){setIssue("每批最多选 16 项。");return;}
    setIssue("");setPicked(older=>on ? older.some(r=>r.id===w.id)?older:[...older,w]:older.filter(r=>r.id!==w.id));
  }
  function freeze(){
    if(!joined() || token.current || jobs.length)return;
    try{
      if(!picked.length)throw new Error("请先选择至少一份普通图表。");
      for(const p of picked) {
        const matches=eligible.filter(r=>r.id===p.id);
        if(!matches.length)throw new Error("当前目录未列出部分勾选。请先在作品中心刷新目录，或移除这些勾选后再固定；不会改选同名作品。");
        if(matches.length!==1 || matches[0].version!==p.version || matches[0].title!==p.title) throw new Error("勾选后目录已变；请取消该项并重新勾选，不会代选新版本。");
      }
      const scopes=Array.from(document.getElementsByClassName(workspace.workspace)).filter((el):el is HTMLElement=>el instanceof HTMLElement&&el.tagName==="MAIN");
      const next=enqueueLocalCharts(picked),settings=Object.freeze({...capturePngSettings(),paper:captureLocalBatchPaper(scopes,window)});
      setPngSettings(settings);setJobs(next);setIssue("");
    }catch(e){setIssue(e instanceof Error?e.message:"未能固定这批图表。");}
  }
  async function execute(command:"render"|"zip",ordinal?:number){
    if(token.current || !joined() || !jobs.length || !pngSettings)return;
    if(command==="render"&&!sameBatchWindow(pngSettings.paper,window)){setIssue(new BatchWindowChanged(pngSettings.paper).message);return;}
    const current=Symbol(command), controller=new AbortController();token.current=current;operation.current=controller;
    const release=watchJoinedRead(library,controller);
    setBusy(command);setIssue("");setStopping(false);
    let viewGuard:ReturnType<typeof watchBatchWindow>|undefined;
    const active=()=>!controller.signal.aborted && current===token.current && joined() && (viewGuard?.check()??true);
    try{
      if(command==="render"){
        viewGuard=watchBatchWindow(pngSettings.paper,window,controller);
        await runLocalChartBatch(jobs,{active,signal:controller.signal,render:(work,signal)=>renderLocalChartBatchPng(library,work,active,pngSettings,signal),onlyOrdinal:ordinal,
          update:next=>{if(token.current===current && joined())setJobs(next);}});
      }else{
        if(!success||unfinished)throw new Error("先等待或取消待处理项，再下载已成功结果。");
        const {name,bytes}=await archiveLocalChartBatch(jobs);if(!active())return;
        const url=URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer],{type:"application/zip"}));
        const link=document.createElement("a");link.href=url;link.download=name;document.body.appendChild(link);
        try{link.click();}finally{link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),2000);}
      }
    }catch(e){if(active())setIssue(e instanceof Error?e.message:"本次操作未完成。");}
    finally{
      viewGuard?.release();release();
      if(token.current===current){
        operation.current=null;token.current=null;setBusy("");setStopping(false);
        if(!joined())setIssue("工作库已切换，本批没有继续。");
        else if(controller.signal.reason instanceof BatchWindowChanged)setIssue(controller.signal.reason.message);
      }
    }
  }
  function cancel(){if(busy==="render"){operation.current?.abort(new Error("已取消本批剩余项。"));setStopping(true);}}
  function close(){
    if(busy==="render"){cancel();return;}
    if(busy==="zip")return;
    modal.current?.close();button.current?.focus({preventScroll:true});
  }
  function reset(){
    if(busy || !joined())return;
    if(success && !window.confirm("舍弃本页缓存的这批图片并重新选择？不会删除任何作品。"))return;
    setJobs([]);setPicked([]);setPngSettings(null);setIssue("");
  }
  return <>
    <button type="button" id="center-local-chart-batch" ref={button} onClick={e=>{if(e.detail<2 && !modal.current?.open)modal.current?.showModal();}}>批量导出普通图表 PNG</button>
    <dialog id="local-chart-batch-dialog" ref={modal} aria-labelledby="local-chart-batch-title" className={ui.panel} data-export-exclude="true"
      onCancel={e=>{e.stopPropagation();e.preventDefault();close();}}
      onKeyDownCapture={e=>{if((e.key==="Enter"||e.key===" ")&&(e.repeat||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)){e.stopPropagation();e.preventDefault();}}}>
      <div className={ui.top}><h2 id="local-chart-batch-title">普通图表 PNG · 私库批量导出</h2>
        <button type="button" onClick={close} disabled={!!busy}>关闭</button></div>
      <div className={ui.content}>
        <p>从当前工作库固定所选作品和版本，逐张渲染已保存的原纸色 PNG；不读取编辑草稿，不发布。本入口支持{localChartBatchKindNames}；其他图型或受保护图只列明原因，不替换。</p>
        <p>采用 1024 CSS 像素参考纸宽（有作者外框时按作品外框），固定所选版本时同时锁定本批分辨率与比例；每批最多 16 项、32 MiB。文件名以批内序号、版本和内容摘要区分重名；下载清单不列工作库或作品标识。</p>
        {!jobs.length && <fieldset disabled={!!busy}><legend>选择图表（已选 {picked.length}/16）</legend>
          {!eligible.length && <p>目前没有可选的已保存图表。</p>}
          {eligible.map(w=><label key={w.id} className={ui.controls}>
            <input type="checkbox" checked={picked.some(p=>p.id===w.id)} onChange={e=>toggle(w,e.currentTarget.checked)}/>
            {w.title} · v{w.version} · 本库尾号 {w.id.slice(-8)}</label>)}
          {unlisted.length>0&&<div role="group" aria-label="当前目录未列出的勾选" data-unlisted-picks>
            <p>下列勾选在当前目录中不可选，可能已移入回收站，也可能目录尚未载全。可以先刷新作品中心，或在这里移除勾选；不会删除作品或改选同名项。</p>
            {unlisted.map(w=><div key={w.id} className={ui.controls}>
              <span>{w.title} · v{w.version} · 本库尾号 {w.id.slice(-8)}</span>
              <button type="button" aria-label={"移除这项勾选："+w.title+" · v"+w.version+" · 本库尾号 "+w.id.slice(-8)}
                onClick={()=>toggle(w,false)}>移除这项勾选</button>
            </div>)}
          </div>}
          <button id="local-chart-batch-freeze" type="button" disabled={!picked.length} onClick={freeze}>固定所选版本</button>
        </fieldset>}
        {jobs.length>0 && <>
          {pngSettings&&<p id="local-chart-batch-settings" data-font={pngSettings.paper.preset} data-viewport={pngSettings.paper.width+"x"+pngSettings.paper.height} data-ratio={pngSettings.ratio} data-aspect={pngSettings.aspect?`${pngSettings.aspect.width}:${pngSettings.aspect.height}`:"original"}>
            本批已锁定：{pngSettings.ratio}× 分辨率 · 无外框时使用{pngSettings.aspect?`${pngSettings.aspect.width}:${pngSettings.aspect.height}`:"原始比例"}；有作者外框时以外框比例为准。基础字体：{localBatchFontName[pngSettings.paper.preset]}（作品自定字体优先），按固定时窗口 {pngSettings.paper.width} × {pngSettings.paper.height}、像素比 {pngSettings.paper.dpr} 排版。单项重试沿用；清空本批后可重新选择。
          </p>}
          <p aria-live="polite">已固定 {jobs.length} 项 · 成功 {success} 项。可单独重试取消或临时失败的项目；已确认超出像素上限或批缓存上限的项目列明其他做法。版本变化需重新选择。</p>
          <ol>{jobs.map(j=><li key={j.ordinal}>
            <strong>#{j.ordinal} · {j.work.title} · v{j.work.version} · {statusLabel[String(j.status)]??j.status}</strong>
            <span> · 已尝试 {j.attempts} 次</span>
            {j.result&&<p>{j.result.file}</p>}{j.error&&<p>{j.error}</p>}
            {j.status==="failed"&&j.rasterLimit&&<p data-raster-recovery>{localRasterRecovery(j.rasterLimit)}</p>}
            {j.byteBudget==="single"&&pngSettings&&pngSettings.ratio>2&&<p>若仍需批量 PNG，可先保留已成功项，再按标准 2× 重新固定本项；文件不保证能小于或等于 32 MiB。</p>}
            {j.fixedScope&&<p>这项受固定版本的图型、保护规则或版式限制，在本批不能重试。可回到原作品查看。</p>}
            {mayRetryLocalChart(j)&&<button type="button" disabled={!!busy} onClick={()=>void execute("render",j.ordinal)}>只重试第 {j.ordinal} 项</button>}
          </li>)}</ol>
          {!busy && jobs.some(j=>j.status==="failed"&&j.rasterLimit) && <p id="local-chart-batch-size-recovery">
            超限项在本批沿用相同版本与已锁设置，重复出图不会解决本次尺寸超限。{success>0?"若要重新选择，请先下载已成功的 PNG 与清单 ZIP。":""}
          </p>}
          <div className={ui.controls}>
            <button id="local-chart-batch-run" type="button" disabled={!!busy||!jobs.some(j=>String(j.status)==="queued")} onClick={()=>void execute("render")}>开始逐项导图</button>
            <button type="button" disabled={busy!=="render"||stopping} onClick={cancel}>{stopping?"正在取消…":"取消剩余项"}</button>
            <button id="local-chart-batch-zip" type="button" disabled={!!busy||unfinished||success===0} onClick={()=>void execute("zip")}>下载已成功 PNG 与清单 ZIP</button>
            <button type="button" disabled={!!busy} onClick={reset}>清空本批并重新选择</button>
          </div>
        </>}
        {issue && <p role="alert">{issue}</p>}
      </div>
    </dialog>
  </>;
}
