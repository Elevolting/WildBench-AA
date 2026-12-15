"use client";

import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from "react";

export const DEFAULT_SPLIT_WIDTH = 460;
export const MIN_SPLIT_WIDTH = 320;
export const MAX_SPLIT_WIDTH = 740;

const storageKey = "wildbench-studio-split-width";

function clampWidth(width: number, maximum: number) {
  return Math.max(MIN_SPLIT_WIDTH, Math.min(width, maximum));
}

function availableWidth(handle: HTMLDivElement) {
  const gridWidth = handle.parentElement?.clientWidth ?? window.innerWidth;
  if (!handle.offsetWidth || !gridWidth) return MAX_SPLIT_WIDTH; // Stacked or hidden.
  return clampWidth(gridWidth - handle.offsetWidth - 420, MAX_SPLIT_WIDTH);
}

export function useStudioSplitWidth() {
  const [preferred, setPreferred] = useState(DEFAULT_SPLIT_WIDTH);
  const [maximum, setMaximum] = useState(MAX_SPLIT_WIDTH);
  const width = clampWidth(preferred, maximum);
  const [isDragging, setDragging] = useState(false);
  const drag = useRef<AbortController | null>(null);

  // Both Studio modes can detach the separator when the editor is folded.
  // Keep the measured limit separate from the user's saved desktop preference.
  const separatorRef = useCallback((handle: HTMLDivElement | null) => {
    if (!handle?.parentElement) return;
    const measure = () => setMaximum(availableWidth(handle));
    const observer = new ResizeObserver(measure);
    observer.observe(handle.parentElement);
    observer.observe(handle);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let saved: string | null = null;
    try { saved = window.localStorage.getItem(storageKey); }
    catch { /* A disabled preference store must not prevent opening the editor. */ }
    let active = true;
    if (saved?.trim() && Number.isFinite(Number(saved))) {
      queueMicrotask(() => {
        if (active) setPreferred(clampWidth(Number(saved), MAX_SPLIT_WIDTH));
      });
    }
    return () => {
      active = false;
      drag.current?.abort();
    };
  }, []);

  function saveWidth(next: number) {
    setPreferred(next);
    try { window.localStorage.setItem(storageKey, String(next)); }
    catch { /* Keep this split in memory only when preferences cannot persist. */ }
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const handle: HTMLDivElement = event.currentTarget;
    const { pointerId, clientX: startX } = event;
    const startWidth = clampWidth(preferred, availableWidth(handle));
    handle.setPointerCapture(pointerId);
    const controller = new AbortController();
    drag.current = controller;
    setDragging(true);

    function widthAt(clientX: number) {
      return clampWidth(startWidth + clientX - startX, availableWidth(handle));
    }

    function finish() {
      controller.abort();
      drag.current = null;
      setDragging(false);
    }

    const options = { signal: controller.signal };
    handle.addEventListener("pointermove", (move) => {
      if (move.pointerId === pointerId) setPreferred(widthAt(move.clientX));
    }, options);
    handle.addEventListener("pointerup", (up) => {
      if (up.pointerId !== pointerId) return;
      finish();
      const next = widthAt(up.clientX);
      if (up.clientX === startX || next === startWidth) setPreferred(preferred);
      else saveWidth(next);
    }, options);
    function cancel(cancelled: PointerEvent) {
      if (cancelled.pointerId !== pointerId) return;
      finish();
      setPreferred(preferred);
    }
    handle.addEventListener("pointercancel", cancel, options);
    document.addEventListener("lostpointercapture", cancel, options);
  }

  function handleDoubleClick() {
    saveWidth(DEFAULT_SPLIT_WIDTH);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Home") {
      event.preventDefault();
      handleDoubleClick();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const step = event.key === "ArrowLeft" ? -20 : 20;
      const limit = availableWidth(event.currentTarget);
      const current = clampWidth(preferred, limit);
      const next = clampWidth(current + step, limit);
      if (next !== current) saveWidth(next);
    }
  }

  return { width, maximum, separatorRef, isDragging, handlePointerDown, handleDoubleClick, handleKeyDown };
}
