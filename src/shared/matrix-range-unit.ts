import { convertTimeDraftValues, migrateTimeColumnLayout, readMatrixUnitLabels } from "./matrix-column-unit";
import type { CellId } from "./matrix-cell-appearance";
import type { MatrixDraft } from "./matrix-document";

export function wholeMatrixRangeUnitColumns(draft: MatrixDraft, cells: readonly CellId[]): string[] {
  if (draft.spec.kind !== "matrix" || draft.boxTransfer || draft.intervalTransfer) {
    throw new TypeError("只可换算普通原值矩阵；专用作品须保留原单位。");
  }
  const rows = draft.rowIds ?? [], columns = draft.columnIds ?? [];
  const rowSet = new Set(rows), columnSet = new Set(columns);
  if (!cells.length || !rows.length || rows.length !== draft.spec.rows.length ||
      columns.length !== draft.spec.measures.length || rowSet.size !== rows.length || columnSet.size !== columns.length) {
    throw new TypeError("需有明确且稳定的原始行列。");
  }
  const picked = new Map<string, Set<string>>();
  for (const {row, column} of cells) {
    if (!rowSet.has(row) || !columnSet.has(column)) throw new TypeError("原行列已变化，请重新框选。");
    const covered = picked.get(column) ?? new Set<string>();
    covered.add(row);
    picked.set(column, covered);
  }
  if ([...picked.values()].some(covered => covered.size !== rows.length)) {
    throw new TypeError("换算必须覆盖每个所选指标的全部原始行（含隐藏行）；不会给部分数值换单位。");
  }
  return columns.filter(column => picked.has(column));
}

export function planMatrixRangeTimeConversion(draft: MatrixDraft, cells: readonly CellId[], target: string) {
  const selected = new Set(wholeMatrixRangeUnitColumns(draft, cells));
  const names = {...draft.appearance.columnUnitLabels};
  let presentation = draft.presentation;
  const plans = draft.columnIds!.flatMap((id, index) => {
    if (!selected.has(id)) return [];
    const before = draft.spec.measures[index];
    try {
      if (before.scale !== "linear" || before.format !== "number" ||
          (before.role !== undefined && before.role !== "score") || before.comparisonGroup || before.componentOf) {
        throw new TypeError("仅换算独立的线性时间数值列；关联口径和统计列保留原定义。");
      }
      if (/[（(][^）)]{1,15}(?:）|\))$/u.test(before.label) ||
          (names[id] && names[id] !== "整列已换算")) {
        throw new TypeError("列名或展示注记可能含原单位；先核对并自行修改，系统不会改写作者原话。");
      }
      const previous = draft.spec.rows.map(row => row.values[index]);
      const conversion = convertTimeDraftValues(previous, before.unit, target);
      const measure = {...before, unit: conversion.to};
      presentation = migrateTimeColumnLayout(presentation, id, before, measure);
      names[id] = "整列已换算";
      return [{id, index, label: before.label, measure, previous, ...conversion}];
    } catch (issue) {
      throw new TypeError("第 " + (index + 1) + " 列 · " + before.label + "：" +
        (issue instanceof Error ? issue.message : String(issue)), {cause: issue});
    }
  });
  const byIndex = new Map(plans.map(plan => [plan.index, plan]));
  const next: MatrixDraft = {
    ...draft,
    spec: {
      ...draft.spec,
      measures: draft.spec.measures.map((measure, index) => byIndex.get(index)?.measure ?? measure),
      rows: draft.spec.rows.map((row, index) => ({...row, values: row.values.map((value, col) => {
        const plan = byIndex.get(col);
        return plan ? plan.values[index] : value;
      })})),
    },
    appearance: {...draft.appearance, columnUnitLabels: readMatrixUnitLabels(names)},
    presentation,
    ...(draft.publicMeasurements && {publicMeasurements: draft.publicMeasurements.map(entry =>
      selected.has(entry.columnId) ? {...entry, handEdited: true} : entry)}),
  };
  return {next, plans};
}
