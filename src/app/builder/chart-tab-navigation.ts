import type { KeyboardEvent } from "react";

/** Move focus and activate a chart tab using the same handler as a pointer click. */
export function navigateChartTabs(event: KeyboardEvent<HTMLDivElement>) {
  const target = event.target;
  if (!(target instanceof HTMLButtonElement) || target.getAttribute("role") !== "tab" ||
    event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="tab"]:enabled'));
  const index = tabs.indexOf(target);
  if (index < 0) return;
  const positions: Partial<Record<string, number>> = {
    ArrowLeft: (index + tabs.length - 1) % tabs.length,
    ArrowRight: (index + 1) % tabs.length,
    Home: 0,
    End: tabs.length - 1,
  };
  const next = positions[event.key];
  if (next === undefined) return;
  event.preventDefault();
  if (next === index) return;
  tabs[next].focus();
  tabs[next].click();
}
