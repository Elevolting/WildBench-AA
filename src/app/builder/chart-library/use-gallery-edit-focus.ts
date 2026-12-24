import { useLayoutEffect, useRef } from "react";
import { pinWorkDestination } from "../work-session-headers";
import type { joinedCharts } from "./joined-charts";

type Target = () => HTMLElement | SVGElement | null;
type Work = ReturnType<ReturnType<typeof joinedCharts>["read"]>;
type ReadState = Pick<Work, "dirty" | "status"> & { base?: { id: string; version: number } };
type FocusRequest = { id: string; version: number; saving: boolean; here: () => boolean };

export function galleryFocusAction(next: FocusRequest, id: string, state: ReadState | undefined) {
  if (!next.here() || id !== next.id) return "discard";
  if (!state) return "focus";
  if (state.base?.id !== id) return "discard";
  if (next.saving && state.status === "saving") return "wait";
  if (state.status !== "saved" || state.dirty) return "discard";
  const version = state.base.version;
  return version === next.version || (next.saving && version === next.version + 1) ? "focus" : "discard";
}

/** A save can make the opener inert or replace its SVG node. Resolve it only
 * in the committed view, without taking focus from a subsequent interaction. */
export function useGalleryEditFocus(id: string, session: ReturnType<typeof joinedCharts> | undefined, editing: () => boolean) {
  const pending = useRef<(FocusRequest & { target: Target }) | null>(null);
  useLayoutEffect(() => {
    const next = pending.current;
    if (!next) return;
    const action = galleryFocusAction(next, id, session?.read());
    if (action === "wait") return;
    pending.current = null;
    if (action !== "focus" || editing() || !document.hasFocus() || document.activeElement !== document.body) return;
    const control = next.target();
    if (control?.isConnected && !control.matches(":disabled") && !control.closest("[inert]")) control.focus();
  });

  return (work: string, target: Target) => {
    const library = session?.viewLibrary();
    const state = session?.read();
    const base = state?.base;
    if (session && (!library || base?.id !== work)) return;
    pending.current = { id: work, version: base?.version ?? 0, saving: state?.status === "saving",
      here: pinWorkDestination(library), target };
  };
}
