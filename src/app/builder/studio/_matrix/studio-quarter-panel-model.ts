import type { PublicQuarterProjection, QuarterSnapshot, QuarterSnapshotRow } from "../../../../shared/charts/quarter-snapshot";
import { formatExactValue } from "../../../../shared/charts/chart-spec";
import { numericText, parseDecimalNumber } from "../../../../shared/ranking-number";

export const quarterPageSize = 20;
export const quarterPanelFields = {
  value: "当前原值", samples: "当前样本数", order: "当前序号",
} as const;
export type QuarterPanelField = keyof typeof quarterPanelFields;
export type QuarterPanelEdit = Partial<Record<QuarterPanelField, string>>;
export type QuarterPanelEdits = ReadonlyMap<string, QuarterPanelEdit>;

export function quarterPanelPage<T>(rows: readonly T[], requested: number, size = quarterPageSize) {
  const total = rows.length, pages = Math.max(1, Math.ceil(total / size));
  const page = Number.isSafeInteger(requested) ? Math.max(0, Math.min(pages - 1, requested)) : 0;
  const start = page * size, end = Math.min(total, start + size);
  return { rows: rows.slice(start, end), total, pages, page, start, end };
}

export function quarterPanelInput(value: number | null): string { return value === null ? "" : String(value); }
export function quarterCoordinate(value: number): string { return formatExactValue(value, "date"); }
export function quarterNumber(value: number | null): string {
  return value === null ? "未登记" : Object.is(value, -0) ? "−0" : String(value);
}

export class QuarterPanelInputError extends TypeError {
  constructor(readonly rowId: string, readonly field: QuarterPanelField, message: string) { super(message); }
}

const fields = Object.keys(quarterPanelFields) as QuarterPanelField[];

function parseField(row: QuarterSnapshotRow, field: QuarterPanelField, raw: string): number | null {
  const text = numericText(raw);
  const optional = field !== "value";
  if (optional && text === "") return null;
  const value = parseDecimalNumber(text);
  if (value === null || Math.abs(value) > 1e15 || (value === 0 && text.startsWith("-")) ||
      (optional && !Number.isSafeInteger(value)) || (field === "samples" && value < 0)) {
    const limit = field === "value" ? "填写绝对值不超过 10¹⁵ 的有效数字，原值不能留空或填负零。" :
      field === "samples" ? "须为不超过 10¹⁵ 的非负整数；留空表示未登记，0 是有效值。" :
        "须为绝对值不超过 10¹⁵ 的整数；留空表示未登记，0 是有效值。";
    throw new QuarterPanelInputError(row.rowId, field, "原观测第 " + row.sourceOrdinal + " 条 · " + quarterPanelFields[field] + "：" + limit);
  }
  return value;
}

export function applyQuarterPanelEdits(snapshot: QuarterSnapshot, edits: QuarterPanelEdits): QuarterSnapshot {
  const known = new Set(snapshot.observations.map(row => row.rowId));
  for (const rowId of edits.keys()) if (!known.has(rowId)) {
    throw new QuarterPanelInputError(rowId, "value", "待编辑的稳定来源记录已变化，请重新读回。");
  }
  return { ...snapshot, observations: snapshot.observations.map(row => {
    const edit = edits.get(row.rowId);
    if (!edit) return row;
    const current = { ...row.current };
    for (const field of fields) {
      const raw = edit[field];
      if (raw === undefined) continue;
      const value = parseField(row, field, raw);
      if (field === "value") {
        if (value === null) throw new QuarterPanelInputError(row.rowId, field, "季度原值不能留空。");
        current.value = value;
      } else current[field] = value;
    }
    return fields.every(field => current[field] === row.current[field]) ? row : { ...row, current };
  }) };
}

/** Page only the visual. The downloaded aggregate JSON and private snapshot remain complete. */
export function quarterFigurePage(derived: PublicQuarterProjection, requestedQuarter: number, requestedSeries: number) {
  const quarters = quarterPanelPage(derived.quarters, requestedQuarter, 12);
  const series = quarterPanelPage(derived.series, requestedSeries, 8);
  return {
    key: quarters.page + ":" + series.page,
    quarters, series,
    rows: quarters.rows.map(row => ({
      ...row, values: row.values.slice(series.start, series.end),
      observationCounts: row.observationCounts.slice(series.start, series.end),
    })),
  };
}
export type QuarterFigurePage = ReturnType<typeof quarterFigurePage>;
