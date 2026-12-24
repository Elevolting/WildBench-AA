"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { watchNaturalCanvasScroll } from "./natural-canvas-scroll";
import {trackCanvasZoom} from "./tracked-canvas-zoom";
import paper from "./figure-frame-layout.module.css";
import { createSavedWorkViews, type ViewOwner } from "./saved-work-view";
const savedViews = createSavedWorkViews();

type Mode = "actual" | "width" | "window" | number;

const minZoom = 0.2;
const maxZoom = 2.5;

type CanvasLocation = { mode: Mode; left: number; top: number };
const viewStorage = "wildbench.canvas-view.v1";
const canvasLocations = new Map<string, CanvasLocation>();
const locationLimit = 32;

export function canvasRememberKey(editor: "matrix" | "work-chart" | "gallery-chart" | "studio-ranking", library: string | undefined, work: string | null) {
  return work ? JSON.stringify([editor, library || null, work]) : undefined;
}

function readLocation(key: string | undefined): CanvasLocation | undefined {
  if (!key) return;
  const memory = canvasLocations.get(key);
  if (memory) return memory;
  try {
    const entries: unknown = JSON.parse(sessionStorage.getItem(viewStorage) ?? "[]");
    if (!Array.isArray(entries)) return;
    for (const entry of entries.slice(0, locationLimit)) {
      if (!Array.isArray(entry) || entry[0] !== key) continue;
      const value = entry[1];
      if (!value || !["actual", "window", "width"].includes(value.mode) &&
        !(typeof value.mode === "number" && Number.isFinite(value.mode) && value.mode > 0 && value.mode <= maxZoom)) return;
      if (![value.left, value.top].every(n => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100000)) return;
      return { mode: value.mode, left: value.left, top: value.top };
    }
  } catch { /* The view works normally if tab storage is unavailable. */ }
}

function rememberLocation(key: string, location: CanvasLocation) {
  canvasLocations.delete(key);
  canvasLocations.set(key, location);
  while (canvasLocations.size > locationLimit) canvasLocations.delete(canvasLocations.keys().next().value!);
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(viewStorage) ?? "[]");
    const prior = Array.isArray(raw) ? raw.filter(entry => Array.isArray(entry) && typeof entry[0] === "string" && entry[0] !== key) : [];
    sessionStorage.setItem(viewStorage, JSON.stringify([[key, location], ...prior].slice(0, locationLimit)));
  } catch { /* Browser memory still retains this session. */ }
}

/** This is screen-only geometry. Artwork keeps the same layout coordinate space
 * and export can recover its exact rectangle from the owned transform. */
export function authoredCanvasRect(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const scale = Number(element.closest<HTMLElement>("[data-author-canvas-scale]")?.dataset.authorCanvasScale) || 1;
  if (scale === 1) return { width: rect.width, height: rect.height };
  // CSS transforms are represented as float32 on some engines. Normalize
  // before any caller rounds upward to a raster pixel.
  const layoutUnits = (value: number) => Math.round(value / scale * 64) / 64;
  return { width: layoutUnits(rect.width), height: layoutUnits(rect.height) };
}

