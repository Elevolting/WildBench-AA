import { sameDocumentValue } from "../document-json";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../matrix-document";
import { defaultMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { readChartSpec, type MetricChartSpec } from "./chart-spec";

type Identity = (dimension: "row" | "column", sourceIndex: number) => string;

function readBaseline(input: MetricChartSpec): MetricChartSpec & { kind: "baseline"; reference: NonNullable<MetricChartSpec["reference"]> } {
  const parsed = readChartSpec(JSON.stringify(input));
  if (parsed.kind !== "baseline" || !parsed.reference || parsed.measures.length !== 1 || parsed.measures[0].format === "date") {
    throw new TypeError("只支持保留单一数值轴及作者参考线的原值副本。");
  }
  if (!sameDocumentValue(input, parsed) || Object.is(input.reference?.value, -0) ||
      input.rows.some(row => row.values.some(value => Object.is(value, -0)))) {
    throw new TypeError("复制无法完整保留原参考线、原值或来源字段。");
  }
  return { ...parsed, kind: "baseline", reference: parsed.reference };
}

function chooseRows(source: MetricChartSpec, selection: readonly number[] | undefined) {
  const original = source.rows.map((_, index) => index).filter(index => !source.rows[index].hidden);
  if (selection !== undefined && !Array.isArray(selection)) throw new TypeError("请选择不重复的可见参考线原记录。");
  const chosen = Array.from(selection ?? original);
  const picked = new Set(chosen);
  if (!chosen.length || picked.size !== chosen.length || chosen.some(index => !Number.isInteger(index) || !original.includes(index))) {
    throw new TypeError("请选择不重复的可见参考线原记录。");
  }
  return original.filter(index => picked.has(index));
}

/** Preserve the actual authored denominator-independent reference, not a
 * synthetic model row or derived difference. Existing versioned Matrix v1
 * can carry the native baseline discriminant. This is a pure planner. */
export function planEditableBaselineMatrixCopy(input: MetricChartSpec, selection: readonly number[] | undefined, identity: Identity) {
  const source = readBaseline(input);
  const sourceIndices = chooseRows(source, selection);
  const rowIds = sourceIndices.map(index => identity("row", index)), columnIds = [identity("column", 0)];
  const ids = [...rowIds, ...columnIds];
  if (!ids.every(validId) || new Set(ids).size !== ids.length) throw new TypeError("无法分配独立稳定行列标识。");
  const spec: MetricChartSpec = { ...source, rows: sourceIndices.map(index => source.rows[index]) };
  const draft: MatrixDraft = {
    spec, rowIds, columnIds, presetId: "custom-saved", weights: [0], sortByWeighted: false, completeOnly: false,
    appearance: defaultMatrixAppearance, artwork: { logos: [], entries: [] },
    presentation: { ...defaultMatrixPresentation("table"), showAverage: false, footerMode: "show",
      ...(spec.rows.some(row => row.sourceObservation !== undefined) && { showObservationMetadata: true as const }) },
  };
  const reopened = readMatrixFile(serializeMatrixFile(draft));
  if (!sameDocumentValue(draft, reopened)) throw new TypeError("现有矩阵格式无法完整保留参考线。");
  return { draft: reopened, sourceIndices, selectionCount: sourceIndices.length, excludedCount: source.rows.length - sourceIndices.length };
}

/** Dedicated reverse projection. No inferred label or numeric baseline:
 * it must be present in a stored native baseline document. */
export function projectEditableBaselineToGallery(draft: MatrixDraft, rows: readonly string[], columns: readonly string[]) {
  const source = readBaseline(draft.spec);
  const { rowIds, columnIds } = draft;
  if (!rowIds || !columnIds || rowIds.length !== source.rows.length || columnIds.length !== 1 ||
      ![...rowIds, ...columnIds].every(validId) || new Set([...rowIds, ...columnIds]).size !== rowIds.length + columnIds.length ||
      columns.length !== 1 || columns[0] !== columnIds[0] || rows.length === 0 || new Set(rows).size !== rows.length ||
      rows.some(id => !rowIds.includes(id))) throw new TypeError("所选参考线行列未能按稳定标识核实。");
  const selectedRows = chooseRows(source, rows.map(id => rowIds.indexOf(id)));
  return readBaseline({ ...source, rows: selectedRows.map(index => source.rows[index]) });
}
