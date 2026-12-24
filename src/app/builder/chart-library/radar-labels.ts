import type { ChartMeasure } from "../../../shared/charts/chart-spec";

const size = 11.5;
const lineHeight = 16;
const tickSize = 8; // Recharts outer tick line; keep this paired with PolarAngleAxis.
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter() : undefined;
const units = (s: string) => segmenter ? Array.from(segmenter.segment(s), entry => entry.segment) : Array.from(s);
const width = (s: string) => /^[\s.,ijlI1'|]$/.test(s) ? 5 : /^[a-z0-9]$/.test(s) && s !== "w" && s !== "m" ? 8 : size + .5;

function wrapped(text: string) {
  const lines = [""];
  let used = 0;
  for (const part of units(text)) {
    if (used + width(part) > 124) {
      lines.push("");
      used = 0;
    }
    lines[lines.length - 1] += part;
    used += width(part);
  }
  return lines;
}

const labelWidth = (text: string) => units(text).reduce((sum, ch) => sum + width(ch), 0);

function wrappedMeasure(label: string, unit?: string) {
  const lines = wrapped(label);
  if (!unit) return lines;
  const suffix = " · " + unit;
  const last = lines.length - 1;
  // A unit like USD/task is one token. Move it as a whole; a very long unit
  // is sent to the numbered key instead of shrinking or losing the suffix.
  if (labelWidth(lines[last]) + labelWidth(suffix) <= 124) lines[last] += suffix;
  else lines.push(suffix);
  return lines;
}

function labelBox(lines: string[], angle: number, radius: number, indexed: boolean, legacy: boolean) {
  const x = Math.sin(angle);
  const y = -Math.cos(angle);
  const anchor = indexed || Math.abs(x) < .001 ? "middle" : x < 0 ? "end" : "start";
  const dx = indexed ? 12 * x : anchor === "middle" || legacy ? 0 : Math.sign(x) * 6;
  const height = lines.length * lineHeight;
  const dy = y * (indexed ? 12 : height / 2);
  const w = Math.max(...lines.map(line => units(line).reduce((n, ch) => n + (legacy && /^[a-z]$/.test(ch) && ch !== "w" && ch !== "m" ? 6 : width(ch)), 0))) + 6;
  const left = (radius + tickSize) * x + dx - (anchor === "middle" ? w / 2 : anchor === "end" ? w : 0);
  const top = (radius + tickSize) * y + dy - height / 2;
  return { lines, anchor, dx, dy, left, right: left + w, top, bottom: top + height } as const;
}

/** Leave short rc.2 axes alone. Allow enough room for the two widest
 * wrapped lines at either side. With very long or crowded scales, use the
 * axis order as a key and put every complete label and unit below the plot. */
export function radarLabels(measures: readonly Pick<ChartMeasure, "label" | "unit">[], fittedRadius?: number) {
  const count = measures.length;
  const angle = (i: number) => i * 2 * Math.PI / count;
  const boxes = (radius: number, numbered: boolean, legacy = false) => measures.map((m, i) => {
    return labelBox(numbered ? [String(i + 1)] : legacy ? [m.label] : wrappedMeasure(m.label, m.unit), angle(i), radius, numbered, legacy);
  });
  type Boxes = ReturnType<typeof boxes>;
  const overlaps = (ticks: Boxes) => ticks.some((t, i) => ticks.slice(0, i).some(o =>
    t.left < o.right + 2 && t.right + 2 > o.left && t.top < o.bottom + 2 && t.bottom + 2 > o.top));
  const raw = boxes(139, false, true); // 405px desktop height × 70% diameter.
  // Studio already expands its scroll area for long names. Only switch it
  // to a numbered key if those expanded labels collide with one another.
  const fitted = fittedRadius !== undefined;
  const crowded = overlaps(boxes(fittedRadius ?? 89, false, true));
  if (!crowded && (fitted || (!measures.some(m => m.unit) && !raw.some(t => t.left < -254 || t.right > 254)))) return;
  const labels = boxes(118, false);
  const indexed = fitted || labels.some(t => t.lines.length > 3 || t.lines.some(line => labelWidth(line) > 124)) || overlaps(labels);
  const radius = indexed ? Math.max(118, Math.ceil(28 * count / (2 * Math.PI))) : 118;
  const ticks = indexed ? boxes(radius, true) : labels;
  const minWidth = Math.max(520, 2 * Math.ceil(Math.max(...ticks.map(t => Math.max(t.right, -t.left))) + 10));
  const height = Math.max(330, 2 * Math.ceil(Math.max(...ticks.map(t => Math.max(t.bottom, -t.top))) + 12));
  return { ticks, indexed, radius, height, minWidth, lineHeight, size, tickSize };
}
