import { modelBrand } from "./model-brand";
import { chartTheme } from "./chart-theme";
import { splitModelLabel } from "./model-label";
import { providerMonogram } from "./model-ranking";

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

function wrapLabel(label: string): string[] {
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

function labelLines(label: string) {
  const { name, effort } = splitModelLabel(label);
  return [
    ...wrapLabel(name).map(text => ({ text, effort: false })),
    ...wrapLabel(effort ? `(${effort})` : "").map(text => ({ text, effort: true })),
  ];
}

export function modelAxisLayout(models: readonly { name: string }[]) {
  let height = 0;
  let left = 8;
  let right = 8;
  let pitch = 0;
  for (const model of models) {
    const lines = labelLines(model.name);
    pitch = Math.max(pitch, Math.ceil((lines.length * labelLineHeight + 4) / Math.sin(angle)));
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
  customColor,
  dark,
}: AxisTickPosition & { model: { name: string; provider: string }; customColor?: string; dark?: boolean }) {
  const brand = modelBrand(model);
  const color = customColor ?? brand.color;
  const logo = brand.logo;
  const lines = labelLines(model.name);
  const nameColor = dark === undefined ? "var(--ink)" : dark ? "#f1f5f9" : chartTheme.ink;
  const effortColor = dark === undefined ? "var(--muted)" : dark ? "#94a3b8" : chartTheme.tick.fill;

  return (
    <g transform={`translate(${x ?? 0}, ${y ?? 0})`} data-model-axis-tick={model.name}>
      <title>{model.name}</title>
      {logo ? (
        <image href={logo} x={-8} y={0} width={16} height={16} preserveAspectRatio="xMidYMid meet" />
      ) : (
        <g>
          <rect x={-8} y={0} width={16} height={16} rx={3} fill={color} opacity={0.14} />
          <text x={0} y={11.5} fill={color} textAnchor="middle" fontSize={9.5} fontWeight={700}>
            {providerMonogram(model.provider)}
          </text>
        </g>
      )}
      <text
        transform={`translate(2, ${labelBaseline}) rotate(-${labelAngle})`}
        textAnchor="end"
        fontSize={labelFontSize}
        fontWeight={400}
      >
        {lines.map((line, index) => (
          <tspan key={index} x={0} y={index * labelLineHeight} fill={line.effort ? effortColor : nameColor}
            data-model-label-part={line.effort ? "effort" : "name"}>
            {line.text}
          </tspan>
        ))}
      </text>
    </g>
  );
}
