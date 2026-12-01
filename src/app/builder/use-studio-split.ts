"use client";

import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";

export const DEFAULT_SPLIT_WIDTH = 460;
export const MIN_SPLIT_WIDTH = 320;
export const MAX_SPLIT_WIDTH = 740;

const storageKey = "wildbench-studio-split-width";

function clampWidth(width: number, maximum: number) {
  return Math.max(MIN_SPLIT_WIDTH, Math.min(width, maximum));
}

function availableWidth(handle: HTMLDivElement) {
  const gridWidth = handle.parentElement?.clientWidth ?? window.innerWidth;
  return Math.min(MAX_SPLIT_WIDTH, window.innerWidth - 420, gridWidth - handle.offsetWidth - 420);
}

export function useStudioSplitWidth() {
  const [width, setWidth] = useState(DEFAULT_SPLIT_WIDTH);
  const [isDragging, setDragging] = useState(false);
  const drag = useRef<AbortController | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem(storageKey);
    let active = true;
    if (saved?.trim() && Number.isFinite(Number(saved))) {
      queueMicrotask(() => {
        if (active) setWidth(clampWidth(Number(saved), MAX_SPLIT_WIDTH));
      });
    }
    return () => {
      active = false;
      drag.current?.abort();
    };
  }, []);

  function saveWidth(next: number) {
    setWidth(next);
    localStorage.setItem(storageKey, String(next));
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const handle: HTMLDivElement = event.currentTarget;
    const { pointerId, clientX: startX } = event;
    const startWidth = width;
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
      if (move.pointerId === pointerId) setWidth(widthAt(move.clientX));
    }, options);
    handle.addEventListener("pointerup", (up) => {
      if (up.pointerId !== pointerId) return;
      finish();
      saveWidth(widthAt(up.clientX));
    }, options);
    function cancel(cancelled: PointerEvent) {
      if (cancelled.pointerId !== pointerId) return;
      finish();
      setWidth(startWidth);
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
      saveWidth(clampWidth(width + step, availableWidth(event.currentTarget)));
    }
  }

  return { width, isDragging, handlePointerDown, handleDoubleClick, handleKeyDown };
}
