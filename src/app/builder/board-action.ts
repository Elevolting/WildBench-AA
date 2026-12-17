import type { KeyboardEvent, MouseEventHandler } from "react";

/** Keyboard activation has detail 0. Later clicks can target a newly selected board. */
export function onBoardAction(action: () => void): MouseEventHandler<HTMLButtonElement> {
  return event => {
    if (event.detail <= 1) action();
  };
}

// A held key can follow focus from a closing dialog back to its opener.
export function preventRepeatedBoardAction(event: KeyboardEvent<HTMLElement>) {
  if (!event.repeat || event.nativeEvent.isComposing || !(event.target instanceof HTMLButtonElement)) return;
  if (event.key === "Enter" || event.key === " ") event.preventDefault();
}

// Closing a dialog or focusing an offscreen control can move content under
// a physical double click/tap. Only suppress the short, same-point pointer
// continuation. Keyboard actions, wheel or different points are independent.
export function guardPointerContinuation(event: MouseEvent, view: Window | null) {
  const touchRelease = event.type === "pointerup" && (event as PointerEvent).pointerType === "touch";
  if (!view || !event.isTrusted || (!touchRelease && event.detail === 0) || event.button !== 0) return;
  const device = (event as PointerEvent).pointerType || "mouse";
  const tolerance = device === "touch" ? 12 : 5;
  const { clientX, clientY } = event;
  const capture = new AbortController();
  const options = { capture: true, passive: false, signal: capture.signal };
  const timer = view.setTimeout(release, 320);

  function release() {
    view!.clearTimeout(timer);
    capture.abort();
  }
  function stopContinuation(next: MouseEvent) {
    if (!next.isTrusted || next.button !== 0 || (next.type === "click" && next.detail === 0)) return;
    // Compatibility MouseEvents can lack pointerType. The accompanying
    // pointerdown has already checked the device in that case.
    const nextDevice = (next as PointerEvent).pointerType;
    if ((nextDevice && nextDevice !== device) ||
      Math.hypot(next.clientX - clientX, next.clientY - clientY) > tolerance) {
      if (next.type === "pointerdown") release();
      return;
    }
    if (next.cancelable) next.preventDefault();
    next.stopImmediatePropagation();
  }
  for (const type of ["pointerdown", "mousedown", "click", "dblclick"]) {
    view.addEventListener(type, stopContinuation as EventListener, options);
  }
  view.addEventListener("keydown", release, options);
  view.addEventListener("wheel", release, options);
}
