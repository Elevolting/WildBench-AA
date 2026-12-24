import { isProtectedChartWorkText } from "../../../shared/charts/chart-work-document";
import { LocalChartBatchFailure, supportsLocalChartBatchKind } from "../../../shared/local-chart-batch";
import { readChartDocument, type ChartDocument } from "../../../shared/charts/chart-document";
import { validId } from "../../../shared/work-library";
import type { Item } from "../../../shared/work-items";
import { joinedHeaders } from "../work-session-headers";
import { verifyExportHead, type ExportHead } from "../live-export-head";
import { ProtectedChartDetailRequired, workClient } from "./work-client";
import { requireCumulativeBatchAxis } from "../chart-library/cumulative-paper-ready";
import { supportsCumulativeBatchFrame } from "../../../shared/charts/cumulative-paper";

export type PinnedLocalChart={id:string;version:number;title:string;kind:"chart"};
export interface LocalChartBatchRead {
  library:()=>string|undefined;
  verify:(attempt:ExportHead,signal?:AbortSignal)=>Promise<void>;
  read:(id:string,signal?:AbortSignal)=>Promise<Item>;
}
const ordinary:LocalChartBatchRead={
  library:()=>joinedHeaders()["X-WildBench-Library"],verify:verifyExportHead,read:workClient.read,
};

/** Each render gets its own pre- and post-check, even on a one-item retry.
 * Never read a protected projection by another route, adopt a newer version,
 * call a write API, decorate the filename with a work ID, or use the live editor. */
export async function verifiedLocalChartPng(library:string, work:PinnedLocalChart, active:()=>boolean,
  draw:(document:ChartDocument,active:()=>boolean,signal?:AbortSignal)=>Promise<Blob>, io:LocalChartBatchRead=ordinary, signal?:AbortSignal) {
  const check=()=>{
    signal?.throwIfAborted();
    if(!active() || !validId(library) || io.library()!==library) throw new LocalChartBatchFailure("stale");
    if(work.kind!=="chart" || !validId(work.id) || !Number.isSafeInteger(work.version) || work.version<1) throw new LocalChartBatchFailure("stale");
  };
  const head:ExportHead={library,kind:"chart",id:work.id,version:work.version};
  const verify=async()=>{check();try{await io.verify(head,signal);}catch{check();throw new LocalChartBatchFailure("stale");}check();};
  await verify();
  // It can disappear, become unreadable, or move between head verification and GET.
  // Report a fixed reason only; never copy a server path/title/version into the archive.
  let item:Item;
  try{item=await io.read(work.id,signal);}catch(error){
    check();
    if(error instanceof ProtectedChartDetailRequired && error.library===library && error.itemId===work.id){
      // The denied GET deliberately contains no version. Only a fresh ordinary
      // directory read can confirm it still describes this pinned chart.
      await verify();throw new LocalChartBatchFailure("protected");
    }
    throw new LocalChartBatchFailure("stale");
  }
  check();
  const body=item?.body;
  if(item?.id!==work.id || item.version!==work.version || body?.id!==work.id || body.kind!=="chart" || typeof body.document!=="string") {
    throw new LocalChartBatchFailure("stale");
  }
  if(isProtectedChartWorkText(body.document))throw new LocalChartBatchFailure("protected");
  const document=readChartDocument(body.document);
  if(document.spec.title!==work.title)throw new LocalChartBatchFailure("stale");
  if(!supportsLocalChartBatchKind(document.spec.kind))throw new LocalChartBatchFailure("unsupported");
  if(document.spec.kind==="cumulative"){
    requireCumulativeBatchAxis(document.spec);
    if(!supportsCumulativeBatchFrame(document.appearance.figureStyle?.frame))throw new LocalChartBatchFailure("cumulativeFrame");
  }
  check();const png=await draw(document,active,signal);check();
  if(png.type!=="image/png" || png.size<24)throw new Error("未得到有效的图表 PNG。");
  await verify();return png;
}
