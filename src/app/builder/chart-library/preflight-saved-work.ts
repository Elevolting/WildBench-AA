import type { Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { joinedHeaders, watchJoinedRead } from "../work-session-headers";
import { verifyExportHead, type ExportHead } from "../studio/live-export-head";
import { verifiedPngBytes } from "./png-capture-step";

export type PreflightWork=Readonly<{base?:Item;dirty:boolean}>;
type Target=Readonly<{library?:string;id:string;work?:PreflightWork;pendingStyle?:boolean}>;
export class PreflightHeadError extends Error {}

/** Preview represents applied pixels, not authorisation to export a stale library head.
 * Keep the exact binding alive through synchronous URL delivery; do not open/reload the body. */
export async function withSavedPreflight<T>(target:Target,controller:AbortController,active:()=>boolean,
  draw:(signal:AbortSignal)=>Promise<T>,deliver:(value:T,confirmedVersion?:number)=>void):Promise<void>{
  const {library,id,work}=target,{signal}=controller;
  const release=library?watchJoinedRead(library,controller):()=>{};
  const changed="工作库、作品或已保存版本已变化，请刷新作品后重新预检。";
  const check=()=>{
    signal.throwIfAborted();
    if(!active() || (library && joinedHeaders()["X-WildBench-Library"]!==library) || (work && !validId(library)))
      throw new PreflightHeadError(changed);
  };
  try{
    check();const base=work?.base;
    let head:ExportHead|undefined;
    if(!target.pendingStyle && base && !work?.dirty && base.version!==0){
      if(!validId(library)||!validId(id)||base.id!==id||base.body.id!==id||base.body.kind!=="chart"||
        !Number.isSafeInteger(base.version)||base.version<1)throw new PreflightHeadError(changed);
      head={library,id,kind:"chart",version:base.version};
    }
    // Use the ordinary list gate used for a PNG download, with the same bounded, abortable pre/post stages.
    const confirmed=head;
    const verify=confirmed?async(owned?:AbortSignal)=>{
      check();
      try{await verifyExportHead(confirmed,owned);}catch(cause){
        owned?.throwIfAborted();check();throw new PreflightHeadError(cause instanceof Error?cause.message:"未能核对工作库 v"+confirmed.version+"。",{cause});
      }
      check();
    }:undefined;
    // The PNG stage can time out outside its callback. Classify by the caller's actual
    // phase, never by matching error text; preserve cancellation and raster errors.
    let checkingHead=Boolean(confirmed),value:T;
    try{
      value=await verifiedPngBytes(async()=>{
        check();checkingHead=false;
        const rendered=await draw(signal);
        checkingHead=Boolean(confirmed);return rendered;
      },verify,{signal,before:verify});
    }catch(cause){
      if(checkingHead&&!signal.aborted&&!(cause instanceof PreflightHeadError))
        throw new PreflightHeadError(cause instanceof Error?cause.message:changed,{cause});
      throw cause;
    }
    check();deliver(value,confirmed?.version);
  }finally{release();}
}
