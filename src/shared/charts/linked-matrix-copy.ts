import { readDocumentJson, sameDocumentValue } from "../document-json";
import { readMatrixFile, serializeMatrixFile, defaultMatrixAppearance, type MatrixDraft } from "../matrix-document";
import { requireIntervalProjection } from "../matrix-interval-transfer";
import { defaultMatrixPresentation } from "../matrix-presentation";
import { object, validId } from "../work-library";
import { readChartDocument } from "./chart-document";
import { readChartSpec, type ChartMeasure, type PlotPoint, type XYChartSpec } from "./chart-spec";

const roles = ["x", "y", "samples", "order"] as const;
type LinkedRole = typeof roles[number];
type Identity = (dimension: "row" | "column", originalIndex: number) => string;

type PointBinding = Pick<PlotPoint, "name" | "provider" | "series"> & { rowId: string; sourceObservation: number };

/** The sidecar is essential for native Gallery reconstruction. Do not
 * download/save draft alone as a linked work; no persistent format is open. */
export interface LinkedMatrixCandidate {
  draft: MatrixDraft;
  linkage: {
    x: ChartMeasure;
    y: ChartMeasure;
    seriesRole?: "model" | "metric";
    columns: Record<LinkedRole, string>;
    rows: PointBinding[];
  };
}

function readOriginal(raw: string) {
  const input = readDocumentJson(raw);
  if (!object(input)) throw new TypeError("原档位连线格式无效。");
  const levels: Set<string>[] = [];
  for (const match of raw.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") levels.push(new Set());
    else if (match[0] === "}") levels.pop();
    else if (match[1]) {
      const key: string = JSON.parse(match[0].slice(0, -match[1].length));
      const level = levels.at(-1);
      if (level?.has(key)) throw new TypeError("原档位连线含重复字段。");
      level?.add(key);
    }
  }
  const { spec, appearance } = readChartDocument(raw);
  if (spec.kind !== "linked" || spec.x.format === "date" || spec.y.format === "date") {
    throw new TypeError("只支持双数值轴的原生档位连线。");
  }
  const { libraryAppearance, ...data } = input;
  try {
    requireIntervalProjection(data, spec, "连线原图");
    if (libraryAppearance !== undefined) requireIntervalProjection(libraryAppearance, appearance, "连线外观");
  } catch (cause) { throw new TypeError("原档位连线含无法无损识别的字段。", { cause }); }
  return spec;
}

function roleMeasures(x: ChartMeasure, y: ChartMeasure): Record<LinkedRole, ChartMeasure> {
  const auxiliary = { format: "number", better: "higher", scale: "linear", reversed: false } as const;
  return { x: { ...x, label: "横轴 X" }, y: { ...y, label: "纵轴 Y" },
    samples: { ...auxiliary, label: "样本数", role: "sample-count" },
    order: { ...auxiliary, label: "连线顺序", role: "uncertainty" } };
}

/** Pure round trip for an explicit subset of complete connected series.
 * Partial series would reconnect points which were not neighbors. */
export function planEditableLinkedMatrixCopy(raw: string, selection: readonly number[], identity: Identity): LinkedMatrixCandidate {
  const original = readOriginal(raw);
  if (!Array.isArray(selection) || !selection.length || selection.length > 200 ||
      new Set(selection).size !== selection.length ||
      Array.from(selection).some(i => !Number.isInteger(i) || i < 0 || i >= original.points.length)) {
    throw new TypeError("请明确选择 1 至 200 条不重复的原始档位。");
  }
  const wanted = new Set(selection);
  const names = new Set(selection.map(i => original.points[i].series));
  if (original.points.some((point, i) => names.has(point.series) && !wanted.has(i))) {
    throw new TypeError("须选择完整连线系列；删去中间档位会改变连接，未创建副本。");
  }
  const picked = original.points.flatMap((point, i) => wanted.has(i) ? [{ point, i }] : []);
  if (picked.some(({ point }) => point.series.length > 70 || [point.x, point.y, point.samples, point.order].some(n => Object.is(n, -0)))) {
    throw new TypeError("原系列名或负零无法无损写入矩阵。");
  }
  const rowIds = picked.map(({ i }) => identity("row", i));
  const columnIds = roles.map((_, i) => identity("column", i));
  if (![...rowIds, ...columnIds].every(validId) ||
      new Set([...rowIds, ...columnIds]).size !== rowIds.length + columnIds.length) throw new TypeError("连线副本需要唯一的稳定行列标识。");
  const { title, description, source, referenceUrl, x, y, seriesRole } = original;
  const measures = roleMeasures(x, y);
  const draft: MatrixDraft = {
    presetId: "custom-saved", rowIds, columnIds, weights: [0, 0, 0, 0], sortByWeighted: false, completeOnly: false,
    appearance: defaultMatrixAppearance, artwork: { logos: [], entries: [] },
    presentation: { ...defaultMatrixPresentation("table"), showAverage: false, footerMode: "show", showObservationMetadata: true },
    spec: { kind: "matrix", title, description, source, referenceUrl, measures: roles.map(role => measures[role]),
      rows: picked.map(({ point, i }) => ({ name: point.name, provider: point.provider, group: point.series, sourceObservation: i + 1,
        values: [point.x, point.y, point.samples ?? null, point.order ?? null] })) },
  };
  const result: LinkedMatrixCandidate = {
    draft: readMatrixFile(serializeMatrixFile(draft)),
    linkage: { x: { ...x }, y: { ...y }, ...(seriesRole && { seriesRole }),
      columns: { x: columnIds[0], y: columnIds[1], samples: columnIds[2], order: columnIds[3] },
      rows: picked.map(({ point, i }, index) => ({ rowId: rowIds[index], sourceObservation: i + 1,
        name: point.name, provider: point.provider, series: point.series })),
    },
  };
  if (!sameDocumentValue(reconstructLinkedMatrixCandidate(result), { ...original, points: picked.map(({ point }) => point) })) {
    throw new TypeError("矩阵往返不能完整保留档位原值及连接。");
  }
  return result;
}

