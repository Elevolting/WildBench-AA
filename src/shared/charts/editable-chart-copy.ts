import { defaultMatrixAppearance, prepareMatrixWrite, type MatrixDraft } from "../matrix-document";
import { readDocumentJson, sameDocumentValue } from "../document-json";
import { readChartDocument } from "./chart-document";
import { planEditableBaselineMatrixCopy } from "./baseline-matrix-copy";
import { planEditableCumulativeMatrixCopy } from "./cumulative-matrix-copy";
import { defaultMatrixPresentation } from "../matrix-presentation";
import { defaultMeasureWeights } from "../matrix-import";
import { validId } from "../work-library";
import { boxColumns } from "./box-columns";
import { planBoxMatrixCopy } from "./box-matrix-transfer";
import { readChartSpec, type ChartSpec, type MetricChartSpec, type XYChartSpec } from "./chart-spec";

const rawTableKinds: ReadonlySet<string> = new Set([
  "column", "category", "group", "matrix", "stack", "share", "multiples", "heatmap", "radar",
]);

export function isNativeStatCopySource(spec: ChartSpec): spec is MetricChartSpec & { kind: "baseline" | "cumulative" } {
  return spec.kind === "baseline" || spec.kind === "cumulative";
}

/** Legacy charts can still open as before. For these two fully preserved
 * copies check their stored data before normalization drops a source field.
 * The explicitly excluded libraryAppearance is not part of the data copy. */
export function readEditableCopySource(text: string): ChartSpec {
  const { spec } = readChartDocument(text);
  if (!isNativeStatCopySource(spec)) return spec;
  const raw = readDocumentJson(text);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("原图数据格式无效。");
  const { libraryAppearance: _appearance, ...saved } = raw;
  void _appearance;
  if (!sameDocumentValue<unknown>(saved, spec)) {
    throw new TypeError("此副本不能无损保留已保存的原图数据字段；原图未更改。");
  }
  const objects: Set<string>[] = [];
  // The JSON is already valid. Catch even escape-equivalent duplicate keys
  // that the ordinary JSON reader would otherwise collapse.
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") objects.push(new Set());
    else if (match[0] === "}") objects.pop();
    else if (match[1]) {
      const key: string = JSON.parse(match[0].slice(0, -match[1].length));
      const fields = objects.at(-1);
      if (fields?.has(key)) throw new TypeError("已保存的原图数据含重复字段，未创建副本。");
      fields?.add(key);
    }
  }
  return spec;
}

function copyableRawTable(spec: ChartSpec): spec is MetricChartSpec {
  return "measures" in spec && rawTableKinds.has(spec.kind);
}
function copyBlock(spec: ChartSpec): string {
  if (spec.kind === "band-line") return "区间带的上下界、中值和显式断点不能映成普通矩阵；请在图表库另存可编辑副本，原图未更改。";
  if (spec.kind === "area-bubble") return "面积气泡的独立 X、Y、面积和观测标识不能映成原值矩阵；请在图表库另存可编辑副本，原图未更改。";
  if (spec.kind === "bullet") return "子弹图保留逐项目标与命名区段，不能投影为普通矩阵；请在图表库另存可编辑副本，原图未更改。";
  if (spec.kind === "histogram") return "直方图含原观测标识和自定义分箱。矩阵不能保留这些信息；请在图表库另存可编辑副本，原图未更改。";
  if (spec.kind === "calibration") return "校准图的置信度、答题结果和分箱不能冒作评分列。原始观测可在图表库可视化编辑。";
  if (spec.kind === "step" && (spec.thresholdHistory || spec.seriesRole === "metric")) return "门槛派生或指标阶梯不等于原始模型观察，不能把生成点当矩阵原值。";
  if (spec.kind === "step" && spec.points.some(point => point.samples !== undefined || point.order !== undefined)) {
    return "阶梯原观测含样本数或观测顺序，直接快照会遗漏这些字段。未创建副本。";
  }
  if (spec.kind === "step" || spec.kind === "line" || spec.kind === "quarter") return "时序图使用日期和序列，需要先指定时间快照或汇总口径，不能把渲染点直接当矩阵模型行。";
  if ("points" in spec) return "当前图是坐标点关系，需要先指定行身份、坐标列及其单位，不能自动当成模型评分表。";
  if (spec.kind === "box" || spec.kind === "interval") return "区间图需要明确导出下界、主值、上界或样本列。当前没有安全的矩阵列映射。";
  if (spec.kind === "benchmark-editions" || spec.kind === "paired") return "图中包含多个版本或配对，须先明确版本、左右端与同一分母，不能自动合并。";
  return "当前图型没有可直接复制的原值指标表。请先明确行和原始指标列，原图未更改。";
}

