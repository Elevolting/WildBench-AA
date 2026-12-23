/** Screen-only preferences for a confirmed, joined work. Never called by an artwork codec. */
export type ViewEditor = "matrix" | "work-chart" | "gallery-chart" | "studio-ranking";
export type ViewPanel = "closed" | "visual" | "json";
export type SavedCanvas = { mode: "actual" | "width" | "window" | number; left: number; top: number };
export type SavedView = { panel?: ViewPanel; canvas?: SavedCanvas; panelScrollTop?: number };
export type ViewOwner = {
  editor: ViewEditor; joinedLibrary: string; displayWork: string;
  source: "saved" | "template" | "blank" | "preview";
  confirmed?: { library: string; id: string; version: number };
  /** Optional live UI authority; never part of the stored key or preference data. */
  stillCurrent?:()=>boolean;
};
type Store = Pick<Storage, "getItem" | "setItem">;
const slot = "wildbench.saved-work-view.v1";
const editors: readonly ViewEditor[] = ["matrix", "work-chart", "gallery-chart", "studio-ranking"];
const id = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const within = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const allowed = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every(k => keys.includes(k));
export function savedViewOwnerKey(o: ViewOwner | undefined) {
  const base = o?.confirmed;
  return o && o.source === "saved" && editors.includes(o.editor) && id(o.joinedLibrary) && id(o.displayWork) &&
    base && base.library === o.joinedLibrary && base.id === o.displayWork && Number.isSafeInteger(base.version) &&
    base.version > 0 && (!o.stillCurrent || o.stillCurrent()) ? JSON.stringify([o.editor, o.joinedLibrary, o.displayWork]) : undefined;
}
function validKey(k: unknown): k is string {
  if (typeof k !== "string" || k.length > 300) return false;
  try {
    const a: unknown = JSON.parse(k);
    return Array.isArray(a) && a.length === 3 && editors.includes(a[0]) && id(a[1]) && id(a[2]) &&
      k === JSON.stringify(a);
  } catch { return false; }
}
function parse(v: unknown): SavedView | undefined {
  if (!obj(v) || !Object.keys(v).length || !allowed(v, ["canvas", "panel", "panelScrollTop"])) return;
  const out: SavedView = {};
  if ("panel" in v) {
    if (v.panel !== "closed" && v.panel !== "visual" && v.panel !== "json") return;
    out.panel = v.panel;
  }
  if ("panelScrollTop" in v) {
    if (!within(v.panelScrollTop, 0, 100000)) return;
    out.panelScrollTop = v.panelScrollTop;
  }
  if ("canvas" in v) {
    const c = v.canvas;
    if (!obj(c) || !allowed(c, ["mode", "left", "top"]) || !within(c.left, 0, 100000) || !within(c.top, 0, 100000)) return;
    if (c.mode !== "actual" && c.mode !== "width" && c.mode !== "window" && !within(c.mode, Number.MIN_VALUE, 2.5)) return;
    out.canvas = { mode: c.mode, left: c.left, top: c.top };
  }
  return out;
}
type Entry = [string, SavedView];
function readEntries(s: Store): Entry[] {
  const raw = s.getItem(slot);
  if (!raw) return [];
  if (raw.length > 65536) return [];
  let rows: unknown;
  try { rows = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const good: Entry[] = [];
  for (const r of rows.slice(0, 32)) {
    if (!Array.isArray(r) || r.length !== 2 || !validKey(r[0]) || seen.has(r[0])) continue;
    const snapshot = parse(r[1]);
    if (snapshot) { seen.add(r[0]); good.push([r[0], snapshot]); }
  }
  return good;
}
export function createSavedWorkViews(storage: () => Store = () => window.localStorage) {
  return {
    read(o: ViewOwner | undefined): SavedView | undefined {
      const key = savedViewOwnerKey(o); if (!key) return;
      try { return readEntries(storage()).find(([k]) => k === key)?.[1]; } catch { return; }
    },
    // Partial changes merge the sibling fields. Call only after an actual user UI change.
    recordUserChange(o: ViewOwner | undefined, change: SavedView): boolean {
      const key = savedViewOwnerKey(o), safe = parse(change);
      if (!key || !safe) return false;
      try {
        const s = storage(), rows = readEntries(s);
        const old = rows.find(([k]) => k === key)?.[1];
        // Re-parse for deterministic key order and to reject an invalid union.
        const next = parse({ ...old, ...safe });
        if (!next) return false;
        if (old && JSON.stringify(old) === JSON.stringify(next)) return true;
        s.setItem(slot, JSON.stringify([[key, next], ...rows.filter(([k]) => k !== key)].slice(0, 32)));
        return true;
      } catch { return false; } // Existing session cache and actual UI continue working.
    },
  };
}
