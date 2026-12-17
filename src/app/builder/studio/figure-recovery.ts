import { framePresets } from "../../../shared/figure-frame";
import { sameDocumentValue } from "../../../shared/document-json";
import { figurePresets, paints, readFigureStyle, type FigureChannel, type FigureStyle } from "../../../shared/figure-style";
import { channelNames } from "../figure-presets";
import { validId } from "../../../shared/work-library";

export interface FigureScope {
  library: string; kind: "ranking" | "matrix"; id: string; version: number;
}
interface Intent extends FigureScope {
  operationId: string;
  updatedAt: string;
  before: FigureStyle | null;
  after: FigureStyle | null;
}
export interface FigureRecovery {
  intent: Intent;
  raw?: string;
}
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
const invalid = "无法核对本机待保存样式，已保留原记录。";
const superseded = "此条待保存样式已在其他页面处理。请检查原作品。";
export const storageIssue = "浏览器未能暂存样式。保存失败时请先下载未保存稿，再关闭页面。";
export const draftPrefix = "wildbench.studio-figure.v1.";
const limit = 192 * 1024;
const prefix = ({ library, kind, id }: FigureScope) => draftPrefix + [library, kind, id, ""].join(".");
const key = (intent: Intent) => prefix(intent) + intent.operationId;

/** A corruption check, not authentication. No work body, artwork, title, or model catalog is stored. */
function protect(body: string) {
  let hash = 2166136261;
  for (let i = 0; i < body.length; ++i) hash = Math.imul(hash ^ body.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0") + ":" + body;
}

function readIntent(value: Intent): Intent {
  const { library, id, kind, version, operationId, updatedAt, before, after } = value;
  if (!validId(id) || !validId(library) || (kind !== "ranking" && kind !== "matrix") ||
      !Number.isSafeInteger(version) || version < 1 || !validId(operationId) ||
      typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt)) ||
      sameDocumentValue(before, after)) throw new Error(invalid);
  return { library, id, kind, version, operationId, updatedAt,
    before: before === null ? null : readFigureStyle(before), after: after === null ? null : readFigureStyle(after) };
}

/** Separate immutable slots: tab B cannot replace tab A's operation, even for one work. */
export function stageFigure(scope: FigureScope, before: FigureStyle | undefined, after: FigureStyle | undefined,
    store?: Store): FigureRecovery {
  const intent = readIntent({ ...scope, before: before ?? null, after: after ?? null,
    operationId: crypto.randomUUID(), updatedAt: new Date().toISOString() });
  const raw = protect(JSON.stringify(intent));
  const name = key(intent);
  try {
    store ??= localStorage;
    if (raw.length > limit || store.getItem(name) !== null) return { intent };
    store.setItem(name, raw);
    if (store.getItem(name) === raw) return { intent, raw };
  } catch { /* Same-page recovery still works and an explicit warning is shown. */ }
  return { intent };
}

export function pendingFigures(scope?: FigureScope, store?: Store) {
  const items: FigureRecovery[] = [];
  let issue = "";
  if (!scope || scope.version < 1) return { items, issue };
  try {
    store ??= localStorage;
    const start = prefix(scope);
    for (let i = 0; i < store.length; i++) {
      const name = store.key(i);
      if (!name?.startsWith(start)) continue;
      try {
        const raw = store.getItem(name);
        if (!raw || raw.length > limit || protect(raw.slice(9)) !== raw) throw new Error(invalid);
        const intent = readIntent(JSON.parse(raw.slice(9)));
        if (key(intent) !== name || protect(JSON.stringify(intent)) !== raw) throw new Error(invalid);
        items.push({ intent, raw });
      } catch { issue = invalid; }
    }
  } catch { issue = storageIssue; }
  items.sort((a, b) => a.intent.updatedAt.localeCompare(b.intent.updatedAt));
  return { items, issue };
}

export function verifyFigure(edit: FigureRecovery, store?: Store) {
  const { intent, raw } = edit;
  if (raw && ((store ?? localStorage).getItem(key(intent)) !== raw || protect(JSON.stringify(intent)) !== raw)) {
    throw new Error(superseded);
  }
}

/** Do not remove a newer slot or turn a verified database save into a failed save if storage is unavailable. */
export function forgetFigure(edit: FigureRecovery, store?: Store) {
  try {
    if (edit.raw) {
      verifyFigure(edit, store);
      (store ?? localStorage).removeItem(key(edit.intent));
    }
    return true;
  } catch { return false; }
}

