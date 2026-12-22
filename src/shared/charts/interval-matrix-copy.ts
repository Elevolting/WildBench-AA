import { defaultMatrixAppearance, readIntervalMatrixCodec, serializeIntervalMatrixCodec,
  type IntervalMatrixCodec } from "../matrix-document";
import { requireIntervalProjection } from "../matrix-interval-transfer";
import { defaultMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { readChartSpec, type ChartMeasure, type IntervalChartSpec } from "./chart-spec";

type IntervalIdentity = (dimension: "row" | "column", sourceIndex: number) => string;

export interface EditableIntervalMatrixPlan {
  payload: IntervalMatrixCodec;
  sourceIndices: number[];
}

/**
 * Project saved native interval records only. This is opt-in planning, not a
 * work-library writer: storing payload.draft alone drops the original ranks.
 */
export function planEditableIntervalMatrixCopy(source: IntervalChartSpec, selection: readonly number[] | undefined,
  identity: IntervalIdentity): EditableIntervalMatrixPlan {
  const native = readChartSpec(JSON.stringify(source));
  if (native.kind !== "interval" || native.measure.format === "date") {
    throw new TypeError("只有已保存的数值区间图才能完整复制为区间矩阵。");
  }
  // The native reader canonicalizes old documents. Never let a value or an
  // extra source claim disappear while building a protected draft.
  requireIntervalProjection(source, native, "原区间图");
  if (selection !== undefined && !Array.isArray(selection)) throw new TypeError("区间图的行选择已失效。");
  const selected = Array.from(selection ?? native.rows.map((_, index) => index));
  if (!selected.length || new Set(selected).size !== selected.length ||
      selected.some(index => !Number.isInteger(index) || index < 0 || index >= native.rows.length)) {
    throw new TypeError("请选择有效、不重复的区间来源记录。");
  }
  const picked = new Set(selected);
  const included = native.rows.flatMap((row, index) => picked.has(index) ? [{ row, index }] : []);
  const rowIds = included.map(({ index }) => identity("row", index));
  const columnIds = Array.from({ length: 4 }, (_, index) => identity("column", index));
  const identities = [...rowIds, ...columnIds];
  if (!identities.every(validId) || new Set(identities).size !== identities.length) {
    throw new TypeError("无法为区间副本分配独立的稳定行列标识。");
  }

  const { title, description, source: attribution, referenceUrl, measure } = native;
  // The authored name stays whole in sourceMeasure. Column labels are
  // replaceable display labels, not the basis for matching interval roles.
  const measures: ChartMeasure[] = [
    { ...measure, label: "区间下界", role: "uncertainty" }, { ...measure, label: "区间主值" },
    { ...measure, label: "区间上界", role: "uncertainty" },
    { label: "样本数", role: "sample-count", format: "number", scale: "linear", better: "higher", reversed: false },
  ];
  const payload: IntervalMatrixCodec = {
    draft: {
      presetId: "custom-saved", rowIds, columnIds, weights: [0, 0, 0, 0], sortByWeighted: false, completeOnly: false,
      appearance: defaultMatrixAppearance,
      presentation: { ...defaultMatrixPresentation("table"), showAverage: false, footerMode: "show", showObservationMetadata: true },
      artwork: { logos: [], entries: [] },
      spec: {
        kind: "matrix", title, description, source: attribution, referenceUrl, measures,
        rows: included.map(({ row, index }) => ({
          name: row.name, provider: row.provider, group: "区间记录", sourceObservation: index + 1,
          values: [row.low, row.value, row.high, row.samples],
        })),
      },
    },
    intervalTransfer: {
      sourceMeasure: { ...measure },
      columnIds: { low: columnIds[0], value: columnIds[1], high: columnIds[2], samples: columnIds[3] },
      rankRanges: included.map(({ row }, index) => ({ rowId: rowIds[index], text: row.rankRange })),
    },
  };
  return { payload: readIntervalMatrixCodec(serializeIntervalMatrixCodec(payload)), sourceIndices: included.map(({ index }) => index) };
}
