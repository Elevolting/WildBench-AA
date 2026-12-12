import { useCallback, useLayoutEffect, useRef, type ReactNode } from "react";
import { navigateChartTabs } from "./chart-tab-navigation";
import styles from "./builder.module.css";
import motion from "./motion.module.css";
import toolbar from "./studio-toolbar.module.css";

export type StudioMode = "ranking" | "matrix";
const modes = [["ranking", "单榜排榜"], ["matrix", "多基准对比表"]] as const;

export function useStudioModeSwitch(mode: StudioMode, select: (mode: StudioMode) => void) {
  const focusAfterSwitch = useRef<StudioMode | null>(null);
  const focusActiveTab = useCallback((button: HTMLButtonElement | null) => {
    if (button && focusAfterSwitch.current === mode) {
      focusAfterSwitch.current = null;
      button.focus({ preventScroll: true });
    }
  }, [mode]);

  return <div className={styles.studioModeSwitch} role="tablist" aria-label="自定义工作台模式"
    onKeyDown={navigateChartTabs}>
    {modes.map(([id, label]) => <button key={id} type="button" role="tab" id={`studio-mode-${id}`}
      className={`${styles.tabBtn} ${motion.interactivePill}`}
      ref={mode === id ? focusActiveTab : undefined} tabIndex={mode === id ? 0 : -1} aria-selected={mode === id}
      onClick={() => {
        if (mode === id) return;
        focusAfterSwitch.current = id;
        select(id);
      }}>{label}</button>)}
  </div>;
}

export function StudioChartTabs({ label, view, children }: { label: string; view: string; children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const container = strip.current;
    const tab = container?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    if (!container || !tab) return;
    function reveal() {
      if (!container || !tab || container.scrollWidth <= container.clientWidth) return;
      const item = tab.getBoundingClientRect();
      const bounds = container.getBoundingClientRect();
      if (item.left >= bounds.left && item.right <= bounds.right) return;
      container.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2;
    }
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(container);
    return () => observer.disconnect();
  }, [view]);

  return <div ref={strip} className={`${styles.aaCardTabs} ${styles.studioPreviewTabs} ${toolbar.charts}`}
    role="tablist" aria-label={label} onKeyDown={navigateChartTabs} data-export-exclude="true">
    {children}
  </div>;
}
