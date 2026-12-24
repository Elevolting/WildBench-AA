import type { ChartSpec } from "./chart-spec";

export type LinearAxisDisplay = { min: number; max: number; step?: number };
const MAX_TICKS = 60;

export function acceptsLinearXDisplay(spec: ChartSpec) {
  // Fixed date windows, calibrated percentages and comparison midpoints
  // have their own display semantics, not interchangeable numeric limits.
  return spec.kind === "scatter" && spec.x.scale === "linear" && spec.x.format !== "date";
}

export function acceptsLinearYDisplay(spec: ChartSpec) {
  return (spec.kind === "line" || spec.kind === "step" || spec.kind === "scatter") &&
    spec.y.scale === "linear" && spec.y.format !== "date";
}

export function readLinearAxisDisplay(value: unknown): LinearAxisDisplay {
  if (!value || typeof value !== "object") throw new TypeError("显示轴范围无效。");
  const { min, max, step } = value as Partial<LinearAxisDisplay>;
  const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12;
  if (!finite(min) || !finite(max) || min >= max) throw new TypeError("轴下限和上限须为有限数值，且下限小于上限。");
  if (step !== undefined && (!finite(step) || step <= 0 || min + step === min || max - step === max || (max - min) / step > MAX_TICKS - 1)) {
    throw new TypeError("刻度间隔须为可区分的正数，总刻度不超过 60。");
  }
  return { min, max, ...(step === undefined ? {} : { step }) };
}

export function linearDisplayTicks({ min, max, step }: LinearAxisDisplay): number[] | undefined {
  if (step === undefined) return undefined;
  const n = Math.min(MAX_TICKS, Math.floor((max - min) / step + 1e-12) + 1);
  return [...new Set(Array.from({ length: n }, (_, i) => {
    const raw = min + i * step;
    const rounded = Number(raw.toPrecision(14));
    const local = Math.abs(raw) < step * 1e-12 ? 0 :
      Math.abs(raw - rounded) <= step * 1e-10 ? rounded : raw;
    return Math.max(min, Math.min(max, local));
  }))];
}

// Recharts 2 ScatterChart's horizontal numeric axis may construct its automatic
// ticks from all observation x values (including duplicate coordinates). Supply
// each distinct visible coordinate only when the automatic list would repeat it.
// This does not collapse observations, series, labels or tooltip identities.
export function distinctRepeatedScatterTicks(values: readonly number[], [min, max]: readonly [number, number]): number[] | undefined {
  const visible = values.filter(v => Number.isFinite(v) && v >= min && v <= max);
  const unique = [...new Set(visible)];
  return unique.length < visible.length ? unique.sort((a,b) => a - b) : undefined;
}

const MAX_TICK_DECIMALS = 8;
const fixedTickFormats = Array.from({ length: MAX_TICK_DECIMALS + 1 }, (_, digits) => new Intl.NumberFormat("en-US", {
  minimumFractionDigits: digits,
  maximumFractionDigits: digits,
}));

export function readAxisTickDecimals(input: unknown): number {
  if (typeof input !== "number" || !Number.isInteger(input) || input < 0 || input > MAX_TICK_DECIMALS) {
    throw new TypeError("刻度小数位须为 0 到 8 的整数。");
  }
  return input === 0 ? 0 : input;
}

function affixAxisTick(label: string, format: "number" | "usd" | "percent"): string {
  return format === "usd" ? `$${label}` : format === "percent" ? `${label}%` : label;
}

// Only the axis glyphs change. Extra digits prevent two shown tick values from
// acquiring the same label. Use exact notation when all eight places collide.
export function makeLinearAxisTickFormatter(
  minimumDecimals: number,
  format: "number" | "usd" | "percent",
  ticks: readonly number[],
): (value: number) => string {
  const first = readAxisTickDecimals(minimumDecimals);
  const tickValues = [...new Set(ticks)];
  if (!tickValues.length) return value => {
    // Recharts supplies automatic tick positions later. Retain enough digits for
    // each value to round-trip instead of risking duplicate axis labels.
    for (let n = first; n <= MAX_TICK_DECIMALS; n++) {
      const text = fixedTickFormats[n].format(value === 0 ? 0 : value);
      if (Number(text.replaceAll(",", "")) === value) return affixAxisTick(text, format);
    }
    return affixAxisTick(String(value === 0 ? 0 : value), format);
  };
  for (let n = first; n <= MAX_TICK_DECIMALS; n++) {
    const nf = fixedTickFormats[n];
    const numberText = (value: number) => nf.format(Math.abs(value) < 0.5 * 10 ** -n ? 0 : value);
    if (new Set(tickValues.map(numberText)).size === tickValues.length) {
      return value => affixAxisTick(numberText(value), format);
    }
  }
  return value => affixAxisTick(String(value === 0 ? 0 : value), format);
}
