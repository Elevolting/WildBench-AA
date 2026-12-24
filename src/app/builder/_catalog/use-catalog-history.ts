import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { CatalogFilters } from "../../../shared/catalog/model-library-filter";
import { dateLabels } from "../../../shared/catalog/catalog-browse-groups";
import { universityFilter } from "../../../shared/catalog/university-entries";
import type { CardPosition } from "./use-model-library-position";
import { hasUnsavedChanges } from "../use-unsaved-warning";

export interface CatalogSearch extends CatalogFilters {
  query: string;
}

export const initialCatalogSearch: CatalogSearch = {
  query: "", category: "all", membership: "all", view: "objects", modelScope: "vendors",
  browseMode: "category", publisher: "", dateKind: "all", sourceScope: "all",
};

type CatalogEntry =
  | { page: "list"; search: CatalogSearch; position: CardPosition | null }
  | { page: "detail"; search: CatalogSearch; position: CardPosition; section: string; variant: string };

function isSearch(value: unknown): value is CatalogSearch {
  if (!value || typeof value !== "object") return false;
  return "query" in value && typeof value.query === "string" &&
    "category" in value && typeof value.category === "string" &&
    "publisher" in value && typeof value.publisher === "string" &&
    "membership" in value && typeof value.membership === "string" && universityFilter(value.membership) === value.membership &&
    "view" in value && (value.view === "objects" || value.view === "evaluations" || value.view === "providers") &&
    "modelScope" in value && (value.modelScope === "all" || value.modelScope === "vendors" || value.modelScope === "posttrained") &&
    "browseMode" in value && (value.browseMode === "category" || value.browseMode === "date" || value.browseMode === "publisher") &&
    "dateKind" in value && typeof value.dateKind === "string" && (value.dateKind === "all" || Object.hasOwn(dateLabels, value.dateKind)) &&
    "sourceScope" in value && typeof value.sourceScope === "string" &&
    ["all", "first-party", "measured", "openrouter", "historical", "omnidoc"].includes(value.sourceScope);
}

function isPosition(slot: unknown): slot is CardPosition {
  return slot !== null && typeof slot === "object" && "trigger" in slot && typeof slot.trigger === "string" &&
    "modelId" in slot && typeof slot.modelId === "string" &&
    "offset" in slot && typeof slot.offset === "number" && Number.isFinite(slot.offset);
}

function isEntry(value: unknown): value is CatalogEntry {
  if (!value || typeof value !== "object" || !("page" in value) || !("position" in value) ||
      !("search" in value) || !isSearch(value.search)) return false;
  if (value.page === "list") return value.position === null || isPosition(value.position);
  return value.page === "detail" && isPosition(value.position) && "section" in value &&
    typeof value.section === "string" && "variant" in value && typeof value.variant === "string";
}

function currentEntry(): CatalogEntry | null {
  const entry: unknown = window.history.state?.wildbenchCatalog;
  return isEntry(entry) ? entry : null;
}

// One list/detail pair, regardless of the number of keystrokes or effort changes.
export function useCatalogHistory(
  enabled: boolean, busy: () => boolean, restore: (entry: CatalogEntry) => void,
) {
  // This is per mounted catalog visit, not a card ID or a field in persisted browser history.
  // A rendered action keeps its visit; all departures invalidate it synchronously, before React paints.
  const [visit,setVisit]=useState(0);
  const owner=useRef({visit:0});
  function advanceVisit(){setVisit(++owner.current.visit);}
  const afterBack = useRef<(() => void) | null>(null);
  const reversing = useRef(false);
  const restoreInitial = useEffectEvent(() => {
    const entry = currentEntry();
    if (entry) { advanceVisit(); restore(entry); }
  });

  const traverse = useEffectEvent(() => {
    advanceVisit();
    const entry = currentEntry();
    if (!entry) return;
    if (reversing.current) {
      reversing.current = false;
      return;
    }
    const close = afterBack.current;
    if (close) {
      afterBack.current = null;
      restore(entry);
      close();
      return;
    }
    // popstate has already moved the cursor. Keep the live form when a traversal is declined.
    if (busy() || (hasUnsavedChanges() && !window.confirm("模型卡还有未保存的修改。确定放弃修改并离开吗？"))) {
      reversing.current = true;
      window.history.go(entry.page === "list" ? 1 : -1);
      return;
    }
    restore(entry);
  });

  useLayoutEffect(() => {
    if (!enabled) return;
    const session=owner.current;
    restoreInitial();
    window.addEventListener("popstate", traverse);
    return () => { session.visit++; window.removeEventListener("popstate", traverse); };
  }, [enabled]);

  function rememberList(search: CatalogSearch, position: CardPosition | null) {
    if (!enabled) return;
    const list: CatalogEntry = { page: "list", position, search };
    window.history.replaceState({ wildbenchCatalog: list }, "");
  }

  function open(search: CatalogSearch, section: string, position: CardPosition, variant = "") {
    if (!enabled) return;
    advanceVisit();
    rememberList(search, position);
    const detail: CatalogEntry = { page: "detail", section, position, search, variant };
    window.history.pushState({ wildbenchCatalog: detail }, "");
  }

  // Stay within the existing list/detail pair. Back restores the ORIGINAL search/list position;
  // Forward or reload reopens the exact linked parent and variant, not a remembered family choice.
  function evidenceCurrent(from:{section:string;modelId:string;variant:string}){
    const current=enabled&&owner.current.visit===visit?currentEntry():null;
    return current?.page==="detail"&&current.section===from.section&&current.position.modelId===from.modelId&&current.variant===from.variant;
  }
  function followEvidence(from:{section:string;modelId:string;variant:string},search:CatalogSearch,section:string,position:CardPosition,variant:string){
    if(!evidenceCurrent(from))return false;
    advanceVisit();
    const next:CatalogEntry={page:"detail",search,section,position,variant};
    window.history.replaceState({...window.history.state,wildbenchCatalog:next},"");
    return true;
  }

  function choose(variant: string) {
    const entry = enabled ? currentEntry() : null;
    if (entry?.page === "detail") {
      if(entry.variant!==variant)advanceVisit();
      window.history.replaceState({ wildbenchCatalog: { ...entry, variant } }, "");
    }
  }

  function returnToList(close: () => void) {
    if (afterBack.current || reversing.current) return;
    if (!enabled || currentEntry()?.page !== "detail") {
      close();
      return;
    }
    // Remount the list only after the browser has traversed to its history entry.
    advanceVisit();
    afterBack.current = close;
    window.history.back();
  }

  return { open, choose, followEvidence, evidenceCurrent, returnToList, rememberList };
}