export function FigureCanvasViewport({ children, label, rememberKey, savedOwner, ownerPending = false }: { children: ReactNode; label: string; rememberKey?: string; savedOwner?: ViewOwner; ownerPending?: boolean }) {
  const [mode, setMode] = useState<Mode>("actual");
  const [size, setSize] = useState({ width: 0, height: 0, available: 0, maxHeight: 0, origin: 0 });
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const reveal = useRef(false);
  const scaleRef = useRef(1);
  const location = useRef<CanvasLocation>({ mode: "actual", left: 0, top: 0 });
  const restoring = useRef<CanvasLocation | null | undefined>(undefined);
  const initialView = useRef(true);
  // A delayed confirmation must not mistake this mount's initial zero for a prior session location.
  const mountSession = useRef<CanvasLocation | null | undefined>(undefined);
  const persistedRead = useRef(false), interacted = useRef(false), waitingForOwner = useRef(false);
  const ownerKey = savedOwner ? JSON.stringify([savedOwner.editor, savedOwner.joinedLibrary, savedOwner.displayWork]) : undefined;
  const pendingZoom = useRef<{ key:string; owner:ViewOwner; mode:Mode } | undefined>(undefined);
  const [nativeZoom]=useState(()=>trackCanvasZoom((owner,canvas)=>{savedViews.recordUserChange(owner,{canvas});}));
  // A long-lived native listener must see the last committed server-confirmed
  // owner, not the value from the render in which its scrollport first mounted.
  useLayoutEffect(()=>{nativeZoom.bind(rememberKey,savedOwner,ownerPending);},[rememberKey,savedOwner,ownerPending,nativeZoom]);
  const pendingPan = useRef<{ owner:ViewOwner; canvas:CanvasLocation } | undefined>(undefined);
  function flushPan() {
    const p = pendingPan.current; pendingPan.current=undefined;
    if(p) savedViews.recordUserChange(p.owner,{canvas:p.canvas});
  }
  const observing = useRef<ReturnType<typeof watchNaturalCanvasScroll> | undefined>(undefined);
  const measuredViewport = useRef<{ width: number; height: number } | null>(null);
  const resizePosition = useRef<{ left: number; top: number } | null>(null);
  const flushLocation = useRef<() => void>(() => undefined);
  const rail = useRef<HTMLDivElement>(null);
  const space = useRef(false);
  const drag = useRef<{ pointer: number; x: number; y: number; left: number; top: number; owner?: ViewOwner } | null>(null);
  const anchor = useRef<{ x: number; y: number; left: number; top: number; scale: number; ticket?: number } | null>(null);
  const fitWidth = size.width > 0 ? size.available / size.width : 1;
  // Fit commands can zoom farther out than manual zoom to guarantee the whole
  // legal sheet fits. The actual-size command always returns exactly 100%.
  const scale = mode === "actual" ? 1 : mode === "width" ? Math.min(1, fitWidth) :
    mode === "window" ? Math.min(1, fitWidth, size.height > 0 ? size.maxHeight / size.height : 1) : mode;

  useLayoutEffect(() => {
    const view = viewport.current;
    const holder = rail.current;
    const art = holder?.firstElementChild;
    if (!view || !holder || !(art instanceof HTMLElement)) return;
    const measure = () => {
      const layout = authoredCanvasRect(art);
      const next = { width: Math.max(layout.width, art.scrollWidth), height: Math.max(layout.height, art.scrollHeight),
        available: view.clientWidth, origin: art.offsetLeft, maxHeight: Math.max(180, Math.floor(window.innerHeight * 0.65) - 2) };
      const previousView = measuredViewport.current;
      const current = location.current;
      // Resizing can clamp a manual offset even when the user didn't pan
      // (e.g. rotating a phone until the paper fits). Keep the view's wanted
      // offset until there is room again, or until the user takes control.
      if (previousView && (previousView.width !== next.available || previousView.height !== next.maxHeight) &&
          restoring.current === null && current.mode !== "width" && current.mode !== "window") {
        resizePosition.current ??= { left: current.left, top: current.top };
      }
      if (next.available > 0) measuredViewport.current = { width: next.available, height: next.maxHeight };
      setSize(previous => previous.width === next.width && previous.height === next.height &&
        previous.available === next.available && previous.origin === next.origin && previous.maxHeight === next.maxHeight ? previous : next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    observer.observe(art);
    window.addEventListener("resize", measure);
    measure();
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  // With a new owner this keyed component waits for its own paper dimensions.
  // No browser-page scrolling and no artwork or revision is restored here.
  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view || !view.clientHeight || !size.available || !size.width) return;
    if (mountSession.current === undefined) mountSession.current = readLocation(rememberKey) ?? null;
    if (restoring.current === undefined) restoring.current = mountSession.current;
    if (!persistedRead.current && savedOwner) {
      persistedRead.current=true;
      if (!mountSession.current && !interacted.current) {
        restoring.current = savedViews.read(savedOwner)?.canvas ?? null;
      }
    }
    waitingForOwner.current=ownerPending && !mountSession.current && !interacted.current && !persistedRead.current;
    if(waitingForOwner.current) return;
    if (initialView.current) {
      initialView.current = false;
      if (!restoring.current && !interacted.current && size.available <= 600) {
        setMode("width");
        return;
      }
    }
    const earlier = restoring.current;
    if (earlier && mode !== earlier.mode) { setMode(earlier.mode); return; }

    function snapshot() {
      if (!view) return;
      location.current = { mode, left: view.scrollLeft, top: view.scrollTop };
      flushLocation.current();
    }
    if (!earlier) {
      const intended = resizePosition.current;
      if (intended && mode !== "width" && mode !== "window") {
        observing.current?.cancel();
        view.scrollLeft = intended.left;
        view.scrollTop = intended.top;
        if (Math.abs(view.scrollLeft - intended.left) <= 1 && Math.abs(view.scrollTop - intended.top) <= 1) {
          resizePosition.current = null;
        }
      }
      snapshot();
      return;
    }
    let pending = 0;
    let passes = 0;
    function restorePosition() {
      // A plot can expand after its card shell exists. Don't overwrite the
      // remembered position with a clamped zero on its first frame.
      if (!view || !earlier || restoring.current !== earlier) return;
      const maxLeft = view.scrollWidth - view.clientWidth;
      const maxTop = view.scrollHeight - view.clientHeight;
      if (passes++ < 12 && (earlier.left > maxLeft + 1 || earlier.top > maxTop + 1)) {
        pending = requestAnimationFrame(restorePosition);
        return;
      }
      observing.current?.cancel();
      view.scrollLeft = earlier.left;
      view.scrollTop = earlier.top;
      restoring.current = null;
      snapshot();
    }
    restorePosition();
    return () => cancelAnimationFrame(pending);
  }, [mode, rememberKey, size.available, size.width, size.maxHeight, savedOwner, ownerPending]);

  useLayoutEffect(() => {
    const z=pendingZoom.current, view=viewport.current;
    if(!z || !view || mode!==z.mode) return;
    pendingZoom.current=undefined;
    if(z.key===ownerKey && view.clientWidth && view.clientHeight) savedViews.recordUserChange(z.owner,{canvas:{mode,left:view.scrollLeft,top:view.scrollTop}});
  },[mode,ownerKey]);

  // A reader can switch works immediately after a drag, before the queued
  // scroll event. Capture the final offset while the old element still exists.
  useLayoutEffect(() => {
    const view = viewport.current;
    return () => {
      nativeZoom.reset();
      flushPan();
      if (restoring.current !== null) return;
      // A parent native dialog may be closed (zero-sized) before React reaches
      // our cleanup. Such a rectangle must not override the last live offset.
      if (view?.isConnected && view.clientWidth && view.clientHeight) {
        location.current = { ...location.current, left: view.scrollLeft, top: view.scrollTop };
      }
      flushLocation.current();
    };
  }, [nativeZoom]);

  useLayoutEffect(() => {
    scaleRef.current = scale;
    const view = viewport.current;
    const point = anchor.current;
    if (view && point) {
      observing.current?.cancel();
      view.scrollLeft = Math.max(0, point.left * scale / point.scale - point.x);
      view.scrollTop = Math.max(0, point.top * scale / point.scale - point.y);
      location.current = { mode, left: view.scrollLeft, top: view.scrollTop };
      anchor.current = null;
      nativeZoom.placed(point.ticket,mode,view.scrollLeft,view.scrollTop,view.isConnected && !!view.clientWidth &&
        !!view.clientHeight && restoring.current===null && !drag.current);
      if(point.ticket!==undefined)flushLocation.current();
    }
  }, [scale,mode,nativeZoom]);

  useLayoutEffect(() => {
    if (reveal.current) {
      observing.current?.cancel();
      reveal.current = false;
      canvas.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [mode]);

  useEffect(() => {
    const view = viewport.current;
    if (!view) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function finish() {
      nativeZoom.reset();
      flushPan();
      if (view?.isConnected && view.clientWidth && view.clientHeight && restoring.current === null) {
        location.current = { ...location.current, left: view.scrollLeft, top: view.scrollTop };
      }
      flush();
    }
    function interruptRestore(event?: Event) {
      if (event?.isTrusted) {interacted.current=true;waitingForOwner.current=false;}
      resizePosition.current = null;
      if (restoring.current) restoring.current = null;
    }
    function flush() {
      clearTimeout(timer);
      timer = undefined;
      if (rememberKey && restoring.current === null && !waitingForOwner.current) rememberLocation(rememberKey, location.current);
    }
    function scroll() {
      if (restoring.current !== null || !view?.clientWidth || !view.clientHeight) return;
      location.current = { ...location.current, left: view.scrollLeft, top: view.scrollTop };
      clearTimeout(timer);
      timer = setTimeout(flush, 140);
    }
    flushLocation.current = flush;
    view.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("pagehide", finish);
    view.addEventListener("pointerdown", interruptRestore);
    view.addEventListener("keydown", interruptRestore);
    const readyForZoom=()=>view.isConnected && !!view.clientWidth && !!view.clientHeight && restoring.current===null &&
      !waitingForOwner.current && !drag.current;
    const beginZoom=(kind:"wheel"|"pinch",trusted:boolean)=>{
      const id=nativeZoom.begin(kind,trusted,readyForZoom());
      if(id!==undefined){flushPan();pendingZoom.current=undefined;}
      return id;
    };
    const wheel = (event: WheelEvent) => {
      if(event.ctrlKey) observing.current?.cancel();
      interruptRestore(event);
      if (!event.ctrlKey || !event.cancelable || event.deltaY === 0) return;
      const owns=!event.defaultPrevented;
      event.preventDefault();
      const current = scaleRef.current;
      const next = Math.min(maxZoom, Math.max(Math.min(minZoom, current), current * Math.exp(-Math.sign(event.deltaY) * 0.13)));
      if (next === current) return;
      const rect = view.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const ticket=beginZoom("wheel",event.isTrusted&&owns&&event.defaultPrevented);nativeZoom.target(ticket,current,next);
      anchor.current = { x, y, left: view.scrollLeft + x, top: view.scrollTop + y, scale: current, ticket };
      setMode(next);
    };
    const release = () => {
      nativeZoom.reset();
      observing.current?.stop();
      flushPan();
      space.current = false;
      if (drag.current && view.hasPointerCapture(drag.current.pointer)) view.releasePointerCapture(drag.current.pointer);
      drag.current = null;
      delete view.dataset.panning;
    };
    let pinch: { distance: number; left: number; top: number; scale: number; ticket?:number } | null = null;
    const center = (event: TouchEvent) => {
      if (event.touches.length !== 2) return null;
      const [a, b] = [event.touches[0], event.touches[1]];
      if (!view.contains(a.target as Node) || !view.contains(b.target as Node)) return null;
      const rect = view.getBoundingClientRect();
      return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        x: (a.clientX + b.clientX) / 2 - rect.left, y: (a.clientY + b.clientY) / 2 - rect.top };
    };
    let pinchCleanup = 0;
    const resetPinch = () => { nativeZoom.discard(pinch?.ticket);pinch = null; };
    const finishPinch = (event: TouchEvent) => {
      nativeZoom.endPinch(pinch?.ticket,event.type==="touchend" && event.isTrusted && event.touches.length<2 && readyForZoom());
      pinch=null;
      if (!event.touches.length) {
        // Keep ownership through the matching pointer-up, which can follow
        // touchend. A later single-touch sequence starts clean.
        window.clearTimeout(pinchCleanup);
        pinchCleanup = window.setTimeout(() => { delete view.dataset.authorCanvasPinching; }, 0);
      }
    };
    const startPinch = (event: TouchEvent) => {
      interruptRestore(event);
      window.clearTimeout(pinchCleanup);
      if (event.touches.length === 1) delete view.dataset.authorCanvasPinching;
      const mid = center(event);
      if (!mid || mid.distance < 4) { resetPinch(); return; }
      view.dataset.authorCanvasPinching = "";
      pinch = { distance: mid.distance, left: view.scrollLeft + mid.x, top: view.scrollTop + mid.y, scale: scaleRef.current,
        ticket:beginZoom("pinch",event.isTrusted && !event.defaultPrevented) };
    };
    const movePinch = (event: TouchEvent) => {
      const mid = center(event);
      if (!mid || !pinch || !event.cancelable) return;
      const owns=!event.defaultPrevented;
      event.preventDefault();
      const scale = Math.min(maxZoom, Math.max(Math.min(minZoom, pinch.scale), pinch.scale * mid.distance / pinch.distance));
      if(!event.isTrusted || !owns || !event.defaultPrevented || !readyForZoom())nativeZoom.discard(pinch.ticket);
      const point = { x: mid.x, y: mid.y, left: pinch.left, top: pinch.top, scale: pinch.scale,ticket:pinch.ticket };
      observing.current?.cancel();
      if (scale === scaleRef.current) {
        view.scrollLeft = Math.max(0, point.left * scale / point.scale - point.x);
        view.scrollTop = Math.max(0, point.top * scale / point.scale - point.y);
        location.current = { ...location.current, left: view.scrollLeft, top: view.scrollTop };
        nativeZoom.placed(pinch.ticket,location.current.mode,view.scrollLeft,view.scrollTop,readyForZoom());
      } else {
        nativeZoom.target(pinch.ticket,scaleRef.current,scale);
        anchor.current = point;
        setMode(scale);
      }
    };
    view.addEventListener("wheel", wheel, { passive: false });
    view.addEventListener("touchstart", startPinch, { passive: true });
    view.addEventListener("touchmove", movePinch, { passive: false });
    view.addEventListener("touchend", finishPinch, { passive: true });
    view.addEventListener("touchcancel", finishPinch, { passive: true });
    window.addEventListener("blur", release);
    return () => {
      flush();
      flushLocation.current = () => undefined;
      view.removeEventListener("scroll", scroll);
      window.removeEventListener("pagehide", finish);
      view.removeEventListener("pointerdown", interruptRestore);
      view.removeEventListener("keydown", interruptRestore);
      view.removeEventListener("wheel", wheel);
      view.removeEventListener("touchstart", startPinch);
      view.removeEventListener("touchmove", movePinch);
      view.removeEventListener("touchend", finishPinch);
      view.removeEventListener("touchcancel", finishPinch);
      window.clearTimeout(pinchCleanup);
      delete view.dataset.authorCanvasPinching;
      window.removeEventListener("blur", release);
    };
  }, [rememberKey,nativeZoom]);

  useLayoutEffect(() => {
    const view=viewport.current;
    if(!view || !savedOwner || !ownerKey) return;
    const watch=watchNaturalCanvasScroll(view, ()=>
      restoring.current===null && !waitingForOwner.current && !resizePosition.current && !anchor.current &&
      !pendingZoom.current && !drag.current && !reveal.current && !view.hasAttribute("data-author-canvas-pinching") &&
      view.isConnected && !!view.clientWidth && !!view.clientHeight,
      (left,top)=>savedViews.recordUserChange(savedOwner,{canvas:{mode,left,top}}));
    observing.current=watch;
    return ()=>{watch.dispose(); if(observing.current===watch) observing.current=undefined;};
  },[rememberKey, savedOwner, ownerKey, mode, size.available, size.width, size.height, size.maxHeight, size.origin]);

  function choose(next: Mode, trusted:boolean) {
    nativeZoom.reset();
    observing.current?.stop();
    // These buttons live outside the scrollport's pointer listener. An
    // explicit choice must win over a delayed restoration of the old sheet.
    restoring.current = null;
    resizePosition.current = null;
    anchor.current = null;
    const view = viewport.current;
    location.current = { mode: next, left: view?.scrollLeft ?? 0, top: view?.scrollTop ?? 0 };
    pendingZoom.current=undefined;
    if(trusted){
      interacted.current=true;waitingForOwner.current=false;
      flushPan();
      if(savedOwner && ownerKey){
        if(next===mode) savedViews.recordUserChange(savedOwner,{canvas:{...location.current}});
        else pendingZoom.current={key:ownerKey,owner:savedOwner,mode:next};
      }
    }
    flushLocation.current();
    if (next === mode) canvas.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    else { reveal.current = true; setMode(next); }
  }

  const fitted = mode === "width" || mode === "window";
  const extentWidth = Math.ceil(size.width * scale - 1e-6);
  const extentHeight = Math.ceil(size.height * scale - 1e-6);

  return <div ref={canvas} className={paper.authorCanvas}>
    <div role="group" aria-label="画布查看方式" className={paper.canvasTools}>
      <button type="button" data-testid="canvas-fit-window" aria-pressed={mode === "window"} onClick={event => choose("window",event.nativeEvent.isTrusted)}>适合窗口</button>
      <button type="button" data-testid="canvas-fit-width" aria-pressed={mode === "width"} onClick={event => choose("width",event.nativeEvent.isTrusted)}>适合宽度</button>
      <button type="button" data-testid="canvas-actual" aria-pressed={mode === "actual"} onClick={event => choose("actual",event.nativeEvent.isTrusted)}>实际大小</button>
      <output aria-label="画布缩放比例">{Math.round(scale * 100)}%</output>
    </div>
    <div ref={viewport} className={paper.viewport + " " + paper.authorScroll} data-author-canvas-viewport
      tabIndex={0} role="region" aria-label={label}
      onKeyDown={event => {
        if (event.target !== event.currentTarget || event.code !== "Space") return;
        event.preventDefault();
        space.current = true;
        event.currentTarget.dataset.panning = "ready";
      }}
      onKeyUp={event => { if (event.code === "Space") { space.current = false; if (!drag.current) delete event.currentTarget.dataset.panning; } }}
      onBlur={event => {
        if (event.target !== event.currentTarget) return;
        flushPan();
        const view = event.currentTarget;
        space.current = false;
        if (drag.current && view.hasPointerCapture(drag.current.pointer)) view.releasePointerCapture(drag.current.pointer);
        drag.current = null;
        delete view.dataset.panning;
      }}
      onPointerDownCapture={event => {
        if (!space.current || drag.current || !event.isPrimary || event.button !== 0) return;
        const view = event.currentTarget;
        event.preventDefault();
        event.stopPropagation();
        flushPan();
        if(event.nativeEvent.isTrusted) interacted.current=true;
        drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop, owner:event.nativeEvent.isTrusted?savedOwner:undefined };
        view.setPointerCapture(event.pointerId);
        view.dataset.panning = "active";
      }}
      onPointerMove={event => {
        const start = drag.current;
        if (!start || start.pointer !== event.pointerId) return;
        observing.current?.cancel();
        const beforeLeft=event.currentTarget.scrollLeft, beforeTop=event.currentTarget.scrollTop;
        event.currentTarget.scrollLeft = start.left + start.x - event.clientX;
        event.currentTarget.scrollTop = start.top + start.y - event.clientY;
        location.current = { ...location.current, left: event.currentTarget.scrollLeft, top: event.currentTarget.scrollTop };
        if(event.nativeEvent.isTrusted && start.owner && (location.current.left!==beforeLeft || location.current.top!==beforeTop)) pendingPan.current={owner:start.owner,canvas:{...location.current}};
      }}
      onLostPointerCapture={event => {
        if (drag.current?.pointer !== event.pointerId) return;
        flushPan();
        drag.current = null;
        if (space.current) event.currentTarget.dataset.panning = "ready";
        else delete event.currentTarget.dataset.panning;
      }}>
      <div className={paper.canvasExtent} style={size.available ? {
        width: fitted ? Math.min(extentWidth, size.available) : extentWidth,
        height: mode === "window" ? Math.min(extentHeight, size.maxHeight) : extentHeight,
      } : undefined}>
        <div ref={rail} className={paper.canvasRail} data-author-canvas-scale={scale}
          style={size.available ? { width: Math.max(1, size.available), transform: `scale(${scale}) translateX(${-size.origin}px)` } : undefined}>
          {children}
        </div>
      </div>
    </div>
  </div>;
}
