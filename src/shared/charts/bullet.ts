export interface BulletBand { low: number; high: number; label: string; }
export interface BulletObservation { id: string; name: string; provider: string; actual: number | null; target: number | null; }

/** Adjacent, author-named ranges on one quantitative scale. They are not
 * automatic thresholds of success: good can be either lower or higher. */
export function readBulletBands(input: unknown): BulletBand[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 8) {
    throw new RangeError("子弹图须有 1 至 8 个命名的连续背景区段。");
  }
  const bands: BulletBand[] = [];
  for (const value of input) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("背景区段必须为对象。");
    const b = value as Record<string, unknown>;
    if (typeof b.label !== "string" || !b.label.trim() || b.label.length > 60) throw new TypeError("区段名称须为 1–60 个字符。");
    if (typeof b.low !== "number" || !Number.isFinite(b.low) || Math.abs(b.low) > 1e15 ||
        typeof b.high !== "number" || !Number.isFinite(b.high) || Math.abs(b.high) > 1e15 || b.high <= b.low) {
      throw new RangeError("每段上界须大于下界，界值须为绝对值不超过 10¹⁵ 的有限数。");
    }
    if (bands.length && bands[bands.length - 1].high !== b.low) throw new RangeError("相邻背景区段须首尾相接，不可重叠或留隙。");
    bands.push({ low: b.low, high: b.high, label: b.label.trim() });
  }
  return bands;
}

export function bulletScale(bands: readonly BulletBand[], rows: readonly Pick<BulletObservation, "actual" | "target">[], reversed: boolean) {
  let low = 0, high = 0;
  for (const band of readBulletBands(bands)) { low = Math.min(low, band.low); high = Math.max(high, band.high); }
  for (const row of rows) for (const v of [row.actual, row.target]) {
    if (v === null) continue;
    if (!Number.isFinite(v) || Math.abs(v) > 1e15) throw new RangeError("实际值和目标值须为有限数字或显式 null。");
    low = Math.min(low, v); high = Math.max(high, v);
  }
  const at = (v: number) => reversed ? (high - v) / (high - low) : (v - low) / (high - low);
  return { low, high, at };
}
