type AxisRole = "x" | "y";
type AxisContext = Record<AxisRole, { scale: "linear" | "log"; format: "number" | "usd" | "percent" | "date" }>;
type Located = { x: number; y: number };
type AnnotationMark =
  | { kind: "rule"; axis: AxisRole; at: number }
  | { kind: "note"; anchor: Located }
  | { kind: "arrow"; from: Located; to: Located }
  | { kind: "region"; lower: Located; upper: Located };
export type AuthorAnnotation = { id: string; text: string } & AnnotationMark;

const textLimit = 160;
export const annotationLimit = 20;

function dict(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("标注数据格式无效。");
  return raw as Record<string, unknown>;
}

function axisValue(raw: unknown, axis: AxisContext[AxisRole]): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || Math.abs(raw) > 1e15 ||
    (axis.scale === "log" && raw <= 0) || (axis.format === "date" && !Number.isInteger(raw))) {
    throw new TypeError("标注坐标与当前轴的单位或尺度不兼容。");
  }
  return raw === 0 ? 0 : raw;
}
function location(raw: unknown, scales: AxisContext): Located {
  const p = dict(raw);
  return { x: axisValue(p.x, scales.x), y: axisValue(p.y, scales.y) };
}

export function readAuthorAnnotations(raw: unknown, scales: AxisContext): AuthorAnnotation[] {
  if (!Array.isArray(raw) || raw.length > annotationLimit) throw new TypeError("标注最多允许 20 条。");
  const ids = new Set<string>();
  return raw.map((item: unknown) => {
    const o = dict(item);
    const { id, kind } = o;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/u.test(id) || ids.has(id)) throw new TypeError("标注标识无效或重复。");
    ids.add(id);
    const text = typeof o.text === "string" ? o.text.trim() : o.text === undefined ? "" : undefined;
    if (text === undefined || text.length > textLimit || /[\u0000-\u0008\u000b-\u001f]/u.test(text)) {
      throw new TypeError("标注文字无效或超过 160 字。");
    }
    if (kind === "rule" && (o.axis === "x" || o.axis === "y")) {
      return { id, text, kind, axis: o.axis, at: axisValue(o.at, scales[o.axis]) };
    }
    if (kind === "note" && text) return { id, text, kind, anchor: location(o.anchor, scales) };
    if (kind === "arrow") {
      const from = location(o.from, scales), to = location(o.to, scales);
      if (from.x !== to.x || from.y !== to.y) return { id, text, kind, from, to };
    }
    if (kind === "region") {
      const lower = location(o.lower, scales), upper = location(o.upper, scales);
      if (lower.x < upper.x && lower.y < upper.y) return { id, text, kind, lower, upper };
    }
    throw new TypeError("标注类型、文字或起止位置不符合要求。");
  });
}

export function annotationAxes(spec: import("./chart-spec").ChartSpec) {
  if (spec.kind === "scatter" || spec.kind === "frontier" || spec.kind === "linked" ||
      spec.kind === "line" || spec.kind === "step") return { x: spec.x, y: spec.y };
  return undefined;
}
