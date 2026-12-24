import type { MetricChartSpec, MetricRow } from "./chart-spec";

export type GalleryColumnMark = { id: string; label?: string; color?: string };
export const galleryColumnIdPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const colorPattern = /^#[0-9a-f]{6}$/i;

export function readGalleryColumnMarks(raw: unknown, rows: readonly MetricRow[]): GalleryColumnMark[] {
  const allowed = new Set(rows.flatMap(row => row.galleryRowId ? [row.galleryRowId] : []));
  if (!Array.isArray(raw) || raw.length > allowed.size) throw new TypeError("柱子样式数量或格式无效。");
  const used = new Set<string>();
  return raw.map(item => {
    if (!item || typeof item !== "object") throw new TypeError("柱子样式无效。");
    const { id, label, color } = item as Partial<GalleryColumnMark>;
    if (typeof id !== "string" || !allowed.has(id) || used.has(id) || (label === undefined && color === undefined) ||
        (label !== undefined && (typeof label !== "string" || !label.trim() || label.length > 80 || /[\u0000-\u001f\u007f]/.test(label))) ||
        (color !== undefined && (typeof color !== "string" || !colorPattern.test(color)))) {
      throw new TypeError("柱子样式或绑定对象无效。");
    }
    used.add(id);
    return { id, ...(label === undefined ? {} : { label }), ...(color === undefined ? {} : { color: color.toLowerCase() }) };
  });
}

/** Temporary ordinals are valid only within the open, explicitly checked revision. */
export function galleryColumnEditorKey(row: MetricRow, position: number): string {
  return row.galleryRowId ?? "current-row:" + (position + 1);
}

export function applyGalleryColumnMark(spec: MetricChartSpec, marks: readonly GalleryColumnMark[], target: string,
    next: { label?: string; color?: string }, newId: () => string) {
  if (spec.kind !== "column") throw new TypeError("此图不支持单柱样式。");
  const position = spec.rows.findIndex((row, i) => galleryColumnEditorKey(row, i) === target);
  if (position < 0) throw new TypeError("柱子不在当前作品版本。");
  const row = spec.rows[position];
  const existing = row.galleryRowId && marks.find(item => item.id === row.galleryRowId);
  if ((next.color || undefined) === (existing ? existing.color : undefined) &&
      (next.label || undefined) === (existing ? existing.label : undefined)) return null;
  const id = row.galleryRowId ?? newId();
  if (!galleryColumnIdPattern.test(id) || (!row.galleryRowId && spec.rows.some(item => item.galleryRowId === id))) {
    throw new TypeError("未能分配唯一柱子标识。");
  }
  const rows = row.galleryRowId ? spec.rows : spec.rows.map((item, i) => i === position ? { ...item, galleryRowId: id } : item);
  const remaining = marks.filter(item => item.id !== id);
  const updated = next.label || next.color ? [...remaining, { id, ...next }] : remaining;
  return { spec: { ...spec, rows }, marks: readGalleryColumnMarks(updated, rows) };
}