export function figureStatus({ intent }: FigureRecovery, scope: FigureScope, saved?: FigureStyle) {
  if (intent.library !== scope.library || intent.kind !== scope.kind || intent.id !== scope.id || scope.version < intent.version) {
    return "stale";
  }
  if (sameDocumentValue(intent.after, saved ?? null)) return "same";
  return scope.version === intent.version && sameDocumentValue(intent.before, saved ?? null) ? "retry" : "stale";
}


// Only describe checked local entries. Never put the work name, row IDs or
// operation token into labels or download names. These hints confer no authority.
function paletteHint(previous: FigureStyle | null, colors: readonly string[]) {
  const hadPalette = previous && paints(previous, "palette");
  // When activating a palette, AA is the editor's swatch reference, not the
  // previous paint of any model. Describe destination colors, never guess a row.
  const reference = hadPalette ? previous.palette : figurePresets[0].style.palette;
  const edits = colors.map((color, i) => color !== reference[i] ? i : -1).filter(i => i !== -1);
  if (!edits.length) return "色板 " + colors.length + " 色";
  const i = edits[0];
  const more = edits.length > 1 || colors.length < reference.length;
  return "色板第 " + (i + 1) + " 色 " + colors[i] + (more ? " 等" : "");
}

function describe({ before, after }: Intent) {
  if (!after) return before?.frame && before.applied?.length === 0 ? "恢复原外框" : "恢复默认样式";
  const parts: string[] = [];
  if (!sameDocumentValue(before?.frame ?? null, after.frame ?? null)) {
    const frame = after.frame;
    if (frame) {
      const name = framePresets.find(item => item.id === frame.layout)?.name ?? "外框";
      const paper = frame.background === "auto" ? "沿用底色" : frame.background;
      parts.push(`${name} ${frame.ratio === "auto" ? "原比例" : frame.ratio} · ${paper} · 圆角 ${frame.radius}`);
    } else parts.push("恢复原外框");
  }
  const old = new Map(before?.rowColors?.map(row => [row.id, row.color]));
  const changed = after.rowColors?.filter(row => {
    const color = old.get(row.id);
    old.delete(row.id);
    return color !== row.color;
  });
  if (changed?.length) parts.push("行色 " + changed[0].color + (changed.length > 1 ? " 等" : ""));
  if (old.size) parts.push("复位行色" + (old.size > 1 ? " " + old.size + " 行" : ""));
  for (const key of Object.keys(channelNames) as FigureChannel[]) {
    const wasActive = paints(before ?? undefined, key);
    if (!paints(after, key)) {
      if (wasActive) parts.push("复位" + channelNames[key]);
      continue;
    }
    if (wasActive && sameDocumentValue(after[key], before?.[key])) continue;
    if (key === "palette") {
      parts.push(paletteHint(before, after.palette));
      continue;
    }
    const value = after[key];
    const example = typeof value === "number" || (typeof value === "string" && value.startsWith("#")) ? " " + value : "";
    parts.push(channelNames[key] + example);
  }
  const whole = !after.localOnly && !after.applied && (!before || before.localOnly || before.applied);
  const detail = parts.slice(0, 3).join(" · ") + (parts.length > 3 ? " 等" : "");
  return (whole ? "整套样式 · " : "") + (detail || "调整图表样式");
}

export function figureHints(items: readonly FigureRecovery[]) {
  const hints = new Map<FigureRecovery, { code: string; label: string }>();
  if (items.length < 2) return hints;
  // The checksum already covers this attempt. On a collision disambiguate by
  // stable operation order, not list position or locale-dependent timestamps.
  const groups = new Map<string, FigureRecovery[]>();
  for (const item of items) {
    const prefix = (item.raw ?? protect(item.intent.operationId)).slice(0, 8);
    const group = groups.get(prefix) ?? [];
    group.push(item);
    groups.set(prefix, group);
  }
  for (const [prefix, group] of groups) {
    if (group.length > 1) group.sort((a, b) => a.intent.operationId.localeCompare(b.intent.operationId));
    group.forEach((item, i) => {
      const code = group.length > 1 ? prefix + "-" + (i + 1) : prefix;
      hints.set(item, { code, label: `#${code} · ${describe(item.intent)}` });
    });
  }
  return hints;
}
