import { sameDocumentValue } from "../../../shared/document-json";
import { validId } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import type { ChartOperation } from "../joined-chart-theme";
import type { FigureStyle } from "../../../shared/figure-style";
import { styleKey, validStyleKey, withFigure } from "./figure-field";
import type { ChartAppearance, ChartDocument } from "./chart-document";

export type Theme = ChartAppearance["theme"];
type Source = { id: string; library: string; version: number; kind: string };
interface Entry {
  // The original theme v1 JSON has no field property. A title must be explicit.
  field?: "title" | "figure";
  operation: ChartOperation;
  kind: string;
  original: string;
  target: string;
  attempted?: string;
}
export interface ChartEdit { entry: Entry; raw?: string; issue?: string }

const offline = "浏览器无法保留本次暂存。请在关闭前先下载未保存稿。";
const invalid = "图表暂存损坏或与原图不符，已保留，未自动应用。";
const prefix = (src: Pick<Source, "library" | "id">, field?: Entry["field"]) =>
  "wildbench.chart-" + (field ?? "theme") + ".v1." + src.library + "." + src.id + ".";
const limit = (field: Entry["field"]) => field === "figure" ? 1024 * 1024 : field ? 4096 : 2048;
const key = (entry: Entry) => prefix(entry.operation, entry.field) + entry.operation.operationId;
const theme = (v: unknown): v is Theme => v === "aa" || v === "dark" || v === "warm" || v === "academic";

const title = (v: unknown): v is string => typeof v === "string" && !!v && v.length <= 100 && v.trim() === v;

// Check for accidental corruption, not authentication. Never persist a chart or its assets.
function encode(entry: Entry) {
  const body = JSON.stringify(entry);
  let hash = 2166136261;
  for (let i = 0; i < body.length; i++) hash = Math.imul(hash ^ body.charCodeAt(i), 16777619);
  return JSON.stringify([hash >>> 0, body]);
}

export function withTheme<T extends ChartDocument>(card: T, target: Theme): T {
  return { ...card, appearance: { ...card.appearance, theme: target } };
}

export function withTitle<T extends ChartDocument>(card: T, value: string): T {
  if (!title(value)) throw new Error(invalid);
  return { ...card, spec: { ...card.spec, title: value } };
}

export function sameExceptTitle(before: ChartDocument, after: ChartDocument) {
  return title(after.spec.title) && sameDocumentValue({ ...before.spec, title: after.spec.title }, after.spec) &&
    sameDocumentValue(before.appearance, after.appearance);
}

export function applyValue<T extends ChartDocument>(card: T, edit: ChartEdit, value: string): T {
  if (edit.entry.field === "title") return withTitle(card, value);
  if (edit.entry.field === "figure") return withFigure(card, value);
  if (!theme(value)) throw new Error(invalid);
  return withTheme(card, value);
}

export function verifyEdit(edit: ChartEdit) {
  if (edit.raw && localStorage.getItem(key(edit.entry)) !== edit.raw) {
    throw new Error("暂存已在其他页面变更，请重新读取原图。");
  }
}

export function forgetEdit(edit: ChartEdit) {
  if (!edit.raw) return;
  verifyEdit(edit);
  localStorage.removeItem(key(edit.entry));
}

// The row index is not an identity: removing one entry can move a different
// draft into the same screen position. Bind each issued object to its original
// bytes, without creating any extra persistent record.
const issued = new WeakMap<ChartEdit, { encoded: string; stored: boolean }>();
function issueEdit(entry: Entry, encoded: string, stored: boolean): ChartEdit {
  const file = stored ? { entry, raw: encoded } : { entry, issue: offline };
  issued.set(file, { encoded, stored });
  return file;
}

// The caller also checks that this exact object is still selected for the
// current chart and version. This path must not be used for acknowledged saves.
export function manualClear(file: ChartEdit) {
  const original = issued.get(file);
  const { entry } = file;
  const op = entry.operation;
  const changed = "待稿或工作库已变化，未清除。请重新读取原图核对。";
  const only = (record: object, allowed: string[]) => Object.keys(record).every(k => allowed.includes(k));
  if (!original || joinedHeaders()["X-WildBench-Library"] !== op.library || encode(entry) !== original.encoded ||
      !only(entry, ["field", "operation", "kind", "original", "target", "attempted"]) ||
      !only(op, ["id", "library", "operationId", "baseVersion", "previous", ...(entry.field === "figure" ? ["undoOf"] : [])]) ||
      (op.previous !== undefined && (!op.previous || !only(op.previous, ["operationId", "baseVersion"])))) {
    throw new Error(changed);
  }
  if (!original.stored) {
    // Staging failed. Even if a key of the same name now exists, this action
    // only releases the in-memory draft; never read or delete that key.
    if (file.raw !== undefined || file.issue !== offline) throw new Error(changed);
    issued.delete(file);
    return;
  }
  if (file.raw !== original.encoded || file.issue !== undefined) throw new Error(changed);
  const name = key(entry);
  // Web Storage has no cross-tab compare-and-remove. Our writer never updates
  // a key in place. Check immediately before removal and verify the result.
  try {
    const local = localStorage;
    if (local.getItem(name) !== original.encoded) throw new Error(changed);
    local.removeItem(name);
    if (local.getItem(name) !== null) throw new Error(changed);
  } catch {
    throw new Error("无法确认已清除此条暂存，请重新读取原图核对。");
  }
  issued.delete(file);
}

