/** Subtract the canonical decimal spellings of two finite authored numbers.
 * This is display/sort arithmetic only, not unit conversion or proof of provenance. */
export type DecimalDifference = { coefficient: bigint; scale: number; text: string };

function decimal(value: number) {
  if (!Number.isFinite(value)) throw new RangeError("差值需要两个有限原数。");
  const [mantissa, exponent = "0"] = String(value).split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  return { coefficient: BigInt(whole + fraction), scale: fraction.length - Number(exponent) };
}
const lift = (value: { coefficient: bigint; scale: number }, scale: number) =>
  value.coefficient * BigInt(10) ** BigInt(scale - value.scale);

function spelling(coefficient: bigint, scale: number): string {
  if (coefficient === BigInt(0)) return "0";
  const sign = coefficient < BigInt(0) ? "-" : "";
  const raw = (coefficient < BigInt(0) ? -coefficient : coefficient).toString();
  const exp = raw.length - scale - 1, digits = raw.replace(/0+$/, "");
  if (exp < -6 || exp >= 21)
    return sign + digits[0] + (digits.length > 1 ? "." + digits.slice(1) : "") + "e" + (exp >= 0 ? "+" : "") + exp;
  return sign + (exp < 0 ? "0." + "0".repeat(-1-exp) + digits :
    digits.length <= exp+1 ? digits.padEnd(exp+1, "0") : digits.slice(0,exp+1) + "." + digits.slice(exp+1));
}

export function exactDecimalDifference(base: number, upper: number): DecimalDifference {
  const a = decimal(base), b = decimal(upper), scale = Math.max(a.scale,b.scale);
  const coefficient = lift(b,scale) - lift(a,scale);
  return { coefficient, scale, text: spelling(coefficient,scale) };
}
export function compareDecimalDifferences(a: DecimalDifference, b: DecimalDifference): number {
  const scale = Math.max(a.scale,b.scale), x = lift(a,scale), y = lift(b,scale);
  return x === y ? 0 : x < y ? -1 : 1;
}
