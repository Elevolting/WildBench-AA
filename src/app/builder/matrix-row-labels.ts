import type { MetricRow } from "./chart-library/chart-spec";

export function matrixRowLabels(rows: readonly MetricRow[]): string[] {
  const byName = new Map<string, number>();
  const byIdentity = new Map<string, number>();
  const identity = (row: MetricRow) => JSON.stringify([row.name, row.provider]);
  for (const row of rows) {
    byName.set(row.name, (byName.get(row.name) ?? 0) + 1);
    const key = identity(row);
    byIdentity.set(key, (byIdentity.get(key) ?? 0) + 1);
  }
  const occurrences = new Map<string, number>();
  return rows.map(row => {
    if (byName.get(row.name) === 1) return row.name;
    const key = identity(row);
    const label = `${row.name} · ${row.provider}`;
    if (byIdentity.get(key) === 1) return label;
    const number = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, number);
    return `${label} #${number}`;
  });
}