function validate(src: Source, entry: Entry) {
  if (entry.field !== undefined && entry.field !== "title" && entry.field !== "figure") throw new Error(invalid);
  const allowed = entry.field === "title" ? title : entry.field === "figure" ? validStyleKey : theme;
  const op = entry.operation;
  const valid = (ref: { operationId: string; baseVersion: number }) =>
    validId(ref.operationId) && Number.isSafeInteger(ref.baseVersion) &&
    ref.baseVersion > 0 && ref.baseVersion <= src.version;
  if (!validId(src.library) || !validId(src.id) || !valid(op) || op.id !== src.id || op.library !== src.library ||
      (op.undoOf !== undefined && (entry.field !== "figure" || !validId(op.undoOf) || op.undoOf === op.operationId || op.previous || op.baseVersion < 2)) ||
      src.kind !== entry.kind || !allowed(entry.original) || !allowed(entry.target) ||
      (op.previous ? !valid(op.previous) || op.previous.baseVersion > op.baseVersion ||
        op.previous.operationId === op.operationId || !allowed(entry.attempted) || entry.attempted === entry.original
        : entry.attempted !== undefined || entry.original === entry.target)) throw new Error(invalid);
}

export function stageTheme(src: Source, original: Theme, target: Theme, prior?: ChartEdit) {
  return stage(src, original, target, prior);
}

export function stageTitle(src: Source, original: string, target: string, prior?: ChartEdit) {
  return stage(src, original, target, prior, "title");
}

export function stageFigure(src: Source, original: FigureStyle | undefined, target: FigureStyle | undefined, undoOf?: string) {
  return stage(src, styleKey(original), styleKey(target), undefined, "figure", undoOf);
}

function stage(src: Source, original: string, target: string, prior?: ChartEdit, field?: Entry["field"], undoOf?: string): ChartEdit {
  const { id, library, kind, version } = src;
  const operation: ChartOperation = { id, library, baseVersion: version, operationId: crypto.randomUUID() };
  if (undoOf !== undefined) operation.undoOf = undoOf;
  const entry: Entry = { field, operation, kind, original, target };
  if (prior) {
    verifyEdit(prior);
    validate(src, prior.entry);
    if (prior.entry.field !== field) throw new Error(invalid);
    if (prior.entry.target === target) return prior;
    const first = prior.entry.operation.previous ?? prior.entry.operation;
    operation.previous = { operationId: first.operationId, baseVersion: first.baseVersion };
    entry.attempted = prior.entry.attempted ?? prior.entry.target;
    entry.original = prior.entry.original;
  }
  validate(src, entry);
  const raw = encode(entry);
  try {
    if (raw.length > limit(field) || localStorage.getItem(key(entry)) !== null) throw new Error(offline);
    localStorage.setItem(key(entry), raw);
    if (localStorage.getItem(key(entry)) !== raw) throw new Error(offline);
  } catch { return issueEdit(entry, raw, false); }
  if (prior) try { forgetEdit(prior); } catch { /* Leave a changed record for review. */ }
  return issueEdit(entry, raw, true);
}

export const readThemes = (src: Source) => read(src);
export const readTitles = (src: Source) => read(src, "title");

export function readEdits(src: Source) {
  const themes = readThemes(src);
  const titles = readTitles(src);
  const figures = read(src, "figure");
  return { files: [...themes.files, ...titles.files, ...figures.files], issue: themes.issue || titles.issue || figures.issue };
}

function read(src: Source, field?: Entry["field"]) {
  const files: ChartEdit[] = [];
  let issue = "";
  if (src.version > 0) try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(prefix(src, field))) continue;
      try {
        const raw = localStorage.getItem(k);
        if (!raw || raw.length > limit(field)) throw new Error(invalid);
        const entry = JSON.parse(JSON.parse(raw)[1]) as Entry;
        validate(src, entry);
        if (entry.field !== field || key(entry) !== k || encode(entry) !== raw) throw new Error(invalid);
        files.push(issueEdit(entry, raw, true));
      } catch { issue = invalid; }
    }
  } catch { issue = offline; }
  return { files, issue };
}

export { verifyEdit as verifyTheme, forgetEdit as forgetTheme };
