"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import controls from "../builder.module.css";
import dialog from "../editor-dialog.module.css";
import type { LibraryCard } from "./chart-library-session";
import { capturePngSettings, previewPinnedChartPng, type ChartPngProjection, type PngPaper, type PinnedPngSettings } from "./export-chart-png";
import { chartBackground } from "./chart-surface";
import { PngRasterLimitError } from "./png-aspect";
import { clippingWarnings, pngDimensions } from "./png-preflight";
import { pinWorkDestination } from "../work-session-headers";
import { withSavedPreflight, PreflightHeadError, type PreflightWork } from "./preflight-saved-work";
import s from "./chart-export-preflight.module.css";

type Result={url:string; width:number; height:number; ratio:string; clipped:string[]; rounded:boolean; settings:PinnedPngSettings;confirmedVersion?:number};
export function ChartExportPreflight({card,source,work,library,choices,projection,disabled,dirty,pendingStyle,className,stillHere}:{
  card:RefObject<HTMLElement|null>; source:LibraryCard; work?:PreflightWork; library?:string; choices:object; projection?:ChartPngProjection; disabled:boolean;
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
      for(const [element,left,top] of pos.ancestors) if(element.isConnected)element.scrollTo({left,top,behavior:"instant"});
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
          const png=await previewPinnedChartPng(node,chartBackground(source.appearance),mode,settings,signal,projection);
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
    const sameOwner=pinWorkDestination(library);
    if(!sameOwner())return;
    scroll.current={win:[window.scrollX,window.scrollY],ancestors,sameOwner};
    setOpen(true);void capture("authored");
  }
  const notice = pendingStyle ? "预览的是待核对外观，尚未确认入库。" :
    dirty ? "预览已应用的图表，未应用的编辑不计入成图。" : "只读预览";
  const transparent = paper === "transparent";
  return <>
    <button ref={trigger} id="library-preflight" type="button" className={className} data-export-exclude="true"
      disabled={disabled} onClick={begin} aria-haspopup="dialog" aria-controls="library-preflight-dialog">导出前预检</button>
    {open && <dialog ref={modal} id="library-preflight-dialog" aria-labelledby="library-preflight-title"
      className={`${dialog.panel} ${controls.formControls} ${s.dialog}`} onClose={finish}>
      <header>
        <h2 id="library-preflight-title">导出前预检</h2>
        <button id="library-preflight-close" type="button" onClick={() => modal.current?.close()}>返回调整</button>
      </header>
      <p>{source.spec.title} · {notice}</p>
      {pending && <p role="status">正在生成实际 PNG 预览，可随时返回。</p>}
      {error && <p role="alert">{error} 未导出文件。{sizeLimit ? "请调低导出倍率或减小画布。" :
        failure === "head" ? "请返回原作品，刷新后重新预检。" : "请检查画布和分辨率。"}</p>}
      {result && <>
        <div id="library-preflight-metrics" className={s.metrics} role="status">
          <strong>{result.width} × {result.height} px</strong>
          <span>比例 {result.ratio}</span><span>{result.settings.ratio}×</span>
          <span>{transparent ? "透明底" : "原纸色"}</span>
          {result.confirmedVersion !== undefined && <span>已核对 v{result.confirmedVersion}</span>}
        </div>
        {(result.rounded || result.clipped.length > 0) && <p role="status">
          {result.rounded && "有圆角，请核对四角。"}
          {result.clipped.length > 0 && <>请检查可能被裁切的文字（最多四处）「{result.clipped.join("」「")}」。</>}
        </p>}
        <div id="library-preflight-stage" className={s.stage} data-transparent={transparent} data-backdrop={backdrop}
          role="region" tabIndex={0} aria-label="PNG 实图，可在原像素模式滚动查看边缘">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img id="library-preflight-image" src={result.url} alt={source.spec.title + " 的实际 PNG 预览"}
            width={result.width} height={result.height} className={actual ? s.actual : s.fit}
            style={actual ? { width: result.width, height: result.height } : undefined} />
        </div>
      </>}
      <div className={s.actions}>
        {result && <button id="library-preflight-actual" type="button" aria-pressed={actual}
          onClick={() => setActual(!actual)}>100% 原像素</button>}
        <button id="library-preflight-paper" type="button" aria-disabled={pending || sizeLimit}
          onClick={() => { if (!pending && !sizeLimit) void capture(transparent ? "authored" : "transparent"); }}>
          {transparent ? "看原纸色 PNG" : "看透明 PNG"}
        </button>
        <button id="library-preflight-repeat" type="button" aria-disabled={pending}
          onClick={() => { if (!pending) void capture(paper); }}>重新预检</button>
      </div>
      {result && transparent && <>
        <div role="group" aria-label="透明图片底色对照" className={s.actions}>
          {(["grid", "light", "dark"] as const).map((v, i) =>
            <button key={v} id={"library-preflight-" + v} type="button" aria-pressed={backdrop === v}
              onClick={() => setBackdrop(v)}>{["棋盘格", "浅底", "深底"][i]}</button>)}
        </div>
        <p>对照底色仅用于预览。文字在深底上看不清时，请调整图表外观。</p>
      </>}
      {result && <p className={s.note}>有外框时按作品外框排版。修改作品或导出设置后，请重新预检。</p>}
    </dialog>}
  </>;
}
