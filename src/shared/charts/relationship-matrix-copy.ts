import { sameDocumentValue } from "../document-json";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../matrix-document";
import { defaultMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { readChartSpec, type ChartMeasure, type ChartSpec, type PlotPoint, type XYChartSpec } from "./chart-spec";

type RelationshipSource = XYChartSpec & { kind: "scatter" | "frontier" };
type Identity = (axis: "row" | "column", originalIndex: number) => string;

const blockText = {
  samples: "样本数", order: "观测顺序", series: "超过矩阵上限的原系列名称", signedZero: "有符号的负零",
} as const;
type RelationshipBlock = keyof typeof blockText;

function isRelationship(source: ChartSpec): source is RelationshipSource {
  return source.kind === "scatter" || source.kind === "frontier";
}

function readRelationship(source: ChartSpec): RelationshipSource {
  if (!isRelationship(source) || source.seriesRole === "metric" || source.x.format === "date" || source.y.format === "date") {
    throw new TypeError("只支持关系散点或帕累托图的原始数值 X、Y。");
  }
  const canonical = readChartSpec(JSON.stringify(source));
  if (!isRelationship(canonical) || !sameDocumentValue(source, canonical)) {
    throw new TypeError("无法完整识别原图的坐标或来源字段，未创建副本。");
  }
  // Keep the input rather than the JSON projection, so an original -0 can
  // still be reported as unrepresentable instead of silently copying +0.
  return source;
}

function matrixMeasures(source: RelationshipSource): [ChartMeasure, ChartMeasure] {
  if (source.x.label !== source.y.label) return [{ ...source.x }, { ...source.y }];
  if (source.x.label.length > 56) throw new TypeError("同名轴标题过长，无法同时保留完整的 X、Y 标识。");
  return [{ ...source.x, label: "X · " + source.x.label }, { ...source.y, label: "Y · " + source.y.label }];
}

function blocks(point: PlotPoint): RelationshipBlock[] {
  const result: RelationshipBlock[] = [];
  if (point.samples !== undefined) result.push("samples");
  if (point.order !== undefined) result.push("order");
  if (point.series.length > 70) result.push("series");
  if (Object.is(point.x, -0) || Object.is(point.y, -0)) result.push("signedZero");
  return result;
}

type RelationshipRosterItem = Pick<PlotPoint, "name" | "provider" | "series" | "x" | "y"> & {
  sourceIndex: number;
  sourceObservation: number;
  unavailable: { field: RelationshipBlock; label: string }[];
};

/** Whole original roster for a later confirmation UI: never prefilter it.
 * Unavailable entries must remain visible with reasons, not disappear. */
export function editableRelationshipRoster(input: ChartSpec): RelationshipRosterItem[] {
  const source = readRelationship(input);
  matrixMeasures(source);
  return source.points.map((point, sourceIndex) => ({
    name: point.name, provider: point.provider, series: point.series, x: point.x, y: point.y,
    sourceIndex, sourceObservation: sourceIndex + 1,
    unavailable: blocks(point).map(field => ({ field, label: blockText[field] })),
  }));
}

/** Pure plan for a deliberately picked original-point subset. All selected
 * points must survive; never trim the selection, merge coincident points, or
 * replace a frontier point by a rendered dot. No persistence is enabled here. */
export function planEditableRelationshipMatrixCopy(input: ChartSpec, originalSelection: readonly number[], identity: Identity) {
  const source = readRelationship(input);
  const measures = matrixMeasures(source);
  if (!Array.isArray(originalSelection) || !originalSelection.length) {
    throw new TypeError("请明确选择至少一条原始坐标记录。");
  }
  if (originalSelection.length > 200) throw new RangeError("一次最多选择 200 条原始坐标记录。");
  const sourceIndices = Array.from(originalSelection);
  if (new Set(sourceIndices).size !== sourceIndices.length || sourceIndices.some(i =>
      !Number.isInteger(i) || i < 0 || i >= source.points.length)) {
    throw new TypeError("请选择有效且不重复的原始坐标记录。");
  }
  const rows = sourceIndices.map(index => {
    const point = source.points[index];
    const unavailable = blocks(point);
    if (unavailable.length) {
      throw new TypeError("所选来源记录 " + (index + 1) + " 含" +
        unavailable.map(field => blockText[field]).join("、") + "，不能无损复制；未创建副本。");
    }
    return { name: point.name, provider: point.provider, group: point.series, sourceObservation: index + 1,
      values: [point.x, point.y] };
  });
  // Assign identities only after proving the entire exact selection lossless.
  const rowIds = sourceIndices.map(i => identity("row", i));
  const columnIds = [identity("column", 0), identity("column", 1)];
  const ids = [...rowIds, ...columnIds];
  if (!ids.every(validId) || new Set(ids).size !== ids.length) throw new TypeError("无法为副本分配独立的稳定行列标识。");
  const { title, description, source: attribution, referenceUrl } = source;
  const draft: MatrixDraft = {
    presetId: "custom-saved", rowIds, columnIds, weights: [0, 0], sortByWeighted: false, completeOnly: false,
    appearance: defaultMatrixAppearance, artwork: { logos: [], entries: [] },
    presentation: { ...defaultMatrixPresentation("table"), showAverage: false, footerMode: "show", showObservationMetadata: true },
    spec: { kind: "matrix", title, description, source: attribution, referenceUrl, measures, rows },
  };
  const cold = readMatrixFile(serializeMatrixFile(draft));
  if (!sameDocumentValue(draft, cold)) throw new TypeError("现有矩阵格式无法无损保留所选坐标或来源。");
  return { draft: cold, sourceIndices, selectionCount: sourceIndices.length, excludedCount: source.points.length - sourceIndices.length };
}
