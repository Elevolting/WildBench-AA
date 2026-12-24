import { galleryOpenIntent, setGalleryIntervalLink } from "./chart-open-link";
import { joinedCharts } from "./joined-charts";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { readDocumentJson } from "../../../shared/document-json";
import { defaultChartAppearance, readChartDocument, serializeChartDocument, type ChartDocument } from "../../../shared/charts/chart-document";
import type { ChartExample } from "../../../shared/catalog/charts/chart-examples";
import type { ProtectedBoxDocument } from "../../../shared/charts/protected-box-document";
import type { ProtectedIntervalDocument } from "../../../shared/charts/protected-interval-document";

const prefix = "wildbench.chart-library.v1:";
const activeKey = "wildbench.chart-library.active.v1";

export interface LibraryCard extends ChartDocument {
  id: string;
  source: string | null;
  needsDownload: boolean;
  protectedBox?: ProtectedBoxDocument;
  protectedInterval?: ProtectedIntervalDocument;
}

interface LibrarySnapshot {
  current: LibraryCard;
  cards: ReadonlyMap<string, LibraryCard>;
  issues: ReadonlyMap<string, string>;
  unsaved: ReadonlySet<string>;
  damaged: ReadonlySet<string>;
}

function readCard(id: string, text: string): LibraryCard {
  const value = readDocumentJson(text);
  if (!value || typeof value !== "object" || !("source" in value) ||
      (value.source !== null && typeof value.source !== "string") ||
      !("document" in value) || typeof value.document !== "string" ||
      !("needsDownload" in value) || typeof value.needsDownload !== "boolean" ||
      id.startsWith("custom-") !== (value.source !== null)) {
    throw new TypeError("图表会话记录缺少来源、图表数据或下载状态。");
  }
  return { id, source: value.source, needsDownload: value.needsDownload, ...readChartDocument(value.document) };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function restore(initial: LibrarySnapshot): LibrarySnapshot {
  const cards = new Map(initial.cards);
  const issues = new Map<string, string>();
  let active: string | null = null;
  try {
    const storage = window.sessionStorage;
    active = storage.getItem(activeKey);
    for (let n = 0; n < storage.length; n++) {
      const key = storage.key(n);
      if (!key?.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      if (!cards.has(id) && !id.startsWith("custom-")) continue;
      const raw = storage.getItem(key);
      if (raw === null) continue;
      try {
        const item = readCard(id, raw);
        cards.set(id, item);
      } catch (error) {
        issues.set(id, `无法读取本标签页的图表，原记录已保留。${message(error)}`);
      }
    }
  } catch (error) {
    issues.set(activeKey, `无法读取标签页存储。${message(error)}`);
  }
  return { ...initial, current: cards.get(active ?? "") ?? initial.current, cards, issues, damaged: new Set(issues.keys()) };
}

function warnBeforeClose(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

// Stay active across client-side navigation: closing this tab discards its session storage.
function protectUndownloaded(cards: ReadonlyMap<string, LibraryCard>) {
  if ([...cards.values()].some(card => card.needsDownload)) window.addEventListener("beforeunload", warnBeforeClose);
  else window.removeEventListener("beforeunload", warnBeforeClose);
}

function libraryStore(examples: readonly ChartExample[], joined = false) {
  const cards = new Map<string, LibraryCard>();
  for (const { id, spec } of examples) {
    cards.set(id, { id, spec, appearance: defaultChartAppearance, source: null, needsDownload: false });
  }
  const first = cards.get(examples[0].id);
  if (!first) throw new Error("图表库缺少初始图表。");
  const initial: LibrarySnapshot = { current: first, cards, issues: new Map(), unsaved: new Set(), damaged: new Set() };
  const listeners = new Set<() => void>();
  let snapshot: LibrarySnapshot | null = null;
  function read() {
    snapshot ??= joined ? initial : restore(initial);
    return snapshot;
  }

  function emit() {
    for (const listener of listeners) listener();
  }
  const shared = joined ? joinedCharts(current => {
    snapshot = { ...read(), current };
    emit();
  }, () => {
    snapshot = { ...read() };
    emit();
  }) : undefined;

  function activate(card: LibraryCard, issues: Map<string, string>, unsaved: ReadonlySet<string>) {
    try {
      window.sessionStorage.setItem(activeKey, card.id);
      issues.delete(activeKey);
    } catch (error) {
      issues.set(activeKey, `无法记住当前图表。${message(error)}`);
    }
    snapshot = { ...read(), current: card, cards: new Map(read().cards).set(card.id, card), issues, unsaved };
    for (const listener of listeners) listener();
  }

  function select(id: string) {
    const state = read();
    const card = state.cards.get(id);
    if (!card) throw new Error(`当前标签页找不到图表 ${id}。`);
    if (shared) {
      if (shared.blocked()) return;
      shared.reset();
      snapshot = { ...state, current: card };
      emit();
      return;
    }
    if (card !== state.current) activate(card, new Map(state.issues), state.unsaved);
  }

  function save(card: LibraryCard) {
    if (shared) return shared.save(card);
    if (card.protectedBox || card.protectedInterval) throw new Error("受保护图表只在明确加入的工作库内编辑，不能转存标签页。");
    const state = read();
    const issues = new Map(state.issues);
    const unsaved = new Set(state.unsaved);
    try {
      if (state.damaged.has(card.id)) throw new Error("旧记录损坏，请下载当前图表后另行导入。");
      const record = { source: card.source, needsDownload: card.needsDownload, document: serializeChartDocument(card) };
      window.sessionStorage.setItem(prefix + card.id, JSON.stringify(record));
      issues.delete(card.id);
      unsaved.delete(card.id);
    } catch (error) {
      issues.set(card.id, `「${card.spec.title}」未写入标签页，请先下载 JSON。${message(error)}`);
      unsaved.add(card.id);
    }
    activate(card, issues, unsaved);
  }

  return {
    read, select, save, shared,
    server: () => initial,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export function useChartLibrarySession(examples: readonly ChartExample[], joined = false) {
  const [store] = useState(() => libraryStore(examples, joined));
  const state = useSyncExternalStore(store.subscribe, store.read, store.server);
  useEffect(() => {
    // A desktop copy link identifies a document, not a library or consent.
    // Keep the link inert until the user explicitly joins this tab.
    if (!store.shared) return;
    const url = new URL(window.location.href);
    const intent = galleryOpenIntent(url);
    if (intent?.protectedInterval) {
      store.shared.refresh(intent.id, {});
      return;
    }
    if (url.searchParams.has("protected")) setGalleryIntervalLink();
    else if (url.searchParams.has("open")) {
      url.searchParams.delete("open");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    store.shared.refresh(intent?.id);
  }, [store]);
  useLayoutEffect(() => {
    if (!store.shared) protectUndownloaded(state.cards);
  }, [state.cards, store]);
  return { ...state, shared: store.shared, select: store.select, save: store.save };
}
