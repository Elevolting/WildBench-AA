import { participantCaption, participantLabelScope } from "../../shared/participant-display";
import type { MetricRow } from "../../shared/charts/chart-spec";

export function matrixRowLabels(rows: readonly MetricRow[]): string[] {
  const names=participantLabelScope(rows).map(row=>{
    const caption=participantCaption(row);
    return caption ? row.name+" · "+caption : row.name;
  });
  const byName = new Map<string, number>();
  const byIdentity = new Map<string, number>();
  const identity = (name:string, provider:string) => JSON.stringify([name, provider]);
  rows.forEach((row,i) => {
    const name=names[i],key=identity(name,row.provider);
    byName.set(name, (byName.get(name) ?? 0) + 1);
    byIdentity.set(key, (byIdentity.get(key) ?? 0) + 1);
  });
  const occurrences = new Map<string, number>();
  return rows.map((row,i) => {
    const name=names[i];
    if (byName.get(name) === 1) return name;
    const key = identity(name,row.provider);
    const label = `${name} · ${row.provider}`;
    if (byIdentity.get(key) === 1) return label;
    const number = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, number);
    return `${label} #${number}`;
  });
}
