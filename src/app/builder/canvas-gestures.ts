import type { ZoomAnchor } from "./canvas-geometry";
import { maxCanvasZoom, savedViews, type SavedCanvas, type ViewOwner } from "./saved-work-view";
import type { trackCanvasZoom } from "./tracked-canvas-zoom";

type Offset = Pick<SavedCanvas, "left" | "top">;
type Drag = Offset & { pointer: number; x: number; y: number; owner?: ViewOwner; last?: SavedCanvas };

/** Space + drag pans the preview. Only a completed, trusted displacement changes a work preference. */
export function watchCanvasPan(view: HTMLElement, signal: AbortSignal,
    owner: () => ViewOwner | undefined, moved: () => SavedCanvas) {
  let space = false;
  let drag: Drag | undefined;
  function flush() {
    if (!drag?.last || !drag.owner) return;
    savedViews.recordUserChange(drag.owner, { canvas: drag.last });
    drag.last = undefined;
  }
  function release() {
    space = false;
    flush();
    if (drag && view.hasPointerCapture(drag.pointer)) view.releasePointerCapture(drag.pointer);
    drag = undefined;
    delete view.dataset.panning;
  }
  view.addEventListener("keydown", event => {
    if (event.target !== view || event.code !== "Space") return;
    event.preventDefault();
    if (event.repeat) return;
    space = true;
    view.dataset.panning = "ready";
  }, { signal });
  view.addEventListener("keyup", event => {
    if (event.code !== "Space") return;
    space = false;
    if (!drag) delete view.dataset.panning;
  }, { signal });
  view.addEventListener("pointerdown", event => {
    if (!space || drag || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY,
      left: view.scrollLeft, top: view.scrollTop, owner: event.isTrusted ? owner() : undefined };
    view.setPointerCapture(event.pointerId);
    view.dataset.panning = "active";
  }, { capture: true, signal });
  view.addEventListener("pointermove", event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const { scrollLeft, scrollTop } = view;
    view.scrollLeft = drag.left + drag.x - event.clientX;
    view.scrollTop = drag.top + drag.y - event.clientY;
    if (scrollLeft === view.scrollLeft && scrollTop === view.scrollTop) return;
    const position = moved();
    if (event.isTrusted && drag.owner) drag.last = position;
  }, { signal });
  view.addEventListener("lostpointercapture", event => {
    if (drag?.pointer !== event.pointerId) return;
    flush();
    drag = undefined;
    if (space) view.dataset.panning = "ready";
    else delete view.dataset.panning;
  }, { signal });
  view.addEventListener("blur", release, { signal });
  window.addEventListener("blur", release, { signal });
  window.addEventListener("pagehide", flush, { signal });
  signal.addEventListener("abort", release, { once: true });
  return flush;
}

type ZoomInput = {
  tracker: ReturnType<typeof trackCanvasZoom>;
  scale: () => number;
  ready: () => boolean;
  interrupt: (event: Event) => void;
  begin: () => void;
  move: (anchor: ZoomAnchor, next: number) => void;
};

function manualScale(from: number, ratio: number) {
  return Math.min(maxCanvasZoom, Math.max(Math.min(0.2, from), from * ratio));
}

/** Wheel and pinch use the same authored point until the browser has placed the scaled paper. */
export function watchCanvasZoom(view: HTMLElement, signal: AbortSignal, input: ZoomInput) {
  const { tracker, ready, interrupt } = input;
  function begin(kind: "wheel" | "pinch", trusted: boolean) {
    const ticket = tracker.begin(kind, trusted, ready());
    if (ticket !== undefined) input.begin();
    return ticket;
  }
  view.addEventListener("wheel", event => {
    interrupt(event);
    if (!event.ctrlKey || !event.cancelable || !event.deltaY || event.defaultPrevented) return;
    event.preventDefault();
    const scale = input.scale(), next = manualScale(scale, Math.exp(-Math.sign(event.deltaY) * 0.13));
    if (next === scale) return;
    const rect = view.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const ticket = begin("wheel", event.isTrusted && event.defaultPrevented);
    input.move({ x, y, left: view.scrollLeft + x, top: view.scrollTop + y, scale, ticket }, next);
  }, { passive: false, signal });

  let pinch: (Omit<ZoomAnchor, "x" | "y"> & { distance: number }) | undefined;
  let cleanup = 0;
  function center(event: TouchEvent) {
    if (event.touches.length !== 2) return;
    const [a, b] = [event.touches[0], event.touches[1]];
    if (!view.contains(a.target as Node) || !view.contains(b.target as Node)) return;
    const rect = view.getBoundingClientRect();
    return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      x: (a.clientX + b.clientX) / 2 - rect.left, y: (a.clientY + b.clientY) / 2 - rect.top };
  }
  function clear() {
    window.clearTimeout(cleanup);
    tracker.discard(pinch?.ticket);
    pinch = undefined;
    delete view.dataset.authorCanvasPinching;
  }
  view.addEventListener("touchstart", event => {
    interrupt(event);
    window.clearTimeout(cleanup);
    if (event.touches.length === 1) clear();
    const mid = center(event);
    if (!mid || mid.distance < 4) {
      tracker.discard(pinch?.ticket);
      pinch = undefined;
      return;
    }
    view.dataset.authorCanvasPinching = "";
    pinch = { distance: mid.distance, left: view.scrollLeft + mid.x, top: view.scrollTop + mid.y,
      scale: input.scale(), ticket: begin("pinch", event.isTrusted && !event.defaultPrevented) };
  }, { passive: true, signal });
  view.addEventListener("touchmove", event => {
    const mid = center(event);
    if (!mid || !pinch || !event.cancelable) return;
    const owns = !event.defaultPrevented;
    event.preventDefault();
    if (!event.isTrusted || !owns || !event.defaultPrevented || !ready()) tracker.discard(pinch.ticket);
    const { x, y } = mid;
    const { left, top, scale, ticket } = pinch;
    input.move({ x, y, left, top, scale, ticket }, manualScale(scale, mid.distance / pinch.distance));
  }, { passive: false, signal });
  function finish(event: TouchEvent) {
    tracker.endPinch(pinch?.ticket, event.type === "touchend" && event.isTrusted && event.touches.length < 2 && ready());
    pinch = undefined;
    if (!event.touches.length) {
      // Keep ownership through pointer-up, which may follow touchend.
      window.clearTimeout(cleanup);
      cleanup = window.setTimeout(clear, 0);
    }
  }
  view.addEventListener("touchend", finish, { passive: true, signal });
  view.addEventListener("touchcancel", finish, { passive: true, signal });
  signal.addEventListener("abort", clear, { once: true });
}
