import type { ChartMeasure } from "./chart-spec";

export type PairedAxisCompatibility = "shared" | "legacy-unregistered" | "different-units" | "unverified-unit" | "incompatible-axis";

/** Read-side only. Legacy documents must still decode, even if a previous
 * renderer treated display format as proof of matching units. Neither a name
 * suffix nor a currency/percent display format establishes a shared unit.
 */
export function pairedAxisCompatibility(measures: readonly ChartMeasure[]): PairedAxisCompatibility {
  if (measures.length !== 2) return "incompatible-axis";
  const [left, right] = measures;
  if (left.unit && right.unit && left.unit !== right.unit) return "different-units";
  if (Boolean(left.unit) !== Boolean(right.unit)) return "unverified-unit";
  if (left.scale !== "linear" || right.scale !== "linear" || left.format !== right.format ||
      left.reversed !== right.reversed || left.better !== right.better ||
      left.comparisonGroup !== right.comparisonGroup || left.componentOf !== right.componentOf) {
    return "incompatible-axis";
  }
  return left.unit ? "shared" : "legacy-unregistered";
}
