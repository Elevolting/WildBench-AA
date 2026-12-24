import { useLayoutEffect, useRef, useState } from "react";

export interface CardPosition {
  modelId: string;
  trigger: string;
  offset: number;
}

interface FilterPosition extends CardPosition {
  key: string;
}

function findTrigger(results: HTMLElement, trigger: string): HTMLElement | null {
  return results.querySelector<HTMLElement>(`[data-testid="${CSS.escape(trigger)}"]`);
}

export function catalogTop(root: HTMLElement | null): number {
  if (root) return root.getBoundingClientRect().top;
  const header = document.getElementById("studio-model-library-page")?.previousElementSibling;
  if (!header) return 0;
  const position = getComputedStyle(header).position;
  return position === "sticky" || position === "fixed" ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
}

// Mounting adjacent blocks can change the height above this target after the first scroll.
export function alignCatalogTarget(root: HTMLElement | null, target: HTMLElement, offset: number) {
  const controller = new AbortController();
  const observer = new ResizeObserver(align);
  const grid = target.closest("[data-catalog-grid]");
  let frame = 0;
  let layout: { width: number; height: number; top: number } | null = null;
  const scrollTop = () => root ? root.scrollTop : window.scrollY;
  function release() {
    controller.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
  }
  function align() {
    if (!target.isConnected) return release();
    const top = catalogTop(root);
    const height = root ? root.clientHeight : innerHeight - top;
    const rect = target.getBoundingClientRect();
    const desired = Math.max(0, Math.min(offset, height - rect.height));
    const delta = rect.top - top - desired;
    if (Math.abs(delta) > 0.5) (root ?? window).scrollBy({ top: delta, behavior: "instant" });
    if (grid) layout = { width: grid.clientWidth, height: grid.clientHeight, top: scrollTop() };
  }
  function onScroll() {
    if (layout && scrollTop() !== layout.top && grid?.clientWidth === layout.width && grid.clientHeight === layout.height) release();
  }
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    window.addEventListener(type, release, { passive: true, capture: true, signal: controller.signal });
  }
  if (grid) observer.observe(grid);
  align();
  // Native history can restore its own scroll offset after layout effects.
  frame = requestAnimationFrame(() => {
    align();
    // Scrollbar drags and assistive scrolling may have no wheel, pointer or keyboard event.
    (root ?? window).addEventListener("scroll", onScroll, { passive: true, signal: controller.signal });
  });
  return release;
}

function capturePosition(results: HTMLElement, modal: boolean): CardPosition | null {
  const top = catalogTop(modal ? results : null);
  const bottom = modal ? top + results.clientHeight : window.innerHeight;
  for (const card of results.querySelectorAll<HTMLElement>("[data-catalog-card]")) {
    const rect = card.getBoundingClientRect();
    if (rect.top < top - 1 || rect.top >= bottom) continue;
    const { catalogCard, testid } = card.dataset;
    if (catalogCard && testid) return { modelId: catalogCard, trigger: testid, offset: rect.top - top };
  }
  return null;
}

export function useModelLibraryPosition(modal: boolean, detailId: string | undefined, editing: boolean, filterKey: string, searching: boolean) {
  const resultsRef = useRef<HTMLDivElement>(null);
  const [navigation, setNavigation] = useState<{ action: "filter" | "detail" | "search"; lastDetail: CardPosition | null } | null>(null);
  const [positions, setPositions] = useState<readonly FilterPosition[]>([]);
  const previous = searching ? undefined : positions.find(position => position.key === filterKey);
  const destination = navigation?.action === "search" ? null
    : navigation?.action === "detail" ? navigation.lastDetail
    : searching ? null : previous ?? navigation?.lastDetail;

  function rememberCard(position: CardPosition) {
    setPositions(current => [{ ...position, key: filterKey }, ...current.filter(item => item.key !== filterKey)].slice(0, 6));
  }

  function rememberFilters() {
    setNavigation(current => ({ action: "filter", lastDetail: current?.lastDetail ?? null }));
    const results = resultsRef.current;
    if (searching || !results || (modal ? results.scrollTop : window.scrollY) <= 0) return;
    const position = capturePosition(results, modal);
    if (position) rememberCard(position);
  }

  // A typed query is a new view, not a return to a prior card position.
  // Keep filter positions for real filter changes and the browser history.
  function markSearchEdit() {
    setNavigation({ action: "search", lastDetail: null });
  }

  function rememberDetail(modelId: string, trigger: string) {
    const results = resultsRef.current;
    const card = results && findTrigger(results, trigger);
    const top = catalogTop(modal ? results : null);
    const position = { modelId, trigger, offset: card ? card.getBoundingClientRect().top - top : 0 };
    if (!searching) rememberCard(position);
    restoreDetail(position);
    return position;
  }

  function restoreDetail(position: CardPosition) {
    setNavigation({ action: "detail", lastDetail: position });
  }

  function forgetDetail() {
    setNavigation(null);
  }

  useLayoutEffect(() => {
    if (detailId) {
      if (!modal) window.scrollTo({ top: 0, behavior: "instant" });
      document.getElementById("studio-model-library-detail-back")?.focus({ preventScroll: true });
      return;
    }
    const results = resultsRef.current;
    if (editing || !results) return;
    if (navigation?.action === "filter" && modal) results.scrollTo({ top: 0, behavior: "instant" });
    if (!destination) return;
    const card = findTrigger(results, destination.trigger);
    if (!card) {
      // A different tab may have removed the trigger while its detail was open.
      if (navigation?.action === "detail") document.getElementById("studio-model-library-search")?.focus();
      return;
    }
    const root = modal ? results : null;
    if (navigation?.action === "detail") card.focus({ preventScroll: true });
    return alignCatalogTarget(root, card, destination.offset);
  }, [detailId, editing, modal, searching, destination, navigation]);

  useLayoutEffect(() => {
    const results = resultsRef.current;
    if (!results || editing || detailId) return;
    const root = modal ? results : null;
    let frame = 0;
    let release: (() => void) | undefined;
    function followFocus(event: FocusEvent) {
      cancelAnimationFrame(frame);
      release?.();
      const card = event.target;
      if (!(card instanceof HTMLElement) || !card.hasAttribute("data-catalog-card")) return;
      // Let native Tab focus bring an offscreen card into the viewport before measuring its offset.
      frame = requestAnimationFrame(() => {
        if (document.activeElement !== card) return;
        const offset = card.getBoundingClientRect().top - catalogTop(root);
        release = alignCatalogTarget(root, card, offset);
      });
    }
    results.addEventListener("focusin", followFocus);
    return () => {
      cancelAnimationFrame(frame);
      release?.();
      results.removeEventListener("focusin", followFocus);
    };
  }, [modal, detailId, editing, filterKey]);

  return { resultsRef, rememberFilters, markSearchEdit, rememberDetail, restoreDetail, forgetDetail, returnModelId: destination?.modelId ?? null };
}
