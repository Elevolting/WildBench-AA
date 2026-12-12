import { chartTheme } from "./chart-theme";

type Axis = { scale?: (value: number) => number };

export interface LabelPoint {
  name: string;
  compact?: string;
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
}: {
  models: LabelPoint[];
  selectedProvider: string | null;
  geometry: PlotGeometry;
  avoidPoints?: LabelPoint[];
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

  for (const dot of dots.slice(0, 50)) {
    const text = dot.model.compact ?? (dot.model.name.length <= 31 ? dot.model.name : `${dot.model.name.slice(0, 30)}…`);
    const width = Array.from(text).reduce((sum, character) => sum + (character.charCodeAt(0) <= 127 ? 6.1 : 11.5), 0);
    for (const [side, dy] of placements) {
      const x = side > 0 ? dot.x + 10 : dot.x - width - 10;
      const y = dot.y + dy;
      if (x < offset.left || x + width > offset.left + offset.width || y < offset.top || y + labelHeight > offset.top + offset.height) continue;
      if (labels.some((label) => x < label.x + label.width + 4 && x + width + 4 > label.x && Math.abs(y - label.y) < labelHeight + 2)) continue;
      if (obstacles.some((point) => point.x > x - 5 && point.x < x + width + 5 && point.y > y - 4 && point.y < y + labelHeight + 4)) continue;
      labels.push({ x, y, width, dotX: dot.x, dotY: dot.y, text, opacity: dot.model.opacity ?? 1, provider: dot.model.provider });
      break;
    }
  }

  return (
    <g pointerEvents="none" aria-hidden="true" data-testid="builder-point-labels">
      {labels.map((label) => (
        <g key={`${label.x}-${label.y}`} opacity={selectedProvider && selectedProvider !== label.provider ? 0.23 : label.opacity}>
          {Math.abs(label.dotY - label.y - 6) > 17 && (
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
