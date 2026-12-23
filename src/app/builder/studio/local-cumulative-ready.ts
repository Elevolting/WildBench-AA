import type { MetricChartSpec } from "../../../shared/charts/chart-spec";
import { LocalChartBatchFailure } from "../../../shared/local-chart-batch";
import { pngCaptureSteps } from "../chart-library/png-capture-step";

type Expected=Readonly<{label:string;thresholds:number}>;
/** Use the saved selection and visibility, never all rows or visible names as IDs.
 * No measurements is a valid, explicitly labelled paper, not a failed plot. */
export function requireCumulativeBatchAxis(spec:MetricChartSpec) {
  if(spec.kind!=="cumulative" || spec.measures.length!==1 ||
    spec.measures[0].format!=="number" || spec.measures[0].scale!=="linear")
    throw new LocalChartBatchFailure("cumulativeAxis");
}
export function cumulativeBatchExpected(spec:MetricChartSpec):Expected {
  requireCumulativeBatchAxis(spec);
  const rows=spec.selection?.map(i=>spec.rows[i])??spec.rows;
  return {label:spec.measures[0].label,thresholds:new Set(rows.flatMap(r=>
    !r.hidden&&r.values[0]!==null?[r.values[0]]:[])).size};
}

type Sample={panel:HTMLElement;mark:Element;signature:string};
/** Probe the authored DOM rather than a timer or a detached SVG. A measured
 * 214px panel may legitimately have a 250-unit SVG. The same SVG before the
 * ordinary usePlotWidth effect acknowledges 214px is not ready. */
export function readCumulativeBatchLayout(paper:HTMLElement,expected:Expected):Sample|undefined {
  if(!paper.isConnected || paper.dataset.chartKind!=="cumulative")return;
  const panels=paper.querySelectorAll<HTMLElement>('[data-testid="library-cumulative"]');
  if(panels.length!==1)return;
  const panel=panels[0], width=panel.clientWidth;
  if(!panel.isConnected||width<=0||panel.dataset.cumulativeMeasuredWidth!==String(width))return;
  const svgs=panel.querySelectorAll("svg"),states=panel.querySelectorAll('[role="status"]');
  let mark:Element;
  if(expected.thresholds===0){
    if(svgs.length || states.length!==1 || states[0].parentElement!==panel ||
      states[0].textContent!=="所选范围内没有「"+expected.label+"」的有效测量。")return;
    mark=states[0];
  }else{
    if(svgs.length!==1 || states.length)return;
    const svg=svgs[0],v=svg.viewBox.baseVal;
    if(svg.parentElement!==panel || svg.getAttribute("role")!=="img" || svg.getAttribute("aria-label")!==expected.label+"累计分布" ||
      v.x!==0||v.y!==0||v.height!==197||v.width!==Math.max(250,width))return;
    const dots=svg.querySelectorAll("circle");
    if(dots.length!==expected.thresholds || Array.from(dots).some(dot=>["cx","cy"].some(k=>{
      const value=dot.getAttribute(k);return value===null||!value.trim()||!Number.isFinite(Number(value));
    })))return;
    mark=svg;
  }
  if(!mark.isConnected)return;
  const a=paper.getBoundingClientRect(),b=panel.getBoundingClientRect(),m=mark.getBoundingClientRect();
  const dims=[a.width,a.height,b.width,b.height,m.width,m.height,paper.scrollWidth,paper.scrollHeight,panel.scrollWidth,panel.scrollHeight];
  const pos=[b.left-a.left,b.top-a.top,m.left-a.left,m.top-a.top];
  if(dims.some(n=>!Number.isFinite(n)||n<=0)||pos.some(n=>!Number.isFinite(n))||paper.ownerDocument.fonts.status!=="loaded")return;
  return {panel,mark,signature:[width,...dims,...pos].join("|")};
}

/** Two matching, actually observed paints; cancel pending observations and fail
 * closed on a hidden/throttled tab. There is no estimate or fallback PNG. */
export async function waitCumulativeBatchLayout(paper:HTMLElement,spec:MetricChartSpec,active:()=>boolean,
  signal:AbortSignal,frame:(signal:AbortSignal)=>Promise<void>) {
  const expected=cumulativeBatchExpected(spec);
  try{
    await pngCaptureSteps(signal)("累计图纸面",6000,async owned=>{
      let previous:Sample|undefined;
      for(let sample=0;sample<180;sample++){
        owned.throwIfAborted();if(!active())throw new LocalChartBatchFailure("stale");
        await frame(owned);owned.throwIfAborted();if(!active())throw new LocalChartBatchFailure("stale");
        const next=readCumulativeBatchLayout(paper,expected);
        if(next&&previous&&next.panel===previous.panel&&next.mark===previous.mark&&next.signature===previous.signature)return;
        previous=next;
      }
      throw new LocalChartBatchFailure("cumulativeLayout");
    });
  }catch(error){
    signal.throwIfAborted();
    if(error instanceof LocalChartBatchFailure)throw error;
    throw new LocalChartBatchFailure("cumulativeLayout");
  }
}
