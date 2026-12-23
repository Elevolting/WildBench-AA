/**
 * Counts derive from the original observations. Do not persist these buckets or
 * round the observations/boundaries: a user can always re-bin the same work.
 */
export function readHistogramEdges(input: unknown): number[] {
  if (!Array.isArray(input) || input.length < 2 || input.length > 65) {
    throw new RangeError("分箱边界须有 2 至 65 个数（1 至 64 个箱）。");
  }
  const edges: number[] = [];
  for (const value of input) {
    if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e15) {
      throw new TypeError("分箱边界须为绝对值不超过 10¹⁵ 的有限数字。");
    }
    if (edges.length && value <= edges[edges.length - 1]) {
      throw new RangeError("分箱边界须严格递增，不可重复或逆序。");
    }
    edges.push(value);
  }
  return edges;
}

export function histogramCounts(edges: readonly number[], values: readonly (number | null)[]) {
  const limits = readHistogramEdges(edges);
  const bins = limits.slice(1).map((high, i) => ({
    low: limits[i], high, count: 0, closedRight: i === limits.length - 2,
  }));
  let below = 0, above = 0, missing = 0;
  for (const value of values) {
    if (value === null) { missing++; continue; }
    if (!Number.isFinite(value) || Math.abs(value) > 1e15) throw new RangeError("原观测须为有限数字或 null。");
    if (value < limits[0]) { below++; continue; }
    if (value > limits[limits.length - 1]) { above++; continue; }
    // Upper-bound search, except that the last bin includes the final edge.
    let lo = 0, hi = bins.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (value < bins[mid].high) hi = mid;
      else lo = mid + 1;
    }
    bins[lo].count++;
  }
  return { bins, below, above, missing, total: values.length };
}

/** Describe the geometry actually sent to the renderer, not an estimated
 * pixel threshold. Do not enlarge tiny bars or change the original counts. */
export function histogramDensityCaption({bins,below,above}:Pick<ReturnType<typeof histogramCounts>,"bins"|"below"|"above">,
  rectangles?:readonly {width:number;height:number}[]):string {
  let collapsed=0;
  rectangles?.forEach(({width,height},i)=>{
    if((bins[i]?.count??0)>0 && (width===0 || height===0))collapsed++;
  });
  if(collapsed)return "柱高按频数密度计算。当前尺度下有 "+collapsed+" 个非空箱的柱宽或柱高为 0，柱形不可见；准确频数见明细。";
  if(bins.some(bin=>bin.count>0))return "横向宽度依实际区间，面积与频数成正比；高度为相对频数密度（最高箱为 1）。";
  return below+above>0 ? "全部分箱频数为 0，当前未绘柱。有效原值均在边界外，可调整分箱；原观测仍保留，缺测另计。"
    : "全部分箱频数为 0，当前未绘柱。没有可分箱的有效原值；原观测仍保留，缺测不当作零。";
}

/** On an unequal-width histogram area, NOT height, represents count. Work
 * with log densities so subnormal widths do not produce Infinity/Infinity. */
export function histogramHeights(bins: readonly { low: number; high: number; count: number }[]): number[] {
  const logDensities = bins.map(bin => bin.count ? Math.log(bin.count) - Math.log(bin.high - bin.low) : -Infinity);
  const peak = Math.max(...logDensities);
  return logDensities.map(d => Number.isFinite(d) ? Math.exp(d - peak) : 0);
}

/** Shared geometry for preview, thumbnail and native vector export. */
export function histogramRectangles(edges: readonly number[], reversed: boolean,
  bins: readonly { low: number; high: number; count: number }[]) {
  const heights = histogramHeights(bins);
  const first = edges[0], last = edges[edges.length - 1], span = last - first;
  return bins.map((bin, i) => ({
    x: 8 + (reversed ? last - bin.high : bin.low - first) / span * 624,
    y: 178 - heights[i] * 164, width: (bin.high - bin.low) / span * 624, height: heights[i] * 164,
  }));
}
