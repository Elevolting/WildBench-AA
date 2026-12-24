import { sampleHeaders } from "../../shared/work-library";
import { WorkConflict } from "./studio/work-conflict";

export interface LibraryIdentity { id: string; name: string }
export function matrixSelectionKey(library: string) { return "wildbench.matrix-selection.v1." + library; }
export const matrixHandoffKey = "wildbench.matrix-handoff.v1";
let selected: string | undefined;
let bindingEpoch=0;
/** Keep the exact destination of a local intent, including browser-only mode.
 * Leaving and rejoining the same library is a new binding. No storage or HTTP. */
export function pinWorkDestination(expected: string | undefined) {
  const epoch = bindingEpoch, matched = selected === expected;
  return () => matched && selected === expected && bindingEpoch === epoch;
}

/** Fail a suspended operation if its browser or library visit ended. */
export function pinWorkVisit(expected: string | undefined) {
  const current = pinWorkDestination(expected);
  return () => {
    if (!current()) throw new WorkConflict("工作库已切换，操作已停止。请回到原库核对结果。");
  };
}

/** Read the confirmed destination's current visit, never its contents. A
 * render may capture this number, but only the committed view may use it. */
export function workDestinationEpoch(library: string): number | undefined {
  return library && selected === library ? bindingEpoch : undefined;
}
/** WorkCenter preferences still require a confirmed, nonempty library. */
export function pinWorkCenterView(library:string){
  return library ? pinWorkDestination(library) : () => false;
}
const readPins = new Set<() => void>();
export function bindLibrary(id?: string) {
  if(selected===id)return;
  selected=id;bindingEpoch++;for(const check of readPins)check();
}
/** Invalidate a long read at the actual A→B binding, before any React paint.
 * Calling the returned disposer releases only this operation's observer. */
export function watchJoinedRead(library:string,controller:AbortController) {
  const check=()=>{if(selected!==library)controller.abort(new Error("工作库已切换。"));};
  const release=()=>{readPins.delete(check);controller.signal.removeEventListener("abort",release);};
  if(!controller.signal.aborted){readPins.add(check);controller.signal.addEventListener("abort",release,{once:true});check();}
  return release;
}
export function joinedHeaders(): Record<string, string> {
  return selected ? { ...sampleHeaders, "X-WildBench-Library": selected } : { ...sampleHeaders };
}
