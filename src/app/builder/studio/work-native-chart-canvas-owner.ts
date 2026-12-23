import { validId, type WorkSummary } from "../../../shared/work-library";
import { activeFigurePaper, type FigureFrame } from "../../../shared/figure-frame";
import type { ChartSpec } from "../../../shared/charts/chart-spec";
import { isNativeObservationSpec } from "../../../shared/charts/native-observation-order";
import type { ViewOwner } from "../saved-work-view";

/** UI-only confirmation; directory metadata alone or a pending copy is not an owner. */
export function workNativeCanvasOwner(library:string, bound:string|undefined, directoryConfirmed:boolean,
  itemId:string, bodyId:string, version:number, native:boolean, blocked:boolean, stillCurrent?:()=>boolean):ViewOwner|undefined {
  if(!native || blocked || !directoryConfirmed || (stillCurrent && !stillCurrent()) || !validId(library) || bound!==library ||
     !validId(itemId) || itemId!==bodyId || !Number.isSafeInteger(version) || version<1)return;
  return {editor:"work-chart",source:"saved",joinedLibrary:library,displayWork:itemId,
    confirmed:{library,id:itemId,version},...(stillCurrent?{stillCurrent}:{})};
}

type CanvasRow=Pick<WorkSummary,"kind"|"id"|"version"|"trashed">;
export function workDirectoryConfirmsChart(origin:string,library:string,rows:readonly CanvasRow[],id:string,version:number){
  return validId(origin) && origin===library && rows.some(r=>r.kind==="chart" && !r.trashed && r.id===id && r.version===version);
}
export function framedNativeWorkCanvas(spec:ChartSpec|undefined, frame:FigureFrame|undefined){
  return Boolean(spec && isNativeObservationSpec(spec) && activeFigurePaper(frame));
}
export function workCanvasPhase(native:boolean,busy:boolean,dirty:boolean,locked:boolean,pendingCopy:boolean,invalid:boolean){
  const unsafe = dirty || locked || pendingCopy || invalid;
  return {blocked:busy || unsafe, pending:native && busy && !unsafe};
}
