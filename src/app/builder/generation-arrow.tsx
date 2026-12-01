import { useLayoutEffect, useRef, useState } from "react";
import type { GenerationArrow } from "./leaderboard-store";
import type { RankedModel } from "./model-ranking";

export type GenerationEndpoints = Pick<GenerationArrow, "from" | "to">;

interface ColumnPosition {
  x: number;
  y: number;
  width: number;
  height: number;
  payload: RankedModel;
}

interface Point { x: number; y: number }
type Cubic = readonly [Point, Point, Point, Point];

function curveSample([start, first, second, end]: Cubic, t: number) {
  const u = 1 - t;
  const sample = (a: number, b: number, c: number, d: number) =>
    u ** 3 * a + 3 * u ** 2 * t * b + 3 * u * t ** 2 * c + t ** 3 * d;
  const tangent = (a: number, b: number, c: number, d: number) =>
    u ** 2 * (b - a) + 2 * u * t * (c - b) + t ** 2 * (d - c);
  const dx = tangent(start.x, first.x, second.x, end.x);
  const dy = tangent(start.y, first.y, second.y, end.y);
  const length = Math.hypot(dx, dy) || 1;
  return { x: sample(start.x, first.x, second.x, end.x), y: sample(start.y, first.y, second.y, end.y), dx: dx / length, dy: dy / length };
}

function pointText({ x, y }: Point): string {
  return `${x.toFixed(2)} ${y.toFixed(2)}`;
}

function pressurePath(segments: readonly Cubic[]): string {
  const samples = segments.flatMap((segment, index) => {
    const [start, first, second, end] = segment;
    const length = Math.hypot(first.x - start.x, first.y - start.y) + Math.hypot(second.x - first.x, second.y - first.y) +
      Math.hypot(end.x - second.x, end.y - second.y);
    const resolution = Math.max(16, Math.min(220, Math.ceil(length / 4)));
    return Array.from({ length: resolution + (index === 0 ? 1 : 0) }, (_, i) =>
      curveSample(segment, (i + (index === 0 ? 0 : 1)) / resolution));
  });
  const distances = samples.reduce<number[]>((series, sample, index) => {
    const previous = samples[index - 1];
    series.push(previous ? series[index - 1] + Math.hypot(sample.x - previous.x, sample.y - previous.y) : 0);
    return series;
  }, []);
  const length = distances.at(-1) || 1;
  const edge = (side: number) => samples.map(({ x, y, dx, dy }, index) => {
    const t = distances[index] / length;
    const nib = 0.62 + 0.21 * (1 - t) +
      (1.25 + 0.22 * Math.sin(t * 2.6 * Math.PI + 0.35)) * Math.sin(t * Math.PI) ** 0.62;
    return pointText({ x: x - side * dy * nib, y: y + side * dx * nib });
  });
  return `M ${edge(1).join(" L ")} L ${edge(-1).reverse().join(" L ")} Z`;
}

function ArrowStroke({ segments, dark }: { segments: readonly Cubic[]; dark: boolean }) {
  const color = dark ? "#ca8dff" : "#8555cf";
  const start = segments[0][0];
  const { x, y, dx, dy } = curveSample(segments[segments.length - 1], 1);
  const tip = pointText({ x, y });
  const offset = (back: number, side: number) => pointText({ x: x - back * dx - side * dy, y: y - back * dy + side * dx });
  return (
    <g data-testid="studio-generation-arrow" aria-label="从旧版指向新版" pointerEvents="none">
      <path d={pressurePath(segments)} fill={color} />
      <circle cx={start.x} cy={start.y} r={0.83} fill={color} />
      <path d={`M ${offset(12.6, 6.1)} Q ${offset(5.7, 4.8)} ${tip}`} fill="none" stroke={color} strokeWidth={2.35} strokeLinecap="round" />
      <path d={`M ${offset(9.1, -4.6)} Q ${offset(4.3, -3.9)} ${tip}`} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </g>
  );
}

function barTop({ y, height }: ColumnPosition): number {
  return Math.min(y, y + height);
}

