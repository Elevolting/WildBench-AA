"use client";

import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { watchNaturalCanvasScroll } from "./natural-canvas-scroll";
import { trackCanvasZoom } from "./tracked-canvas-zoom";
import { canvasSize, zoomOffset, type ZoomAnchor } from "./canvas-geometry";
import { watchCanvasPan, watchCanvasZoom } from "./canvas-gestures";
import { readLocation, rememberLocation, savedViews, savedViewOwnerKey, type SavedCanvas, type ViewOwner } from "./saved-work-view";
import paper from "./figure-frame-layout.module.css";

type Mode = SavedCanvas["mode"];
type ViewportProps = {
  children: ReactNode;
  label: string;
  rememberKey?: string;
  savedOwner?: ViewOwner;
  ownerPending?: boolean;
};

export function FigureCanvasViewport({ children, label, rememberKey, savedOwner, ownerPending }: ViewportProps) {
  const [mode, setMode] = useState<Mode>("actual");
  const [size, setSize] = useState({ width: 0, height: 0, available: 0, maxHeight: 0, origin: 0 });
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const reveal = useRef(false);
  const scaleRef = useRef(1);
  const location = useRef<SavedCanvas>({ mode: "actual", left: 0, top: 0 });
  const restoring = useRef<SavedCanvas | null | undefined>(undefined);
  const initialView = useRef(true);
  // A delayed confirmation must not mistake this mount's initial zero for a prior session location.
  const mountSession = useRef<SavedCanvas | null | undefined>(undefined);
  const persistedRead = useRef(false), interacted = useRef(false), waitingForOwner = useRef(false);
  const pendingZoom = useRef<{ key: string; owner: ViewOwner; mode: Mode } | undefined>(undefined);
  const [nativeZoom] = useState(() => trackCanvasZoom((owner, canvas) => savedViews.recordUserChange(owner, { canvas })));
  useLayoutEffect(() => {
    nativeZoom.bind(rememberKey, savedOwner, !!ownerPending);
  }, [rememberKey, savedOwner, ownerPending, nativeZoom]);
  const gestureOwner = useEffectEvent(() =>
    !ownerPending && rememberKey && savedViewOwnerKey(savedOwner) === rememberKey ? savedOwner : undefined);
  const observing = useRef<ReturnType<typeof watchNaturalCanvasScroll> | undefined>(undefined);
  const measuredViewport = useRef<{ width: number; height: number } | null>(null);
  const resizePosition = useRef<{ left: number; top: number } | null>(null);
  const flushLocation = useRef<() => void>(() => undefined);
  const rail = useRef<HTMLDivElement>(null);
  const anchor = useRef<ZoomAnchor | null>(null);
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
      const next = canvasSize(art, view);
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
      persistedRead.current = true;
      if (!mountSession.current && !interacted.current) {
        restoring.current = savedViews.read(savedOwner)?.canvas ?? null;
      }
    }
    waitingForOwner.current = !!ownerPending && !mountSession.current && !interacted.current && !persistedRead.current;
    if (waitingForOwner.current) return;
    if (initialView.current) {
      initialView.current = false;
      if (!restoring.current && !interacted.current && size.available <= 600) {
        setMode("width");
        return;
      }
    }
    const earlier = restoring.current;
    if (earlier && mode !== earlier.mode) { setMode(earlier.mode); return; }

    function position(wanted: { left: number; top: number } | null) {
      if (!view) return;
      if (wanted) {
        observing.current?.cancel();
        view.scrollLeft = wanted.left;
        view.scrollTop = wanted.top;
      }
      const left = view.scrollLeft, top = view.scrollTop;
      // A larger viewport can clamp both offsets to zero. Keep the user's position
      // through a reload until the layout admits it again or a new gesture supersedes it.
      resizePosition.current = wanted && (Math.abs(left - wanted.left) > 1 || Math.abs(top - wanted.top) > 1)
        ? { left: wanted.left, top: wanted.top } : null;
      location.current = { mode, left, top };
      flushLocation.current();
    }
    if (!earlier) {
      position(mode === "width" || mode === "window" ? null : resizePosition.current);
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
      restoring.current = null;
      position(earlier);
    }
    restorePosition();
    return () => cancelAnimationFrame(pending);
  }, [mode, rememberKey, size.available, size.width, size.height, size.maxHeight, savedOwner, ownerPending]);

  useLayoutEffect(() => {
    const pending = pendingZoom.current, view = viewport.current;
    if (!pending || !view || mode !== pending.mode) return;
    pendingZoom.current = undefined;
    if (pending.key === savedViewOwnerKey(savedOwner) && pending.owner.confirmed?.version === savedOwner?.confirmed?.version &&
        view.clientWidth && view.clientHeight) {
      savedViews.recordUserChange(pending.owner, { canvas: { mode, left: view.scrollLeft, top: view.scrollTop } });
    }
  }, [mode, savedOwner]);

  const place = useEffectEvent((view: HTMLElement, point: ZoomAnchor, at: number, next: Mode) => {
    observing.current?.cancel();
    view.scrollTo(zoomOffset(point, at));
    location.current = { mode: next, left: view.scrollLeft, top: view.scrollTop };
    nativeZoom.placed(point.ticket, next, view.scrollLeft, view.scrollTop, ready(view));
    if (point.ticket !== undefined) flushLocation.current();
  });

  function ready(view: HTMLElement) {
    return view.isConnected && !!view.clientWidth && !!view.clientHeight && restoring.current === null &&
      !waitingForOwner.current && view.dataset.panning !== "active";
  }

  useLayoutEffect(() => {
    scaleRef.current = scale;
    const view = viewport.current, point = anchor.current;
    if (view && point) {
      anchor.current = null;
      place(view, point, scale, mode);
    }
    if (reveal.current) {
      observing.current?.cancel();
      reveal.current = false;
      canvas.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [scale, mode]);

  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function flush() {
      clearTimeout(timer);
      if (rememberKey && restoring.current === null && !waitingForOwner.current) {
        const intended = resizePosition.current;
        rememberLocation(rememberKey, intended ? { ...location.current, ...intended } : location.current);
      }
    }
    function sample() {
      if (view?.isConnected && view.clientWidth && view.clientHeight && restoring.current === null) {
        location.current = { ...location.current, left: view.scrollLeft, top: view.scrollTop };
      }
      return location.current;
    }
    function finish() {
      nativeZoom.reset();
      sample();
      flush();
    }
    function interrupt(event: Event) {
      if (event.isTrusted) {
        interacted.current = true;
        waitingForOwner.current = false;
      }
      resizePosition.current = null;
      restoring.current = null;
    }
    flushLocation.current = flush;
    view.addEventListener("scroll", () => {
      sample();
      clearTimeout(timer);
      timer = setTimeout(flush, 140);
    }, { passive: true, signal });
    window.addEventListener("pagehide", finish, { signal });
    view.addEventListener("pointerdown", interrupt, { capture: true, signal });
    view.addEventListener("keydown", interrupt, { signal });
    const flushPan = watchCanvasPan(view, signal, () => gestureOwner(), () => {
      observing.current?.cancel();
      return sample();
    });
    watchCanvasZoom(view, signal, {
      tracker: nativeZoom, scale: () => scaleRef.current, ready: () => ready(view), interrupt,
      begin: () => { flushPan(); pendingZoom.current = undefined; },
      move: (point, next) => {
        if (next === scaleRef.current) return place(view, point, next, location.current.mode);
        observing.current?.cancel();
        nativeZoom.target(point.ticket, scaleRef.current, next);
        anchor.current = point;
        setMode(next);
      },
    });
    window.addEventListener("blur", () => { nativeZoom.reset(); observing.current?.stop(); }, { signal });
    return () => {
      // The parent can hide the dialog before cleanup. Never save its zero-sized rectangle.
      finish();
      controller.abort();
      flushLocation.current = () => undefined;
    };
  }, [rememberKey, nativeZoom]);

  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view || !savedOwner || ownerPending || !rememberKey || savedViewOwnerKey(savedOwner) !== rememberKey) return;
    const watch = watchNaturalCanvasScroll(view, () => ready(view) && !resizePosition.current && !anchor.current &&
      !pendingZoom.current && !reveal.current && !view.hasAttribute("data-author-canvas-pinching"),
      (left, top) => savedViews.recordUserChange(savedOwner, { canvas: { mode, left, top } }));
    observing.current = watch;
    return () => { watch.dispose(); if (observing.current === watch) observing.current = undefined; };
  }, [rememberKey, savedOwner, ownerPending, mode, size]);

  function choose(next: Mode, trusted: boolean) {
    nativeZoom.reset();
    observing.current?.stop();
    // These buttons live outside the scrollport's pointer listener. An
    // explicit choice must win over a delayed restoration of the old sheet.
    restoring.current = null;
    resizePosition.current = null;
    anchor.current = null;
    const view = viewport.current;
    location.current = { mode: next, left: view?.scrollLeft ?? 0, top: view?.scrollTop ?? 0 };
    pendingZoom.current = undefined;
    if (trusted) {
      interacted.current = true;
      waitingForOwner.current = false;
      if (savedOwner && !ownerPending && rememberKey && savedViewOwnerKey(savedOwner) === rememberKey) {
        if (next === mode) savedViews.recordUserChange(savedOwner, { canvas: location.current });
        else pendingZoom.current = { key: rememberKey, owner: savedOwner, mode: next };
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
      {(["window", "width", "actual"] as const).map(value => <button key={value} type="button"
        data-testid={value === "actual" ? "canvas-actual" : "canvas-fit-" + value} aria-pressed={mode === value}
        onClick={event => choose(value, event.nativeEvent.isTrusted)}>
        {{ window: "适合窗口", width: "适合宽度", actual: "实际大小" }[value]}
      </button>)}
      <output aria-label="画布缩放比例">{Math.round(scale * 100)}%</output>
    </div>
    <div ref={viewport} className={paper.viewport + " " + paper.authorScroll} data-author-canvas-viewport
      data-testid="canvas-viewport" tabIndex={0} role="region" aria-label={label}>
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
