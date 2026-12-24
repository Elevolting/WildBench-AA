/** This observer never drives a native scroll. A scroll event alone cannot authorize a saved view. */
export function watchNaturalCanvasScroll(v: HTMLElement, ready: () => boolean,
  save: (left: number, top: number) => void) {
  type Kind = "wheel" | "key" | "finger";
  const geom = () => [v.clientWidth,v.clientHeight,v.scrollWidth,v.scrollHeight].join(":");
  const time = () => performance.now();
  let intent: { kind: Kind; g: string; x: number; y: number; dx: number; dy: number;
    last: number; sample?: [number,number] } | undefined;
  let finger: {id:number;x:number;y:number} | undefined;
  let finishTimer: ReturnType<typeof setTimeout> | undefined;
  // A complete location is witnessed only on a matching scroll; never read a late DOM position at flush.
  const send = () => {
    clearTimeout(finishTimer);
    if (intent?.sample && ready() && geom() === intent.g) save(...intent.sample);
    intent=undefined;
  };
  const cancel = () => {clearTimeout(finishTimer);intent=undefined;finger=undefined;};
  const arm = (kind: Kind, dx: number, dy: number) => {
    if ((!dx&&!dy) || !Number.isFinite(dx) || !Number.isFinite(dy) || !ready()) return;
    const t=time(), g=geom();
    const i=intent;
    if(!i || i.kind!==kind || i.g!==g || t-i.last>240 ||
       (dx*i.dx<0 || dy*i.dy<0)) {
      send();
      intent={kind,g,x:v.scrollLeft,y:v.scrollTop,dx:0,dy:0,last:t};
    }
    const s=intent!;
    s.dx+=dx;s.dy+=dy;s.last=t;
    clearTimeout(finishTimer);finishTimer=setTimeout(send,280);
  };
  function isOwnSurface(target: EventTarget|null) {
    if(!(target instanceof Element)) return false;
    for(let n:Element|null=target;n && n!==v;n=n.parentElement) {
      if(n.matches("input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=slider]")) return false;
      if(n instanceof HTMLElement && (n.clientHeight<n.scrollHeight || n.clientWidth<n.scrollWidth)) {
        const css=getComputedStyle(n);
        if((n.clientHeight<n.scrollHeight && /auto|scroll|overlay/.test(css.overflowY)) ||
           (n.clientWidth<n.scrollWidth && /auto|scroll|overlay/.test(css.overflowX))) return false;
      }
    }
    return v.contains(target);
  }
  const wheel=(e:WheelEvent) => {
    if (!e.isTrusted || !isOwnSurface(e.target) || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) {cancel();return;}
    const sx=e.deltaMode===1?24:e.deltaMode===2?v.clientWidth:1;
    const sy=e.deltaMode===1?24:e.deltaMode===2?v.clientHeight:1;
    const swap=e.shiftKey&&!e.deltaX;
    arm("wheel",swap?e.deltaY*sx:e.deltaX*sx,swap?0:e.deltaY*sy);
  };
  const key=(e:KeyboardEvent) => {
    if (!e.isTrusted || e.defaultPrevented || e.target!==v || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) {cancel();return;}
    const d:Record<string,[number,number]>={ArrowLeft:[-64,0],ArrowRight:[64,0],ArrowUp:[0,-64],ArrowDown:[0,64],
      PageUp:[0,-v.clientHeight],PageDown:[0,v.clientHeight],Home:[0,-v.scrollTop],End:[0,v.scrollHeight-v.clientHeight-v.scrollTop]};
    if(d[e.key]) arm("key",...d[e.key]); else cancel();
  };
  const start=(e:TouchEvent) => {
    send();cancel();
    if(!e.isTrusted || !isOwnSurface(e.target) || e.defaultPrevented || e.touches.length!==1 || !ready()) return;
    const p=e.touches[0];finger={id:p.identifier,x:p.clientX,y:p.clientY};
  };
  const move=(e:TouchEvent) => {
    const p=e.touches[0], f=finger;
    if(!f || !e.isTrusted || e.defaultPrevented || e.touches.length!==1 || p.identifier!==f.id) {cancel();return;}
    arm("finger",f.x-p.clientX,f.y-p.clientY);f.x=p.clientX;f.y=p.clientY;
  };
  const end=(e:TouchEvent) => {
    if(!e.isTrusted || e.touches.length || e.type==="touchcancel") {cancel();return;}
    finger=undefined;
    // Only the finger-tracked displacement is authorized. Do not guess inertial tails.
  };
  const ok=(movement:number, budget:number) => Math.abs(movement)<=1 ||
    movement*budget>0 && Math.abs(movement)<=Math.abs(budget)*1.25+3;
  const scroll=(e:Event) => {
    const i=intent;if(!i)return;
    if(!e.isTrusted || e.target!==v || !ready() || geom()!==i.g || time()-i.last>270) {cancel();return;}
    const x=v.scrollLeft,y=v.scrollTop, dx=x-i.x, dy=y-i.y;
    if (!ok(dx,i.dx) || !ok(dy,i.dy)) {send();return;}
    if(Math.abs(dx)>1 || Math.abs(dy)>1) i.sample=[x,y];
    else i.sample=undefined;
  };
  const stop=()=>{send();finger=undefined;};
  // Do not listen to scrollend: an old queued scrollend can belong to a different gesture.
  v.addEventListener("wheel",wheel,{passive:true});
  v.addEventListener("keydown",key);
  v.addEventListener("touchstart",start,{passive:true});
  v.addEventListener("touchmove",move,{passive:true});
  v.addEventListener("touchend",end);
  v.addEventListener("touchcancel",end);
  v.addEventListener("scroll",scroll,{passive:true});
  v.addEventListener("pointerdown",stop);
  v.addEventListener("focusin",cancel);
  window.addEventListener("pagehide",stop);
  window.addEventListener("resize",cancel);
  return {cancel, stop, dispose() {
    stop();v.removeEventListener("wheel",wheel);v.removeEventListener("keydown",key);
    v.removeEventListener("touchstart",start);v.removeEventListener("touchmove",move);
    v.removeEventListener("touchend",end);v.removeEventListener("touchcancel",end);
    v.removeEventListener("scroll",scroll);v.removeEventListener("pointerdown",stop);
    v.removeEventListener("focusin",cancel);window.removeEventListener("pagehide",stop);window.removeEventListener("resize",cancel);
  }};
}
