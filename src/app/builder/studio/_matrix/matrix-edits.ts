import type { MatrixDraft } from "../../matrix-store";
import type { MetricRow } from "../../chart-library/chart-spec";

export function indexAfterRemoval(index: number | null, removed: number): number | null {
  if (index === null || index === removed) return null;
  return index > removed ? index - 1 : index;
}

export function withoutMeasure(current: MatrixDraft, index: number): MatrixDraft {
  const pair = current.appearance.overlayPair;
  const base = indexAfterRemoval(pair?.base ?? null, index);
  const enhanced = indexAfterRemoval(pair?.enhanced ?? null, index);
  return {
    ...current,
    spec: {
      ...current.spec,
      measures: current.spec.measures.filter((_, idx) => idx !== index),
      rows: current.spec.rows.map((row) => ({ ...row, values: row.values.filter((_, idx) => idx !== index) })),
    },
    ...(current.publicMeasurements && { publicMeasurements: current.publicMeasurements.filter(c => c.columnId !== current.columnIds?.[index]) }),
    ...(current.columnIds && { columnIds: current.columnIds.filter((_, idx) => idx !== index) }),
    weights: current.weights.filter((_, idx) => idx !== index),
    appearance: {
      ...current.appearance,
      overlayPair: base === null || enhanced === null ? undefined : { base, enhanced },
      participation: Object.fromEntries(Object.entries(current.appearance.participation).flatMap(([key, rows]) => {
        const nextIndex = indexAfterRemoval(Number(key), index);
        return nextIndex === null || rows === undefined ? [] : [[nextIndex, rows]];
      })),
      posterSettings: {
        ...current.appearance.posterSettings,
        overviewMetricIndex: indexAfterRemoval(current.appearance.posterSettings.overviewMetricIndex, index),
      },
    },
  };
}

export function withoutRow(current: MatrixDraft, index: number): MatrixDraft {
  const { appearance } = current;
  const rowColorOverrides = Object.fromEntries(
    Object.entries(appearance.rowColorOverrides).flatMap(([key, color]) => {
      const nextIndex = indexAfterRemoval(Number(key.slice(4)), index);
      return nextIndex === null ? [] : [[`row-${nextIndex}`, color]];
    }),
  );
  return {
    ...current,
    ...(current.publicMeasurements && { publicMeasurements: current.publicMeasurements.filter(c => c.rowId !== current.rowIds?.[index]) }),
    ...(current.rowIds && { rowIds: current.rowIds.filter((_, idx) => idx !== index) }),
    spec: { ...current.spec, rows: current.spec.rows.filter((_, idx) => idx !== index) },
    appearance: {
      ...appearance, rowColorOverrides,
      ...(appearance.waterfallPair && { waterfallPair: [
        indexAfterRemoval(appearance.waterfallPair[0], index),
        indexAfterRemoval(appearance.waterfallPair[1], index),
      ] as const }),
      ...(appearance.baselineIndex !== undefined && {
        baselineIndex: indexAfterRemoval(appearance.baselineIndex, index),
      }),
      ...(appearance.radarRows && { radarRows: appearance.radarRows.flatMap(row => {
        const next = indexAfterRemoval(row, index);
        return next === null ? [] : [next];
      }) }),
      participation: Object.fromEntries(Object.entries(appearance.participation).flatMap(([metricIndex, rows]) => {
        if (rows === undefined) return [];
        const remaining = rows.flatMap(rowIndex => {
          const nextIndex = indexAfterRemoval(rowIndex, index);
          return nextIndex === null ? [] : [nextIndex];
        });
        return [[metricIndex, remaining]];
      })),
      protagonistIndex: indexAfterRemoval(appearance.protagonistIndex, index),
      comparisonIndex: indexAfterRemoval(appearance.comparisonIndex, index),
    },
  };
}

export function mergeMatrixRow(row: MetricRow, name: string | undefined, provider: string | undefined,
  edits: readonly (number | null | undefined)[]): MetricRow {
  if (edits.length !== row.values.length) throw new RangeError("模型分数与当前指标列数量不一致。");
  return {
    ...row,
    name: name ?? row.name,
    provider: provider ?? row.provider,
    group: provider !== undefined && provider !== row.provider ? provider : row.group,
    values: row.values.map((value, index) => edits[index] === undefined ? value : edits[index]),
  };
}
