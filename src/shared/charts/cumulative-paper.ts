import type { FigureFrame } from "../figure-frame";
import type { ChartSpec } from "./chart-spec";

/** Only the compact square with automatic plot/ink dimensions has a
 * registered ordinary/1024px-batch comparison. Keep other saved papers on
 * their existing single-image path until their geometry is independently read. */
export function supportsCumulativeBatchFrame(frame:FigureFrame|undefined):boolean {
  return !!frame && !frame.tableOnly && frame.layout==="compact" && frame.ratio==="1:1" &&
    !frame.trimExtraPaper && !frame.naturalPlotSize && frame.aspectInkWidth===undefined &&
    frame.aspectPlotHeight===undefined && frame.plotHeight===0;
}
export function separatesCumulativeControls(spec:ChartSpec,frame:FigureFrame|undefined):boolean {
  return spec.kind==="cumulative" && spec.measures.length===1 && spec.measures[0].format==="number" &&
    spec.measures[0].scale==="linear" && supportsCumulativeBatchFrame(frame);
}
