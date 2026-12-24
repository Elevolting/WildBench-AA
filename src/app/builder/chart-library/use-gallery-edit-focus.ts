import { useLayoutEffect, useRef } from "react";
import { pinWorkDestination } from "../work-session-headers";
import type { joinedCharts } from "./joined-charts";

type Target = () => HTMLElement | SVGElement | null;

/** A save can make the opener inert or replace its SVG node. Resolve it only
 * in the committed view, without taking focus from a subsequent interaction. */
export function useGalleryEditFocus(id: string, session: ReturnType<typeof joinedCharts> | undefined) {
  const pending = useRef<{ id: string; version: number; here: () => boolean; target: Target } | null>(null);
  useLayoutEffect(() => {
    const next = pending.current;
    if (!next) return;
    const state = session?.read();
    if (state?.status === "saving" && state.base?.id === next.id && next.here()) return;
    pending.current = null;
    if (!next.here() || id !== next.id || document.activeElement !== document.body) return;
    if (state && (state.status !== "saved" || state.dirty || state.base?.id !== id ||
        (state.base.version !== next.version && state.base.version !== next.version + 1))) return;
    next.target()?.focus();
  });

  return (work: string, target: Target) => {
    const library = session?.viewLibrary();
    const base = session?.read().base;
    if (session && (!library || base?.id !== work)) return;
    pending.current = { id: work, version: base?.version ?? 0, here: pinWorkDestination(library), target };
  };
}
