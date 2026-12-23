"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { LibraryCard } from "./chart-library-session";
import { capturePngSettings, previewPinnedChartPng, type PngPaper, type PinnedPngSettings } from "./export-chart-png";
import { chartBackground } from "./chart-surface";
import { PngRasterLimitError } from "./png-aspect";
import { clippingWarnings, pngDimensions } from "./png-preflight";
import { pinWorkCenterView as pinJoinedGeneration } from "../work-session-headers";
import { withSavedPreflight, PreflightHeadError, type PreflightWork } from "./preflight-saved-work";
import s from "./chart-export-preflight.module.css";

type Result={url:string; width:number; height:number; ratio:string; clipped:string[]; rounded:boolean; settings:PinnedPngSettings;confirmedVersion?:number};
export function ChartExportPreflight({card,source,work,library,choices,disabled,dirty,pendingStyle,className,stillHere}:{
  card:RefObject<HTMLElement|null>; source:LibraryCard; work?:PreflightWork; library?:string; choices:object; disabled:boolean;
  dirty:boolean; pendingStyle:boolean; className:string; stillHere:()=>boolean;
}) {
  const [open,setOpen]=useState(false), [paper,setPaper]=useState<PngPaper>("authored"),[actual,setActual]=useState(false);
  const [backdrop,setBackdrop]=useState<"grid"|"light"|"dark">("grid");
  const [result,setResult]=useState<Result|null>(null), [error,setError]=useState(""),[failure,setFailure]=useState<"size"|"head"|null>(null),[pending,setPending]=useState(false);
  const modal=useRef<HTMLDialogElement>(null), trigger=useRef<HTMLButtonElement>(null),serial=useRef(0),blobUrl=useRef("");
  const captureAbort=useRef<AbortController|null>(null);
  const stopCapture=()=>{captureAbort.current?.abort(new Error("已取消预检。"));captureAbort.current=null;};
  const sizeLimit=failure==="size";
  const scroll=useRef<{win:[number,number];ancestors:[Element,number,number][];sameOwner:()=>boolean}|null>(null);
  const release=()=>{if(blobUrl.current)URL.revokeObjectURL(blobUrl.current);blobUrl.current="";};

  // Lock each image to this exact selected work, shown choices and applied
  // revision. A late response after a switch must not reopen the old picture.
  useLayoutEffect(()=>()=>{serial.current++;stopCapture();release();scroll.current=null;modal.current?.close();},[source,work,library,choices,disabled,dirty,pendingStyle]);
  useLayoutEffect(()=>{if(open && modal.current && !modal.current.open)modal.current.showModal();},[open]);
  function finish() {
    serial.current++;stopCapture();release();setOpen(false);setPending(false);setResult(null);setError("");setFailure(null);
    const pos=scroll.current;scroll.current=null;
    if(pos && pos.sameOwner() && trigger.current?.isConnected && stillHere()){
      trigger.current.focus({preventScroll:true});
      for(const [element,left,top] of pos.ancestors) if(element.isConnected){element.scrollLeft=left;element.scrollTop=top;}
      window.scrollTo(pos.win[0],pos.win[1]);
    }
  }
  async function capture(mode:PngPaper) {
    const node=card.current,pos=scroll.current; if(!node || !pos || !pos.sameOwner() || disabled || !stillHere()) return;
    stopCapture();const controller=new AbortController();captureAbort.current=controller;
    const attempt=++serial.current;release();setResult(null);setError("");setFailure(null);setActual(false);setBackdrop("grid");setPaper(mode);setPending(true);
    const relevant=()=>!controller.signal.aborted && pos===scroll.current && pos.sameOwner() && serial.current===attempt && card.current===node && node.isConnected && stillHere();
    try {
      const settings=capturePngSettings();
      await withSavedPreflight({library,id:source.id,work,pendingStyle},
        controller,relevant,async signal=>{
          const clipped=clippingWarnings(node);
          const rounded=node.dataset.figureFrame!==undefined && Number(node.dataset.frameRadius)>0;
          const png=await previewPinnedChartPng(node,chartBackground(source.appearance),mode,settings,signal);
          return {png,...await pngDimensions(png),clipped,rounded};
        },({png,...facts},confirmedVersion)=>{
          const url=URL.createObjectURL(png);
          blobUrl.current=url;setResult({url,...facts,settings,confirmedVersion});
        });
    } catch(e) { if(relevant()){setFailure(e instanceof PngRasterLimitError?"size":e instanceof PreflightHeadError?"head":null);setError(e instanceof Error?e.message:"无法生成当前成图。");} }
    finally {
      if(captureAbort.current===controller)captureAbort.current=null;
      if(serial.current===attempt) {
        setPending(false);
        if(!relevant()){setFailure("head");setError("作品、视图或工作库已经变化，这张预览已取消。");}
      }
    }
  }
  function begin() {
    if(open||disabled||!stillHere())return;
    const ancestors:[Element,number,number][]=[];
    for(let el=trigger.current?.parentElement??null;el;el=el.parentElement) if(el.scrollLeft||el.scrollTop) ancestors.push([el,el.scrollLeft,el.scrollTop]);
    const sameOwner=library?pinJoinedGeneration(library):()=>true;
    if(!sameOwner())return;
    scroll.current={win:[window.scrollX,window.scrollY],ancestors,sameOwner};
    setOpen(true);void capture("authored");
  }
  const notice=pendingStyle?"当前待核外观；不是已确认的入库版本。":dirty?"只预览已应用的图表，尚未应用的编辑不会印入。":"只读预检，不下载、不复制、不更改作品。";
  return <>
    <button ref={trigger} id="library-preflight" type="button" className={className} data-export-exclude="true"
      disabled={disabled} onClick={begin} aria-haspopup="dialog">导出前预检</button>
    {open && createPortal(<dialog ref={modal} aria-label="导出前预检" className={s.dialog} onClose={finish}>
      <div className={s.top}><h2>导出前预检</h2><button type="button" onClick={()=>modal.current?.close()}>返回原位置调整</button></div>
      <p>{source.spec.title} · {notice}</p>
      {pending&&<p role="status">正在用实际 PNG 渲染器生成预览；可随时返回。</p>}
      {error&&<p role="alert">{error} 未导出文件；{sizeLimit?"切换原纸色或透明底不会降低像素尺寸。":failure==="head"?"请返回原作品刷新后再预检。":"返回后可调整画布或分辨率。"}</p>}
      {result&&<>
        <p className={s.metrics} role="status">成图像素：<strong>{result.width} × {result.height} px</strong> · 实际比例 {result.ratio} · {paper==="transparent"?"透明底":"原纸色"}</p>
        {result.confirmedVersion!==undefined&&<p>生成前后已核对工作库 v{result.confirmedVersion}。之后若有改稿，请刷新作品再预检。</p>}
        <p>本图生成时设置：{result.settings.ratio}× · 无作者外框时{result.settings.aspect?`${result.settings.aspect.width}:${result.settings.aspect.height}`:"原始比例"}；有外框以外框为准。</p>
        {(result.rounded||result.clipped.length>0)&&<p role="status">{result.clipped.length>0&&"可能裁字，位置列在图下。"}{result.rounded&&"有圆角，请核对四角。"}</p>}
        {paper==="transparent"&&<p>透明图保留作者色，深底文字可能看不清。可在图下切换对照底色。</p>}
        <div className={s.stage} data-transparent={paper==="transparent"} data-backdrop={backdrop} tabIndex={0} aria-label="PNG 实图，可在原像素模式滚动查看边缘">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={result.url} alt={source.spec.title+" 的实际 PNG 预览"} width={result.width} height={result.height} className={actual?s.actual:s.fit}
            style={actual?{width:result.width,height:result.height}:undefined}/>
        </div>
      </>}
      <div className={s.actions}>
        {result&&<button type="button" aria-pressed={actual} onClick={()=>setActual(!actual)}><span aria-hidden="true" style={{visibility:actual?"visible":"hidden"}}>✓</span> 100% 原像素</button>}
        <button type="button" disabled={pending||sizeLimit} onClick={()=>{if(!sizeLimit)void capture(paper==="authored"?"transparent":"authored");}}>
          {paper==="authored"?"看透明 PNG":"看原纸色 PNG"}</button>
        <button type="button" disabled={pending} onClick={()=>void capture(paper)}>按当前设置重新预检</button>
      </div>
      {result&&<>
        {paper==="transparent"&&<>
          <div role="group" aria-label="透明图片底色对照" className={s.actions}>
            {(["grid","light","dark"] as const).map((v,i)=><button key={v} type="button" aria-pressed={backdrop===v}
              onClick={()=>setBackdrop(v)}>{["棋盘格","浅底","深底"][i]}</button>)}</div>
          <p>对照底色不印入 PNG。若深底文字看不清，请返回选择深色图表外观，再重新预检。</p>
        </>}
        {result.clipped.length>0&&<p>现场发现可能被裁的文字（最多列四处）：{result.clipped.join("；")}。请以此 PNG 为准。</p>}
        <p>比例留白不裁图；外框圆角和作品自己的文字溢出仍需对照实图。若导图设置变了，请重新预检。</p>
      </>}
    </dialog>, document.body)}
  </>;
}
