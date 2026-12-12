import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LibraryCard } from "./chart-library-session";
import { copyChartPng, exportChartPng } from "./export-chart-png";

export function useChartImage(current: LibraryCard, onError: (message: string) => void) {
  const card = useRef<HTMLElement>(null);
  const view = useMemo(() => ({ current }), [current]);
  const active = useRef<typeof view | null>(null);
  const [pending, setPending] = useState<typeof view | null>(null);
  const [copied, setCopied] = useState<typeof view | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const theme = current.appearance.theme;
  const background = theme === "dark" ? "#0f172a" : theme === "warm" ? "#faf7f2" : "#ffffff";

  useLayoutEffect(() => () => {
    active.current = null;
    window.clearTimeout(timer.current);
  }, [view]);

  async function run(detail: number, action: (element: HTMLElement) => Promise<void>) {
    if (active.current || detail > 1 || !card.current) return;
    active.current = view;
    setPending(view);
    setCopied(null);
    window.clearTimeout(timer.current);
    onError("");
    try {
      await action(card.current);
    } catch (error) {
      if (active.current === view) onError(error instanceof Error ? error.message : String(error));
    } finally {
      if (active.current === view) {
        active.current = null;
        setPending(null);
      }
    }
  }

  function savePng(event: React.MouseEvent<HTMLButtonElement>) {
    void run(event.detail, element => exportChartPng(element, `chart-${current.spec.kind}-${theme}.png`, background));
  }

  function handleCopyPng(event: React.MouseEvent<HTMLButtonElement>) {
    void run(event.detail, async element => {
      await copyChartPng(element, background);
      if (active.current !== view) return;
      setCopied(view);
      timer.current = window.setTimeout(() => setCopied(null), 2200);
    });
  }

  return { card, exporting: pending === view, copiedPng: copied === view, savePng, handleCopyPng };
}
