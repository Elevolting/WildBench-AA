import { sameDocumentValue } from "../document-json";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../matrix-document";
import { defaultMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { readChartSpec, type MetricChartSpec } from "./chart-spec";

type Identity = (dimension: "row" | "column", sourceIndex: number) => string;

export interface EditableCumulativeMatrixPlan {
  draft: MatrixDraft;
  sourceIndices: number[];
  visibleSourceRows: number;
  selectedMeasuredRows: number;
}

/** An editable roster of the selected ECDF observations, not measured percentages.
 * Keep the stored cumulative kind; a bare matrix kind would erase that meaning.
 * Planning only: this does not enable an ordinary save or publishing path. */
export function planEditableCumulativeMatrixCopy(input: MetricChartSpec, selection: readonly number[] | undefined,
  identity: Identity): EditableCumulativeMatrixPlan {
  const source = readChartSpec(JSON.stringify(input));
  if (source.kind !== "cumulative" || source.measures[0].format === "date") {
    throw new TypeError("只支持复制数值累计分布的原始观测。");
  }
  if (!sameDocumentValue(input, source) || input.rows.some(row => row.values.some(value => Object.is(value, -0)))) {
    throw new TypeError("复制无法无损保留原累计分布的观测或字段。");
  }
  const visible = (source.selection ?? source.rows.map((_, index) => index)).filter(index => !source.rows[index].hidden);
  if (selection !== undefined && !Array.isArray(selection)) throw new TypeError("累计分布的行选择已失效。");
  const selected = Array.from(selection ?? visible);
  const picked = new Set(selected);
  const visibleIds = new Set(visible);
  if (!selected.length || picked.size !== selected.length || selected.some(index => !Number.isInteger(index) || !visibleIds.has(index))) {
    throw new TypeError("请选择不重复的可见累计分布观测。");
  }
  // The source's saved selection can itself be ordered. Click order does not redefine it.
  const sourceIndices = visible.filter(index => picked.has(index));
  const rowIds = sourceIndices.map(index => identity("row", index));
  const columnIds = [identity("column", 0)];
  const ids = [...rowIds, ...columnIds];
  if (!ids.every(validId) || new Set(ids).size !== ids.length) throw new TypeError("累计分布副本缺少独立的稳定行列标识。");

  const { selection: _sourceSelection, ...sourceSpec } = source;
  void _sourceSelection;
  const rows = sourceIndices.map(index => source.rows[index]);
  const draft: MatrixDraft = {
    presetId: "custom-saved", spec: { ...sourceSpec, rows }, rowIds, columnIds,
    weights: [0], sortByWeighted: false, completeOnly: false, appearance: defaultMatrixAppearance,
    presentation: { ...defaultMatrixPresentation("table"), showAverage: false, footerMode: "show" },
    artwork: { logos: [], entries: [] },
  };
  // Verify that the existing versioned matrix codec preserves the source semantics
  // before offering the candidate to any caller. No new format is implied.
  const roundtrip = readMatrixFile(serializeMatrixFile(draft));
  if (!sameDocumentValue(draft, roundtrip)) throw new TypeError("现有作品格式无法无损保留累计分布。");
  return { draft: roundtrip, sourceIndices, visibleSourceRows: visible.length, selectedMeasuredRows: rows.filter(row => row.values[0] !== null).length };
}


/** Native reverse only: a selected original-value roster keeps the ECDF
 * kind and computes its own denominator. Never project values as percentages. */
export function projectEditableCumulativeToGallery(draft: MatrixDraft, rows: readonly string[], columns: readonly string[]) {
  const { rowIds, columnIds } = draft;
  if (!rowIds || !columnIds || rowIds.length !== draft.spec.rows.length || columnIds.length !== 1 ||
      ![...rowIds, ...columnIds].every(validId) || new Set([...rowIds, ...columnIds]).size !== rowIds.length + columnIds.length ||
      columns.length !== 1 || columns[0] !== columnIds[0] || rows.length === 0 || new Set(rows).size !== rows.length ||
      rows.some(id => !rowIds.includes(id))) throw new TypeError("所选累计分布行列未能按稳定标识核实。");
  return planEditableCumulativeMatrixCopy(draft.spec, rows.map(id => rowIds.indexOf(id)),
    (dimension, index) => dimension + "-cumulative-projection-" + index).draft.spec;
}
