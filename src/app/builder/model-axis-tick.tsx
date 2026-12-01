import { chartTheme } from "./chart-theme";
import { providerBrand, providerMonogram } from "./model-ranking";

export interface AxisTickPosition {
  x?: number;
  y?: number;
  index?: number;
}

export function ModelAxisTick({
  x,
  y,
  model,
  customColor,
  dark,
}: AxisTickPosition & { model: { name: string; provider: string }; customColor?: string; dark?: boolean }) {
  const name = model.name.trim();
  const qualifiers = name.match(/(?:\s*\([^()]*\))+$/)?.[0] ?? "";
  const base = name.slice(0, name.length - qualifiers.length).trimEnd();
  const suffixes = qualifiers.match(/\([^()]*\)/g) ?? [];
  const brand = providerBrand(model.provider);
  const color = customColor ?? brand.color;
  const logo = brand.logo;
  const maxChars = 15;
  let firstLine = base;
  let secondPart = "";
  if (base.length > maxChars) {
    const spaceBefore = base.lastIndexOf(" ", maxChars);
    const spaceAfter = base.indexOf(" ", maxChars);
    if (spaceBefore > 0) {
      firstLine = base.slice(0, spaceBefore).trim();
      secondPart = base.slice(spaceBefore).trim();
    } else if (spaceAfter > 0) {
      firstLine = base.slice(0, spaceAfter).trim();
      secondPart = base.slice(spaceAfter).trim();
    } else {
      firstLine = base.slice(0, maxChars).trim();
      secondPart = base.slice(maxChars).trim();
    }
  }
  const suffixText = suffixes.join(" ").trim();
  const rawLines = [firstLine, secondPart, suffixText].filter(Boolean);
  const lines = rawLines.length > 2
    ? [rawLines[0], `${rawLines[1]} ${rawLines.slice(2).join(" ")}`.trim()]
    : rawLines;

  return (
    <g transform={`translate(${x ?? 0}, ${y ?? 0})`}>
      <title>{model.name}</title>
      {logo ? (
        <image href={logo} x={-8} y={0} width={16} height={16} />
      ) : (
        <g>
          <rect x={-8} y={0} width={16} height={16} rx={3} fill={color} opacity={0.14} />
          <text x={0} y={11.5} fill={color} textAnchor="middle" fontSize={9.5} fontWeight={700}>
            {providerMonogram(model.provider)}
          </text>
        </g>
      )}
      <text
        transform="translate(2, 24) rotate(-60)"
        textAnchor="end"
        fill={dark ? "#f1f5f9" : chartTheme.ink}
        fontSize={10.5}
        fontWeight={400}
      >
        {lines.map((line, index) => (
          <tspan key={index} x={0} dy={index ? 11.5 : 0} fill={index > 0 ? (dark ? "#94a3b8" : chartTheme.tick.fill) : undefined}>
            {line.length > 17 ? `${line.slice(0, 16)}…` : line}
          </tspan>
        ))}
      </text>
    </g>
  );
}
