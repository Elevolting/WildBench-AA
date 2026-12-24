import { chartTheme } from "./chart-theme";
import type { ChartLabel } from "./_leaderboards/ranking-chart-labels";
import { splitModelLabel } from "../../shared/catalog/model-label";
import type { ModelIdentity } from "../../shared/catalog/model-preset-entries";
import { visibleBasePublishers } from "./model-attribution-mark";
import { svgAttributionWidth, SvgModelAttribution } from "./svg-model-attribution";

export interface AxisTickPosition {
  x?: number;
  y?: number;
  index?: number;
}

const labelAngle = 60;
const labelFontSize = 10.5;
const labelLineHeight = 12;
const labelBaseline = 24;
const angle = labelAngle * Math.PI / 180;

function textWidth(text: string): number {
  return Array.from(text).reduce((width, character) => {
    if (/^[\s.,ijlI1'|]$/.test(character)) return width + 3.8;
    if (/^[A-Zmw@%]$/.test(character)) return width + 9;
    return width + (/^[\x00-\x7f]$/.test(character) ? 6.7 : 11);
  }, 0);
}

export function wrapModelLabel(label: string): string[] {
  if (!label) return [];
  const maxWidth = 128;
  const lines: string[] = [];
  let line = "";
  for (const word of label.split(/\s+/)) {
    const appended = line ? `${line} ${word}` : word;
    if (textWidth(appended) <= maxWidth) {
      line = appended;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const character of word) {
      if (textWidth(line + character) > maxWidth) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function labelLines(label: string, chartLabel: ChartLabel | undefined) {
  const { name, effort } = chartLabel ?? splitModelLabel(label);
  return [
    ...wrapModelLabel(name).map(text => ({ text, part: "name" })),
    ...wrapModelLabel(effort ? `(${effort})` : "").map(text => ({ text, part: "effort" })),
    ...wrapModelLabel(chartLabel?.detail ?? "").map(text => ({ text, part: "detail" })),
  ];
}

export function modelAxisLayout(models: readonly ModelIdentity[], chartLabels?: readonly ChartLabel[]) {
  let height = 0;
  let left = 8;
  let right = 8;
  let pitch = 0;
  for (const [index, model] of models.entries()) {
    const lines = labelLines(model.name, chartLabels?.[index]);
    pitch = Math.max(pitch, Math.ceil((lines.length * labelLineHeight + 4) / Math.sin(angle)));
    const upstreams = visibleBasePublishers(model);
    if (upstreams.length) {
      const width = svgAttributionWidth(upstreams.length, 16);
      pitch = Math.max(pitch, width + 6);
      left = Math.max(left, Math.ceil(width / 2));
      right = Math.max(right, Math.ceil(width / 2));
    }
    lines.forEach(({ text }, index) => {
      const width = textWidth(text);
      const baseline = index * labelLineHeight;
      height = Math.max(height, Math.ceil(labelBaseline + width * Math.sin(angle) + baseline * Math.cos(angle) + 14));
      left = Math.max(left, Math.ceil(width * Math.cos(angle) + 12));
      right = Math.max(right, Math.ceil((baseline + 5) * Math.sin(angle) + 6));
    });
  }
  return { height, left, right, pitch };
}

export function ModelAxisTick({
  x,
  y,
  model,
  chartLabel,
  customColor,
  dark,
  textContrastSurface,
}: AxisTickPosition & { model: ModelIdentity; chartLabel?: ChartLabel; customColor?: string; dark?: boolean; textContrastSurface?: string }) {
  const upstreams = visibleBasePublishers(model);
  const width = svgAttributionWidth(upstreams.length, 16);
  const lines = labelLines(model.name, chartLabel);
  const nameColor = dark === undefined ? "var(--ink)" : dark ? "#f1f5f9" : chartTheme.ink;
  const effortColor = dark === undefined ? "var(--muted)" : dark ? "#94a3b8" : chartTheme.tick.fill;

  return (
    <g transform={`translate(${x ?? 0}, ${y ?? 0})`} data-model-axis-tick={model.name}>
      <title>{chartLabel?.detail ? chartLabel.full : model.name}</title>
      <SvgModelAttribution model={model} upstreams={upstreams} x={-width / 2} y={0} size={16} publisherColor={customColor} textContrastSurface={textContrastSurface} />
      <text
        transform={`translate(2, ${labelBaseline}) rotate(-${labelAngle})`}
        textAnchor="end"
        fontSize={labelFontSize}
        fontWeight={400}
      >
        {lines.map((line, index) => (
          <tspan key={index} x={0} y={index * labelLineHeight} fill={line.part === "name" ? nameColor : effortColor}
            data-model-label-part={line.part}>
            {line.text}
          </tspan>
        ))}
      </text>
    </g>
  );
}
