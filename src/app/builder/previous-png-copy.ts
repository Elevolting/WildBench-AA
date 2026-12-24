/** Ephemeral to one mounted BuilderLayout. Never keep source IDs, labels, image data or errors. */
export type DeliveredCopy = "accepted" | "unknown" | "refused";
export type PreviousCopyCounts = Readonly<Record<DeliveredCopy, number>>;
export const emptyPreviousCopies: PreviousCopyCounts = Object.freeze({accepted:0,unknown:0,refused:0});

export function previousCopyNotices() {
  // Tokens die with the operation; dismissing a notification cannot replay its result.
  const seen=new WeakSet<object>(), listeners=new Set<()=>void>();
  let counts=emptyPreviousCopies;
  function changed(){for(const fn of listeners)fn();}
  return {
    snapshot:()=>counts,
    subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};},
    previous(token:object, result:DeliveredCopy){
      if(seen.has(token))return;
      seen.add(token);counts=Object.freeze({...counts,[result]:Math.min(Number.MAX_SAFE_INTEGER,counts[result]+1)});changed();
    },
    dismiss(shown:PreviousCopyCounts){if(counts!==shown||counts===emptyPreviousCopies)return;counts=emptyPreviousCopies;changed();},
  };
}
export type PreviousCopyStore=ReturnType<typeof previousCopyNotices>;

/** Provider receipt settles in the low-level caller; only the hook knows whether
 * its original card is still current at UI delivery. No write or retry here. */
export function trackCopyDelivery(store:PreviousCopyStore|null, sameOwner:()=>boolean){
  const token={};
  let result:DeliveredCopy|undefined,finished=false;
  return {
    observed(value:DeliveredCopy){if(!finished&&result===undefined)result=value;},
    finish(){
      if(finished)return;finished=true;
      if(result!==undefined&&store&&!sameOwner())store.previous(token,result);
    },
  };
}
