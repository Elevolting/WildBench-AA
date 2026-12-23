"use client";

import { createRef } from "react";
import {localBatchPaintError} from "../../../shared/local-chart-batch";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { ChartDocument } from "../../../shared/charts/chart-document";
import { ChartPaper, ChartView, chartDrawing } from "../chart-library/chart-library-artwork";
import { chartBackground } from "../chart-library/chart-surface";
import { awaitPngResource } from "../chart-library/png-capture-step";
import { previewPinnedChartPng, type PinnedPngSettings } from "../chart-library/export-chart-png";
import { verifiedLocalChartPng, type PinnedLocalChart } from "./local-chart-batch-read";
import { waitCumulativeBatchLayout } from "./local-cumulative-ready";
import { StylePreview } from "../chart-library/chart-preview";
import { applyLocalBatchPaper, type LocalBatchPaper } from "./local-chart-batch-paper";

type BatchRenderSettings=PinnedPngSettings & {readonly paper:LocalBatchPaper};

const noop=()=>{};
function layoutFrame(signal:AbortSignal):Promise<void>{
  let timer=0,frame=0;
  return awaitPngResource(signal,()=>new Promise<void>((resolve,reject)=>{
    frame=requestAnimationFrame(()=>{window.clearTimeout(timer);resolve();});
    timer=window.setTimeout(()=>{cancelAnimationFrame(frame);reject(new Error("未能取得纸面尺寸。请保持本页可见后重试。"));},1800);
  }),()=>{window.clearTimeout(timer);cancelAnimationFrame(frame);});
}
/** Render a saved private document, not a public publication and not the chart
 * accidentally active in another panel. The host is fixed, not display:none;
 * it receives neither work/library IDs nor edit controls, and is always removed. */
async function drawSavedChart({spec,appearance}:ChartDocument, active:()=>boolean, settings:BatchRenderSettings, signal=new AbortController().signal) {
  signal.throwIfAborted();
  if(!active()) throw new Error("已取消这张图的渲染。");
  const drawing=chartDrawing(spec,appearance);
  const host=document.createElement("div");
  host.setAttribute("aria-hidden","true");host.inert=true;host.dataset.localChartBatchRender="";
  host.style.cssText="position:fixed;left:-100000px;top:0;width:1024px;box-sizing:border-box;pointer-events:none;forced-color-adjust:none";
  applyLocalBatchPaper(host,settings.paper);
  const ref=createRef<HTMLElement>(), root=createRoot(host);
  try{
    // Only attach after all synchronous preconditions succeeded; always remove on failure.
    document.body.appendChild(host);
    flushSync(()=>root.render(<ChartPaper spec={spec} drawing={drawing} frame={appearance.figureStyle?.frame} place="sample" cardRef={ref}
      referenceWidth={1024} locked>
      <StylePreview.Provider value={spec.kind==="cumulative"}>
        <ChartView spec={spec} library={{settings:{...appearance,figureStyle:drawing.projected},update:noop}} dark={drawing.dark}
          paletteMode={appearance.paletteMode} labelPosition={drawing.position} selectionVisible={false} onSelect={noop} onWeightsChange={noop}/>
      </StylePreview.Provider>
    </ChartPaper>));
    if(spec.kind==="cumulative"){
      const paper=ref.current;if(!paper)throw new Error("所选纸面未挂载。");
      await waitCumulativeBatchLayout(paper,spec,()=>active()&&ref.current===paper,signal,layoutFrame);
    }else{
      // A bounded pair of paints lets the ordinary FrameContent size itself.
      await layoutFrame(signal);if(!active())throw new Error("已取消这张图的渲染。");
      await layoutFrame(signal);
    }
    const element=ref.current;
    if(!element || !element.isConnected || !active())throw new Error("所选纸面已变化，本项未导出。");
    try{return await previewPinnedChartPng(element,chartBackground(appearance),"authored",settings,signal);}
    catch(error){throw localBatchPaintError(error);}
  }finally{try{root.unmount();}finally{host.remove();}}
}
export function renderLocalChartBatchPng(library:string,work:PinnedLocalChart,active:()=>boolean,settings:BatchRenderSettings,signal?:AbortSignal) {
  return verifiedLocalChartPng(library,work,active,(doc,stillActive,owned)=>drawSavedChart(doc,stillActive,settings,owned),undefined,signal);
}