function authoredSnapshotSource(spec: ChartSpec): spec is XYChartSpec {
  if ((spec.kind !== "line" && spec.kind !== "step") || spec.x.format !== "date" ||
      spec.y.format === "date" || spec.seriesRole === "metric") return false;
  return spec.kind === "line" || (!spec.thresholdHistory &&
    spec.points.every(point => point.samples === undefined && point.order === undefined));
}

/** Copy a deliberately selected instant, never interpolated or carried plot coordinates. */
export function timelineSnapshotTimes(spec: ChartSpec): number[] | undefined {
  if (!authoredSnapshotSource(spec)) return undefined;
  return [...new Set(spec.points
    .filter(({x}) => Number.isSafeInteger(x) && Math.abs(x) <= 8.64e15)
    .map(({x}) => x))].sort((a, b) => b - a);
}

export function lineSnapshotTimes(spec: ChartSpec): number[] | undefined {
  return spec.kind === "line" ? timelineSnapshotTimes(spec) : undefined;
}

function timelineSnapshotTable(spec: ChartSpec, at: number): MetricChartSpec {
  if (!authoredSnapshotSource(spec) || !timelineSnapshotTimes(spec)?.includes(at)) {
    throw new TypeError("请选择原图实际记录过的 UTC 时刻。");
  }
  const rows = new Map<string, MetricChartSpec["rows"][number]>();
  const measured = new Set<string>();
  for (const [index, point] of spec.points.entries()) {
    const key = JSON.stringify([point.name, point.provider, point.series]);
    const current: MetricChartSpec["rows"][number] = rows.get(key) ?? { name: point.name, provider: point.provider, group: point.series, values: [null] };
    if (point.x === at) {
      if (measured.has(key)) throw new TypeError("所选时刻同一系列有不止一条记录；请先在原图确认其口径，不会自动合并。");
      if (point.samples !== undefined || point.order !== undefined) {
        const fields = [point.samples !== undefined && "样本数", point.order !== undefined && "观测顺序"].filter(Boolean);
        throw new TypeError(`所选时刻的来源记录 ${index + 1} 含${fields.join("、")}，仅复制纵轴数值会遗漏这些字段。未创建副本。`);
      }
      current.values[0] = point.y;
      if (spec.kind === "step") current.sourceObservation = index + 1;
      measured.add(key);
    }
    if (point.series.length > 70) throw new TypeError("原图系列名称超出矩阵所能完整保留的长度；未复制。");
    rows.set(key, current);
  }
  if (rows.size > 200) throw new TypeError("原图超过 200 个参评系列，不能完整保留到一个矩阵。");
  const stamp = new Date(at).toISOString();
  const description = [spec.description, `原值快照（UTC）：${stamp}`].filter(Boolean).join("\n");
  if (description.length > 380) throw new TypeError("原图说明长度已接近上限，无法同时保存完整作者说明和 UTC 时刻。原图未更改。");
  const table = readChartSpec(JSON.stringify({
    kind: "matrix", title: spec.title, description, source: spec.source, referenceUrl: spec.referenceUrl,
    measures: [spec.y], rows: [...rows.values()],
  }));
  if (table.kind !== "matrix") throw new TypeError("无法构建可编辑快照。");
  return table;
}

/** Map only saved raw X/Y points. The derived frontier and viewport clipping are not observations. */
function rawXYObservationTable(spec: ChartSpec): MetricChartSpec {
  if ((spec.kind !== "scatter" && spec.kind !== "frontier") || spec.seriesRole === "metric" ||
      [spec.x, spec.y].some(axis => axis.format === "date")) {
    throw new TypeError("这里只能将关系散点或帕累托图的原始数值 X、Y 复制为原值列。");
  }
  if (spec.points.length > 200) throw new TypeError("原图超过 200 个观测点，不能完整保留到一个矩阵。");
  if (spec.points.some(point => Object.is(point.x,-0)||Object.is(point.y,-0))) {
    throw new TypeError("原始坐标含负零，普通原值表不能无损保留。");
  }
  if (spec.points.some(point => point.samples !== undefined || point.order !== undefined)) {
    throw new TypeError("原图还含样本数或观测顺序。仅复制 X、Y 会丢失这些字段，未创建副本。");
  }
  if (spec.points.some(point => point.series.length > 70)) {
    throw new TypeError("原图系列名称超出矩阵所能完整保留的长度；未复制。");
  }
  const sameLabel = spec.x.label === spec.y.label;
  if (sameLabel && spec.x.label.length > 56) throw new TypeError("同名轴标题过长，无法加上 X、Y 标识并完整保留标题。");
  const measures = sameLabel ? [
    { ...spec.x, label: "X · " + spec.x.label }, { ...spec.y, label: "Y · " + spec.y.label },
  ] : [spec.x, spec.y];
  const table = readChartSpec(JSON.stringify({
    kind: "matrix", title: spec.title, description: spec.description, source: spec.source, referenceUrl: spec.referenceUrl, measures,
    rows: spec.points.map((point, index) => ({
      name: point.name, provider: point.provider, group: point.series, sourceObservation: index + 1, values: [point.x, point.y],
    })),
  }));
  if (table.kind !== "matrix") throw new TypeError("无法构建可编辑原值表。");
  return table;
}

