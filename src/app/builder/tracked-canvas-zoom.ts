import {maxCanvasZoom,savedViewOwnerKey,type SavedCanvas,type ViewOwner} from "./saved-work-view";

/** Durable screen preferences only. A trusted gesture owns an intent, not a
 * position: only the layout that actually placed its anchor can supply offsets. */
export function trackCanvasZoom(write:(owner:ViewOwner,canvas:SavedCanvas)=>void){
  type Run={id:number;kind:"wheel"|"pinch";target?:number;sample?:SavedCanvas;ended?:boolean};
  let owner:ViewOwner|undefined,key:string|undefined,version:number|undefined,sequence=0,run:Run|undefined;
  const mine=(id:number|undefined)=>id!==undefined && run?.id===id ? run : undefined;
  function deliver(r:Run){
    if(!owner || run!==r || !r.sample || (r.kind==="pinch" && !r.ended))return;
    run=undefined;
    if(savedViewOwnerKey(owner)===key && owner.confirmed?.version===version)write(owner,r.sample);
  }
  return {
    bind(mount:string|undefined,received:ViewOwner|undefined,pending:boolean){
      const checked=pending?undefined:savedViewOwnerKey(received),next=checked && checked===mount?received:undefined;
      const k=next?checked:undefined,v=next?.confirmed?.version;
      if(k!==key||v!==version)run=undefined;
      owner=next;key=k;version=v;
    },
    begin(kind:Run["kind"],trusted:boolean,ready:boolean){
      run=undefined;if(!owner||!trusted||!ready)return;
      run={id:++sequence,kind};return run.id;
    },
    target(id:number|undefined,from:number,to:number){
      const r=mine(id);if(!r || r.ended || !Number.isFinite(from+to) || to<=0 || to>maxCanvasZoom || from===to)return;
      r.target=to;r.sample=undefined;
    },
    placed(id:number|undefined,mode:SavedCanvas["mode"],left:number,top:number,ready:boolean){
      const r=mine(id);if(!r)return;
      if(!ready){run=undefined;return;}
      if(typeof mode!=="number" || mode!==r.target || ![left,top].every(x=>Number.isFinite(x)&&x>=0&&x<=100000))return;
      r.sample={mode,left,top};deliver(r);
    },
    endPinch(id:number|undefined,completed:boolean){
      const r=mine(id);if(!r||r.kind!=="pinch")return;
      if(!completed || r.target===undefined){run=undefined;return;}
      r.ended=true;deliver(r); // The final layout may arrive after touchend.
    },
    discard(id:number|undefined){if(mine(id))run=undefined;},
    reset(){run=undefined;}
  };
}
