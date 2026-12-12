import { useMemo, useSyncExternalStore } from "react";

import type { PublishedView as BrowserTab } from "../../shared/ranking";

export type { BrowserTab };

const routeEvent = "wildbench-ranking-view";
function subscribe(notify: () => void) {
  window.addEventListener("popstate", notify);
  window.addEventListener(routeEvent, notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener(routeEvent, notify);
  };
}

export function useRankingQuery(): URLSearchParams {
  const query = useSyncExternalStore(subscribe, () => window.location.search, () => "");
  return useMemo(() => new URLSearchParams(query), [query]);
}

export function changeRankingQuery(changes: Record<string, string>): void {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(null, "", url);
  window.dispatchEvent(new Event(routeEvent));
}

export function currentTab(query: URLSearchParams): BrowserTab {
  const tab = query.get("tab");
  return tab === "cost" || tab === "compare" || tab === "table" ? tab : "index";
}