/** Frozen stable role bindings, not labels or current row/column order, drive
 * reconstruction. Absent order means original input order, never sort by X. */
export function reconstructLinkedMatrixCandidate({ draft, linkage }: LinkedMatrixCandidate): XYChartSpec {
  const { rowIds, columnIds, spec } = draft;
  if (draft.boxTransfer || draft.intervalTransfer || draft.publicMeasurements || spec.kind !== "matrix" ||
      draft.weights.some(weight => weight !== 0) || draft.sortByWeighted || !rowIds || !columnIds ||
      columnIds.length !== roles.length || spec.measures.length !== roles.length || spec.rows.length !== rowIds.length ||
      rowIds.length !== linkage.rows.length || ![...rowIds, ...columnIds].every(validId) ||
      new Set([...rowIds, ...columnIds]).size !== rowIds.length + columnIds.length) {
    throw new TypeError("连线矩阵缺少无加权原值结构或稳定身份。");
  }
  const measures = roleMeasures(linkage.x, linkage.y);
  const positions = roles.map(role => columnIds.indexOf(linkage.columns[role]));
  if (new Set(positions).size !== roles.length ||
      positions.some((index, i) => index === -1 || !sameDocumentValue(spec.measures[index], measures[roles[i]]))) {
    throw new TypeError("档位的原始列角色与指标不一致。");
  }
  const bound = new Map(linkage.rows.map(row => [row.rowId, row]));
  const observations = new Set<number>();
  const points = spec.rows.map((row, i) => {
    const b = bound.get(rowIds[i]);
    if (row.hidden || !b || b.sourceObservation !== row.sourceObservation || !Number.isInteger(b.sourceObservation) ||
        b.sourceObservation < 1 || b.sourceObservation > 500 || observations.has(b.sourceObservation) ||
        b.name !== row.name || b.provider !== row.provider || b.series !== row.group) {
      throw new TypeError("原始档位身份或位置无法核对。");
    }
    observations.add(b.sourceObservation);
    const [x, y, samples, order] = positions.map(index => row.values[index]);
    if (typeof x !== "number" || typeof y !== "number" ||
        [x, y, samples, order].some(value => value !== null && (!Number.isFinite(value) || Object.is(value, -0)))) {
      throw new TypeError("原生档位坐标必须是有限数值，不可补零或丢失负零。");
    }
    return { observation: b.sourceObservation, value: { name: row.name, provider: row.provider, series: row.group, x, y,
      ...(samples === null ? {} : { samples }), ...(order === null ? {} : { order }) } };
  }).sort((a, b) => a.observation - b.observation).map(item => item.value);
  const { title, description, source, referenceUrl } = spec;
  const native = { kind: "linked", title, description, source, referenceUrl,
    x: linkage.x, y: linkage.y, seriesRole: linkage.seriesRole, points };
  const output = readChartSpec(JSON.stringify(native));
  if (output.kind !== "linked" || output.x.format === "date" || output.y.format === "date") {
    throw new TypeError("无法恢复原生数值档位连线。");
  }
  requireIntervalProjection(native, output, "档位连线");
  return output;
}
