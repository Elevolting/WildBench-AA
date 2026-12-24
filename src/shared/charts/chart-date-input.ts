import { numericText, parseDecimalNumber } from "../ranking-number";

export function parseChartDateInput(value: string): number | null {
  const input = value.trim();
  if (input === "") return null;
  const iso = /^(\d{4}-\d{2}-\d{2})(?:T((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?)(Z|[+-]\d{2}:\d{2})?)?$/i.exec(input);
  if (!iso) return parseDecimalNumber(numericText(input)) ?? Number.NaN;

  const [, day, time, zone] = iso;
  const midnight = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== day) return Number.NaN;
  return time === undefined ? midnight.getTime() : Date.parse(`${day}T${time}${zone ?? "Z"}`);
}

/** Native band papers render fractional UTC timestamps as `${value} ms UTC`.
 * Accept this literal unit only, without guessing a dimension or rounding a
 * noncanonical numeric spelling. Canonical extended UTC years are also band-only. */
export function parseBandDateInput(value: string): number | null {
  const input = value.trim(), suffix = " ms UTC";
  // Accept only the two extended-year spellings that a native band paper
  // produces. Exact round-trip rejects normalized invalid days and times.
  if (/^[+-]\d{6}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/.test(input)) {
    const iso = input.includes("T") ? input : input + "T00:00:00.000Z";
    const n = Date.parse(iso);
    return Number.isFinite(n) && Math.abs(n) <= 1e15 && new Date(n).toISOString() === iso ? n : Number.NaN;
  }
  if (!input.endsWith(suffix)) return parseChartDateInput(value);
  const raw = input.slice(0, -suffix.length), n = parseDecimalNumber(raw);
  return n !== null && Math.abs(n) <= 1e15 && String(n) === raw ? n : Number.NaN;
}
