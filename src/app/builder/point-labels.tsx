import { chartTheme } from "./chart-theme";
import { separateCoincidentLabel } from "./point-label-coincidence";
import { POINT_LABEL_LIMIT, type PointLabelOffset } from "../../shared/charts/point-label-offsets";

type Axis = { scale?: (value: number) => number };

export interface LabelPoint {
  name: string;
  compact?: string;
  labelKey?: string;
  coincidentQualifier?: string;
  provider: string;
  x: number;
  y: number;
  opacity?: number;
}

export interface PlotGeometry {
  offset?: { left: number; top: number; width: number; height: number };
  xAxisMap?: Record<string, Axis>;
  yAxisMap?: Record<string, Axis>;
}

interface Label {
  x: number;
  y: number;
  width: number;
  manualKey?: string;
  coincident?: boolean;
  separated?: boolean;
  dotX: number;
  dotY: number;
  opacity: number;
  text: string;
  provider: string;
}

const labelHeight = 14;
const placements = [-16, 4, -34, 22, -52, 40].flatMap(dy => [[1, dy], [-1, dy]]);

export function PointLabels({
  models,
  selectedProvider,
  geometry,
  avoidPoints,
  manual,
}: {
  models: LabelPoint[];
  selectedProvider: string | null;
  geometry: PlotGeometry;
  avoidPoints?: LabelPoint[];
  manual?: readonly PointLabelOffset[];
}) {
  const { offset, xAxisMap, yAxisMap } = geometry;
  const xScale = xAxisMap?.["0"]?.scale;
  const yScale = yAxisMap?.["0"]?.scale;
  if (!offset || !xScale || !yScale) return null;

  const ordered = [...models].sort((a, b) =>
    Number(b.provider === selectedProvider) - Number(a.provider === selectedProvider) || (b.opacity ?? 1) - (a.opacity ?? 1) || b.y - a.y,
  );
  const dots = ordered.map((model) => ({ model, x: xScale(model.x), y: yScale(model.y) }));
  const obstacles = (avoidPoints ?? ordered).map((model) => ({ x: xScale(model.x), y: yScale(model.y) }));
  const labels: Label[] = [];

  const labelFor = (dot: (typeof dots)[number]) => {
    const qualifier = dot.model.coincidentQualifier;
    const short = dot.model.compact ?? (dot.model.name.length <= 31 ? dot.model.name : `${dot.model.name.slice(0, 30)}…`);
    const text = qualifier ? short + " · " + qualifier : short;
    const width = Array.from(text).reduce((sum, character) => sum + (character.charCodeAt(0) <= 127 ? 6.1 : 11.5), 0);
    return { text, width, dotX: dot.x, dotY: dot.y, opacity: dot.model.opacity ?? 1, provider: dot.model.provider,
      coincident: Boolean(qualifier) };
  };
  const overrides = new Map(manual?.map(item => [item.key, item]));
  const manuallyPlaced = new Set<string>();
  const coincidentManual: (Label & { manualKey: string })[] = [];
  for (const dot of dots) {
    const key = dot.model.labelKey;
    const move = key && overrides.get(key);
    if (!key || !move || manuallyPlaced.has(key) || !Number.isFinite(dot.x) || !Number.isFinite(dot.y)) continue;
    if (dot.x < offset.left || dot.x > offset.left + offset.width || dot.y < offset.top || dot.y > offset.top + offset.height) continue;
    const label = labelFor(dot);
    if (label.width > offset.width || labelHeight > offset.height) continue;
    const x = Math.max(offset.left, Math.min(dot.x + 10 + move.dx * offset.width / 1000,
      offset.left + offset.width - label.width));
    const y = Math.max(offset.top, Math.min(dot.y - 16 + move.dy * offset.height / 1000,
      offset.top + offset.height - labelHeight));
    const placed = { ...label, x, y, manualKey: key };
    if (label.coincident) coincidentManual.push(placed);
    else labels.push(placed);
    manuallyPlaced.add(key);
  }
  // Existing unrelated manual placements keep their space. Two qualified
  // records use stable-key order, independent of series highlight or reorder.
  coincidentManual.sort((a, b) => a.manualKey < b.manualKey ? -1 : a.manualKey > b.manualKey ? 1 : 0);
  for (const label of coincidentManual) {
    const view = separateCoincidentLabel(label, labels, offset, labelHeight);
    labels.push({ ...label, ...view, separated: view.x !== label.x || view.y !== label.y });
  }
  for (const dot of dots.slice(0, POINT_LABEL_LIMIT)) {
    if (labels.length >= POINT_LABEL_LIMIT) break;
    if (dot.model.labelKey && manuallyPlaced.has(dot.model.labelKey)) continue;
    const label = labelFor(dot);
    for (const [side, dy] of placements) {
      const x = side > 0 ? dot.x + 10 : dot.x - label.width - 10;
      const y = dot.y + dy;
      if (x < offset.left || x + label.width > offset.left + offset.width || y < offset.top || y + labelHeight > offset.top + offset.height) continue;
      if (labels.some((placed) => x < placed.x + placed.width + 4 && x + label.width + 4 > placed.x && Math.abs(y - placed.y) < labelHeight + 2)) continue;
      if (obstacles.some((point) => point.x > x - 5 && point.x < x + label.width + 5 && point.y > y - 4 && point.y < y + labelHeight + 4)) continue;
      labels.push({ ...label, x, y });
      break;
    }
  }

  return (
    <g pointerEvents="none" aria-hidden="true" data-testid="builder-point-labels">
      {labels.map((label) => (
        <g key={label.manualKey ?? `${label.x}-${label.y}`} data-manual-label={label.manualKey}
          data-coincident-label={label.coincident || undefined} data-label-draw-separated={label.separated || undefined}
          opacity={selectedProvider && selectedProvider !== label.provider ? 0.23 : label.opacity}>
          {(label.coincident || !!label.manualKey || Math.abs(label.dotY - label.y - 6) > 17) && (
              <line x1={label.dotX} y1={label.dotY} x2={label.x > label.dotX ? label.x - 2 : label.x + label.width + 2} y2={label.y + 6} stroke="#a0a4ad" />
          )}
          <text x={label.x} y={label.y + 10} fill={chartTheme.ink} fontSize={11.5} stroke="white" strokeWidth={2.6} paintOrder="stroke" strokeLinejoin="round">
            {label.text}
          </text>
        </g>
      ))}
    </g>
  );
}
