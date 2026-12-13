import { validId } from "../../../shared/work-library";
import type { ChartOperation } from "../joined-chart-theme";
import type { ChartAppearance, ChartDocument } from "./chart-document";

export type Theme = ChartAppearance["theme"];
type Source = { id: string; library: string; version: number; kind: string };
interface Entry {
  operation: ChartOperation;
  kind: string;
  original: Theme;
  target: Theme;
  attempted?: Theme;
}
export interface ThemeEdit { entry: Entry; raw?: string; issue?: string }

const offline = "浏览器无法保留本次图卡皮肤。请在关闭前先下载未保存稿。";
const invalid = "图卡皮肤暂存损坏或与原图不符，已保留，未自动应用。";
const prefix = (src: Pick<Source, "library" | "id">) => "wildbench.chart-theme.v1." + src.library + "." + src.id + ".";
const key = (op: ChartOperation) => prefix(op) + op.operationId;
const theme = (v: unknown): v is Theme => v === "aa" || v === "dark" || v === "warm" || v === "academic";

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

export function verifyTheme(edit: ThemeEdit) {
  if (edit.raw && localStorage.getItem(key(edit.entry.operation)) !== edit.raw) {
    throw new Error("暂存已在其他页面变更，请重新读取原图。");
  }
}

export function forgetTheme(edit: ThemeEdit) {
  if (!edit.raw) return;
  verifyTheme(edit);
  localStorage.removeItem(key(edit.entry.operation));
}

function validate(src: Source, entry: Entry) {
  const op = entry.operation;
  const valid = (ref: { operationId: string; baseVersion: number }) =>
    validId(ref.operationId) && Number.isSafeInteger(ref.baseVersion) &&
    ref.baseVersion > 0 && ref.baseVersion <= src.version;
  if (!validId(src.library) || !validId(src.id) || !valid(op) || op.id !== src.id || op.library !== src.library ||
      src.kind !== entry.kind || !theme(entry.original) || !theme(entry.target) ||
      (op.previous ? !valid(op.previous) || op.previous.baseVersion > op.baseVersion ||
        op.previous.operationId === op.operationId || !theme(entry.attempted) || entry.attempted === entry.original
        : entry.attempted !== undefined || entry.original === entry.target)) throw new Error(invalid);
}

export function stageTheme(src: Source, original: Theme, target: Theme, prior?: ThemeEdit): ThemeEdit {
  const { id, library, kind, version } = src;
  const operation: ChartOperation = { id, library, baseVersion: version, operationId: crypto.randomUUID() };
  const entry: Entry = { operation, kind, original, target };
  if (prior) {
    verifyTheme(prior);
    validate(src, prior.entry);
    const first = prior.entry.operation.previous ?? prior.entry.operation;
    operation.previous = { operationId: first.operationId, baseVersion: first.baseVersion };
    entry.attempted = prior.entry.attempted ?? prior.entry.target;
    entry.original = prior.entry.original;
  }
  validate(src, entry);
  const raw = encode(entry);
  try {
    if (raw.length > 2048 || localStorage.getItem(key(operation)) !== null) throw new Error(offline);
    localStorage.setItem(key(operation), raw);
    if (localStorage.getItem(key(operation)) !== raw) throw new Error(offline);
  } catch { return { entry, issue: offline }; }
  if (prior) try { forgetTheme(prior); } catch { /* Leave a changed record for review. */ }
  return { entry, raw };
}

export function readThemes(src: Source) {
  const files: ThemeEdit[] = [];
  let issue = "";
  if (src.version > 0) try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(prefix(src))) continue;
      try {
        const raw = localStorage.getItem(k);
        if (!raw || raw.length > 2048) throw new Error(invalid);
        const entry = JSON.parse(JSON.parse(raw)[1]) as Entry;
        validate(src, entry);
        if (key(entry.operation) !== k || encode(entry) !== raw) throw new Error(invalid);
        files.push({ entry, raw });
      } catch { issue = invalid; }
    }
  } catch { issue = offline; }
  return { files, issue };
}