export function ColumnGenerationArrow({ endpoints, dark, formattedGraphicalItems }: {
  endpoints: GenerationEndpoints;
  dark: boolean;
  formattedGraphicalItems?: readonly { props: { data?: readonly ColumnPosition[] } }[];
}) {
  const columns = formattedGraphicalItems?.[0]?.props.data;
  const from = columns?.find(({ payload }) => payload.rowId === endpoints.from);
  const to = columns?.find(({ payload }) => payload.rowId === endpoints.to);
  if (!columns || !from || !to) return null;

  const direction = Math.sign(to.x - from.x);
  const x1 = direction > 0 ? from.x + from.width : from.x;
  const x2 = direction > 0 ? to.x : to.x + to.width;
  const y1 = barTop(from) - 4;
  const y2 = barTop(to) - 2;
  const span = x2 - x1;
  if (span === 0) return null;

  const clearance = Math.max(14, Math.min(32, Math.abs(span) * 0.15));
  const asymmetry = Math.min(8, Math.abs(span) * 0.035);
  const shoulder = Math.min(y1, y2) - clearance;
  const intervening = columns.filter((column) => column !== from && column !== to &&
    (column.x + column.width / 2 - x1) / span > 0 && (column.x + column.width / 2 - x1) / span < 1);
  // Linear x(t) makes the entry and exit of each intermediate value label predictable.
  const controlY = intervening.reduce((height, column) => {
    const pad = Math.max(3, (String(column.payload.score).length * 7 - column.width) / 2);
    const limit = barTop(column) - 22;
    return [column.x - pad, column.x + column.width + pad].reduce((required, edge) => {
      const t = (edge - x1) / span;
      if (t <= 0 || t >= 1) return required;
      const u = 1 - t;
      return Math.min(required, (limit - u ** 3 * y1 - t ** 3 * y2) / (3 * t * u) + t * asymmetry);
    }, height);
  }, shoulder);
  if (controlY - asymmetry >= 6) {
    return <ArrowStroke dark={dark} segments={[[
      { x: x1, y: y1 }, { x: x1 + span / 3, y: controlY },
      { x: x2 - span / 3, y: controlY - asymmetry }, { x: x2, y: y2 },
    ]]} />;
  }

  // Lift the shoulders beside steep neighboring bars and keep their tangents continuous with the arch.
  const crest = Math.min(barTop(from), barTop(to), ...intervening.map(barTop)) - 27;
  const startTurn = direction * Math.min(13, Math.abs(span) * 0.16);
  const endTurn = direction * Math.min(11, Math.abs(span) * 0.14);
  const startShoulder = { x: x1 + startTurn, y: crest };
  const endShoulder = { x: x2 - endTurn, y: crest - 3 };
  const startTangentRise = 13 * startTurn * 0.42 / (span * 0.18);
  const endTangentRise = 16 * endTurn * 0.42 / (span * 0.17);
  return <ArrowStroke dark={dark} segments={[
    [
      { x: x1, y: y1 }, { x: x1 + startTurn * 0.26, y: y1 + (crest - y1) * 0.58 },
      { x: startShoulder.x - startTurn * 0.42, y: crest + startTangentRise }, startShoulder,
    ],
    [
      startShoulder, { x: startShoulder.x + span * 0.18, y: crest - 13 },
      { x: endShoulder.x - span * 0.17, y: crest - 19 }, endShoulder,
    ],
    [
      endShoulder, { x: endShoulder.x + endTurn * 0.42, y: crest - 3 + endTangentRise },
      { x: x2 - endTurn * 0.26, y: y2 + (crest - y2) * 0.58 }, { x: x2, y: y2 },
    ],
  ]} />;
}

interface RowArrowPosition {
  x: number;
  fromY: number;
  toY: number;
}

export function RowGenerationArrow({ endpoints, dark }: {
  endpoints: GenerationEndpoints;
  dark: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [position, setPosition] = useState<RowArrowPosition | null>(null);
  useLayoutEffect(() => {
    const root = svg.current?.parentElement;
    if (!root) return;
    const measure = () => {
      const rows = Array.from(root.querySelectorAll<HTMLElement>("[data-generation-row]"));
      const from = rows.find((row) => row.dataset.generationRow === endpoints.from);
      const to = rows.find((row) => row.dataset.generationRow === endpoints.to);
      if (!from || !to) {
        setPosition(null);
        return;
      }
      const bounds = root.getBoundingClientRect();
      const fromBounds = from.getBoundingClientRect();
      const toBounds = to.getBoundingClientRect();
      const next = {
        x: toBounds.right - bounds.left + 3,
        fromY: fromBounds.top - bounds.top + fromBounds.height / 2,
        toY: toBounds.top - bounds.top + toBounds.height / 2,
      };
      setPosition((previous) => previous?.x === next.x && previous.fromY === next.fromY && previous.toY === next.toY ? previous : next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    root.querySelectorAll("[data-generation-row]").forEach((row) => observer.observe(row));
    const mutations = new MutationObserver(measure);
    mutations.observe(root, { childList: true, subtree: true, characterData: true });
    measure();
    return () => {
      observer.disconnect();
      mutations.disconnect();
    };
  }, [endpoints.from, endpoints.to]);

  return (
    <svg ref={svg} width="100%" height="100%" style={{ position: "absolute", inset: 0, pointerEvents: "none" }} aria-hidden="true">
      {position && <RowArrowStroke {...position} dark={dark} />}
    </svg>
  );
}

function RowArrowStroke({ x, fromY, toY, dark }: RowArrowPosition & { dark: boolean }) {
  const halfway = { x: x + 20, y: fromY + (toY - fromY) * 0.52 };
  return <ArrowStroke dark={dark} segments={[
    [{ x, y: fromY }, { x: x + 16, y: fromY }, { x: halfway.x, y: fromY + (toY - fromY) * 0.24 }, halfway],
    [halfway, { x: halfway.x, y: fromY + (toY - fromY) * 0.81 }, { x: x + 15, y: toY }, { x, y: toY }],
  ]} />;
}
