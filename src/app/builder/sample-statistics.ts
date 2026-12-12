export interface RankedPair {
  left: number;
  right: number;
}

function averageRanks(values: readonly number[]): number[] {
  const sorted = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const ranks = new Array<number>(sorted.length);
  let start = 0;
  while (start < sorted.length) {
    let end = start + 1;
    while (end < sorted.length && sorted[end].value === sorted[start].value) end++;
    const rank = (start + 1 + end) / 2;
    for (let pos = start; pos < end; pos++) ranks[sorted[pos].index] = rank;
    start = end;
  }
  return ranks;
}

export function rankCorrelation(pairs: readonly RankedPair[]): number | null {
  if (pairs.length < 3) return null;
  const left = averageRanks(pairs.map(pair => pair.left));
  const right = averageRanks(pairs.map(pair => pair.right));
  const mean = (pairs.length + 1) / 2;
  let product = 0;
  let sumLeft = 0;
  let sumRight = 0;
  for (let i = 0; i < pairs.length; i++) {
    const x = left[i] - mean;
    const y = right[i] - mean;
    product += x * y;
    sumLeft += x * x;
    sumRight += y * y;
  }
  const norm = Math.sqrt(sumLeft * sumRight);
  return norm > 0 ? Math.max(-1, Math.min(1, product / norm)) : null;
}

export function cumulativeCounts(values: readonly number[]): { value: number; count: number }[] {
  const frequencies = new Map<number, number>();
  for (const value of values) frequencies.set(value, (frequencies.get(value) ?? 0) + 1);
  let count = 0;
  return [...frequencies].sort(([a], [b]) => a - b).map(([value, frequency]) => {
    count += frequency;
    return { value, count };
  });
}
