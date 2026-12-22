import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { chartBackground } from "./chart-surface";
import { verifyExportHead } from "../studio/live-export-head";
import { joinedHeaders } from "../work-session-headers";
import { isFigureDraft, type joinedCharts } from "./joined-charts";
import type { LibraryCard } from "./chart-library-session";
import { isRepeatedExportActivation } from "./export-activation";
import { copyChartPng, exportChartPng } from "./export-chart-png";

export function useChartImage(current: LibraryCard, onError: (message: string) => void, choices: object,
    library?: string, read?: ReturnType<typeof joinedCharts>["read"]) {
  const work = read?.();
  const card = useRef<HTMLElement>(null);
  const view = useMemo(() => ({ current, library, work, choices }), [current, library, work, choices]);
  const active = useRef<symbol | null>(null);
  const lastActivation = useRef<HTMLButtonElement | null>(null);
  const [pending, setPending] = useState<{ view: typeof view; action: "download" | "copy" | "document" } | null>(null);
  const [copied, setCopied] = useState<typeof view | null>(null);
  const [cardError, setCardError] = useState<{ view: typeof view; message: string } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const theme = current.appearance.theme;
  const styleDraft = isFigureDraft(work);
  const paint = current.appearance.figureStyle ? "custom" : theme;
  const name = `chart-${current.spec.kind}-${paint}${styleDraft ? "-pending" : ""}.png`;
  const background = chartBackground(current.appearance);

  useLayoutEffect(() => () => {
    active.current = null;
    window.clearTimeout(timer.current);
  }, [view]);

  function allowExportActivation(event: React.MouseEvent<HTMLButtonElement>) {
    const repeated = isRepeatedExportActivation(lastActivation.current, event.currentTarget, event.detail);
    lastActivation.current = event.currentTarget;
    return !repeated;
  }

  async function run(action: "download" | "copy" | (() => void), fromCard = false) {
    if (active.current || !card.current) return;
    // Check the individual attempt at delivery, not just the selected ID:
    // an old export must also be rejected after A → B → A or an unmount.
    const element = card.current;
    const attempt = Symbol();
    active.current = attempt;
    function checkView() {
      // The joined store may start switching before React paints the next card.
      if (active.current !== attempt || card.current !== element || !element.isConnected ||
          read?.() !== work || (work && joinedHeaders()["X-WildBench-Library"] !== library)) {
        throw new Error("图表或工作库已切换，已取消导出。");
      }
      if (work?.status === "loading" || work?.status === "saving") {
        throw new Error("请等待读取或保存完成后再导出。");
      }
    }
    async function verify() {
      checkView();
      const base = work?.base;
      if (!base?.version || work?.dirty) return;
      if (!library || base.id !== current.id || base.body.kind !== "chart" || base.body.id !== base.id) {
        throw new Error("工作库或图表不一致，请刷新后核对。");
      }
      await verifyExportHead({ library, kind: "chart", id: base.id, version: base.version });
      checkView();
    }
    setPending({ view, action: typeof action === "function" ? "document" : action });
    setCopied(null);
    setCardError(null);
    window.clearTimeout(timer.current);
    onError("");
    try {
      checkView();
      if (typeof action === "function") {
        await verify();
        checkView();
        action();
      } else if (action === "download") {
        await exportChartPng(element, name, background, verify);
      } else {
        await copyChartPng(element, background, verify);
        if (active.current !== attempt || read?.() !== work) return;
        setCopied(view);
        timer.current = window.setTimeout(() => setCopied(null), 2200);
      }
    } catch (error) {
      if (active.current === attempt && read?.() === work) {
        const message = error instanceof Error ? error.message : String(error);
        if (fromCard) setCardError({ view, message });
        else onError(message);
      }
    } finally {
      if (active.current === attempt) {
        active.current = null;
        setPending(null);
      }
    }
  }

  function savePng(event: React.MouseEvent<HTMLButtonElement>) {
    if (allowExportActivation(event)) void run("download");
  }

  function saveCardPng(event: React.MouseEvent<HTMLButtonElement>) {
    if (allowExportActivation(event)) void run("download", true);
  }

  function handleCopyPng(event: React.MouseEvent<HTMLButtonElement>) {
    if (allowExportActivation(event)) void run("copy", true);
  }

  function exportSavedJson(download: () => void) {
    void run(download);
  }

  const pendingAction = pending && pending.view === view ? pending.action : null;
  return { card, styleDraft, allowExportActivation, exportSavedJson, exporting: pendingAction !== null, pendingAction,
    cardImageError: cardError?.view === view ? cardError.message : "", copiedPng: copied === view,
    savePng, saveCardPng, handleCopyPng };
}
