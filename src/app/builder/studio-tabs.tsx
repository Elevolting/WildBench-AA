import { useCallback, useLayoutEffect, useRef } from "react";
import { navigateChartTabs } from "./chart-tab-navigation";
import { ChoiceSelect } from "./choice-select";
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

type ChartTabs<View extends string> = {
  id: string;
  label: string;
  view: View;
  choices: readonly { id: string; value: View; label: string }[];
  select: (view: View) => void;
};

export function StudioChartTabs<View extends string>({ id, label, view, choices, select }: ChartTabs<View>) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const container = strip.current;
    const tab = container?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    if (!container || !tab) return;
    const edges = () => {
      container.toggleAttribute("data-more-before", container.scrollLeft > 1);
      container.toggleAttribute("data-more-after", container.scrollLeft + container.clientWidth < container.scrollWidth - 1);
    };
    const reveal = () => {
      const item = tab.getBoundingClientRect();
      const bounds = container.getBoundingClientRect();
      if (container.scrollWidth > container.clientWidth && (item.left < bounds.left + 14 || item.right > bounds.right - 14)) {
        container.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2;
      }
      edges();
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(container);
    observer.observe(tab);
    container.addEventListener("scroll", edges);
    return () => {
      observer.disconnect();
      container.removeEventListener("scroll", edges);
    };
  }, [view]);

  return <div className={styles.studioPreviewTabs} data-export-exclude="true">
    <div ref={strip} className={toolbar.charts} role="tablist" aria-label={label} onKeyDown={navigateChartTabs}>
      {choices.map(item => <button key={item.value} type="button" role="tab" id={item.id}
        className={`${styles.tabBtn} ${motion.interactivePill}`} tabIndex={view === item.value ? 0 : -1}
        aria-selected={view === item.value} onClick={() => select(item.value)}>{item.label}</button>)}
    </div>
    <ChoiceSelect id={id} aria-label={label} triggerLabel="更多视图" value={view} options={choices}
      onChange={value => {
        const item = choices.find(option => option.value === value);
        if (item) select(item.value);
      }} />
  </div>;
}