type CopyIdentity = (dimension: "row" | "column", sourceIndex: number) => string;

/** Project the currently selected measurements, not a chart's rendered heights.
 * The caller must obtain confirmation and create a different work; this has no I/O. */
export function editableChartCopy(
  source: ChartSpec,
  visibleSelection: readonly number[] | undefined,
  identity: CopyIdentity,
  at?: number,
): { draft: MatrixDraft; selectionCount: number; excludedCount: number; sourceIndices: number[] } {
  if (isNativeStatCopySource(source)) {
    if (at !== undefined) throw new TypeError("原图不是日期快照，未创建副本。");
    if (source.kind === "baseline") {
      const plan = planEditableBaselineMatrixCopy(source, visibleSelection, identity);
      prepareMatrixWrite(plan.draft);
      return plan;
    }
    const { draft, sourceIndices } = planEditableCumulativeMatrixCopy(source, visibleSelection, identity);
    prepareMatrixWrite(draft);
    return { draft, sourceIndices, selectionCount: sourceIndices.length, excludedCount: source.rows.length - sourceIndices.length };
  }
  const xy = (source.kind === "scatter" || source.kind === "frontier") && at === undefined;
  const boxColumnIds = source.kind === "box" && at === undefined
    ? boxColumns(source.whiskerPercentiles).map((_, i) => identity("column", i)) : undefined;
  const box = source.kind === "box" && boxColumnIds ? planBoxMatrixCopy(source, boxColumnIds) : undefined;
  const spec = xy ? rawXYObservationTable(source) :
    box ? box.table : at === undefined ? source : timelineSnapshotTable(source, at);
  if (!copyableRawTable(spec)) throw new TypeError(copyBlock(spec));
  const selection = visibleSelection ?? spec.selection ?? spec.rows.map((_, i) => i);
  if (new Set(selection).size !== selection.length ||
      !selection.every(i => Number.isInteger(i) && i >= 0 && i < spec.rows.length)) {
    throw new TypeError("图表行选择已失效，请刷新后再复制。");
  }
  const included = selection.filter(i => !spec.rows[i].hidden);
  if (included.length === 0) throw new TypeError("没有可复制的可见参评项。");
  const rowIds = included.map(i => identity("row", i));
  const columnIds = boxColumnIds ?? spec.measures.map((_, i) => identity("column", i));
  const ids = [...rowIds, ...columnIds];
  if (!ids.every(validId) || new Set(ids).size !== ids.length) {
    throw new TypeError("复制时无法分配独立的行列标识。");
  }
  const measures = spec.measures.map(measure => ({ ...measure }));
  const matrix: MetricChartSpec = {
    kind: "matrix",
    title: spec.title,
    description: spec.description,
    source: spec.source,
    referenceUrl: spec.referenceUrl,
    ...(spec.valuesEdited ? { valuesEdited: true } : {}),
    rows: included.map(i => {
      // A gallery presentation ID stays in the gallery work. The matrix
      // already owns fresh rowIds tied to the exact source revision and order.
      const { galleryRowId: _localIdentity, ...raw } = spec.rows[i];
      void _localIdentity;
      return { ...raw, values: [...raw.values] };
    }),
    measures,
  };
  const displayObservationMetadata = at !== undefined || matrix.rows.some(row => row.sourceObservation !== undefined);
  const draft: MatrixDraft = {
    presetId: "custom-saved",
    spec: matrix,
    rowIds,
    columnIds,
    ...(box?.separateSource ? { boxTransfer: box.transfer } : {}),
    weights: box || xy || at !== undefined ? measures.map(() => 0) : spec.weights === undefined ? defaultMeasureWeights(measures) : [...spec.weights],
    sortByWeighted: false,
    appearance: defaultMatrixAppearance,
    ...(displayObservationMetadata && { presentation: { ...defaultMatrixPresentation("table"),
      showAverage: false, footerMode: "show" as const, showObservationMetadata: true as const } }),
  };
  prepareMatrixWrite(draft);
  return { draft, selectionCount: included.length, excludedCount: spec.rows.length - included.length, sourceIndices: included };
}
