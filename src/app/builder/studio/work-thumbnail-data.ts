import { readChartDocument } from "../../../shared/charts/chart-document";
import { isProtectedChartWorkText } from "../../../shared/charts/chart-work-document";
import { readDocumentJson } from "../../../shared/document-json";
import { chartLabels, formatExactValue, isScoreMeasure } from "../../../shared/charts/chart-spec";
import { histogramCounts } from "../../../shared/charts/histogram";
import { apiPrefix } from "../../../shared/import-api";
import { readMatrixFile } from "../../../shared/matrix-document";
import { defaultMatrixPresentation } from "../../../shared/matrix-presentation";
import { compareMetric, withRankingDirection } from "../../../shared/ranking";
import { rankingThemes } from "../../../shared/ranking-presentation";
import { itemsRoute, readPortable } from "../../../shared/work-items";
import { object, validId, workRoute } from "../../../shared/work-library";
import { joinedHeaders, pinWorkVisit } from "../work-session-headers";
import { matrixPublication } from "./_matrix/matrix-publication";
import { projectWorkPortableEntry } from "./work-portable-export";

export interface ThumbnailTarget {
  library: string;
  kind: "ranking" | "matrix" | "chart";
  id: string;
  version: number;
}

interface Sample { name: string; value: number | null }

function sample(theme: string, label: string, rows: Sample[]) {
  const colors = rankingThemes.find(item => item.id === theme) ?? rankingThemes[0];
  // Keep zero on the same axis for all rows, even with mixed signs or a constant series.
  const scale = Math.max(...rows.map(row => Math.abs(row.value ?? 0))) || 1;
  const units = rows.map(row => (row.value ?? 0) / scale);
  const low = Math.min(0, ...units);
  const high = Math.max(0, ...units);
  const span = high - low || 1;
  const zero = high === low ? 0.5 : -low / span;
  return { colors, label, zero, rows: rows.map(({ name, value }, index) => {
    if (value !== null && !Number.isFinite(value)) throw new TypeError();
    return { name, value, position: zero + units[index] / span };
  }) };
}

// This is a labelled data excerpt, not a raster export. Never materialize artwork,
// source links or arbitrary CSS from a saved document in the thumbnail.
export function thumbnailData(target: ThumbnailTarget, text: string) {
  const { id, version, body } = readPortable(text);
  if (id !== target.id || version !== target.version) throw new TypeError();
  if ("dataset" in body) {
    if (target.kind !== "ranking") throw new TypeError();
    const dataset = withRankingDirection(body.dataset);
    const models = dataset.models.filter(model => !model.hidden);
    if (dataset.displayOrder !== "manual") {
      models.sort((a, b) => compareMetric(a.score, b.score, dataset.sortDirection ?? "desc"));
    }
    return sample(body.studioPresentation?.theme ?? "aa", dataset.metric,
      models.slice(0, 4).map(({ name, score }) => ({ name, value: score })));
  }
  if (body.kind !== target.kind) throw new TypeError();
  if (body.kind === "matrix") {
    const draft = readMatrixFile(body.document);
    const presentation = draft.presentation ?? defaultMatrixPresentation("table");
    const { publishedRows } = matrixPublication(draft, presentation);
    return sample(presentation.theme, "矩阵 · 加权综合分",
      publishedRows.slice(0, 4).map(({ row, weightedScore }) => ({ name: row.name, value: weightedScore })));
  }
  const { spec, appearance } = readChartDocument(body.document);
  const kind = chartLabels[spec.kind] + " · ";
  if ("points" in spec) return sample(appearance.theme, kind + spec.y.label,
    spec.points.slice(0, 4).map(({ name, y }) => ({ name, value: y })));
  if (spec.kind === "box") return sample(appearance.theme, kind + "中位数",
    spec.rows.slice(0, 4).map(({ name, median }) => ({ name, value: median })));
  if (spec.kind === "interval") return sample(appearance.theme, kind + spec.measure.label,
    spec.rows.slice(0, 4).map(({ name, value }) => ({ name, value })));
  if (spec.kind === "band-line") return sample(appearance.theme, kind + "中线 · " + spec.measure.label + (spec.measure.unit ? "（" + spec.measure.unit + "）" : ""),
    spec.rows.slice(0, 4).map(({ name, value }) => ({ name, value })));
  if (spec.kind === "area-bubble") return sample(appearance.theme, kind + "面积量 · " + spec.measure.label + (spec.measure.unit ? "（" + spec.measure.unit + "）" : ""),
    spec.rows.slice(0, 4).map(({ name, area }) => ({ name, value: area })));
  if (spec.kind === "bullet") return sample(appearance.theme, kind + "实际值 · " + spec.measure.label + (spec.measure.unit ? "（" + spec.measure.unit + "）" : ""),
    spec.rows.slice(0, 4).map(({ name, actual }) => ({ name, value: actual })));
  if (spec.kind === "histogram") {
    const { bins } = histogramCounts(spec.edges, spec.rows.map(row => row.value));
    if (spec.measure.reversed) bins.reverse();
    const format = (value: number) => formatExactValue(value, spec.measure.format);
    return sample(appearance.theme, kind + "分箱频数", bins.slice(0, 4).map(bin => ({
      name: "[" + format(bin.low) + ", " + format(bin.high) + (bin.closedRight ? "]" : ")"), value: bin.count,
    })));
  }
  const index = spec.measures.findIndex(measure => appearance.metricLabel !== undefined
    ? measure.label === appearance.metricLabel : isScoreMeasure(measure));
  if (index < 0) return sample(appearance.theme, chartLabels[spec.kind], []);
  const visible = spec.selection?.map(i => spec.rows[i]) ?? spec.rows;
  return sample(appearance.theme, kind + spec.measures[index].label,
    visible.filter(row => !row.hidden).slice(0, 4).map(row => ({ name: row.name, value: row.values[index] ?? null })));
}

export type ThumbnailData = ReturnType<typeof thumbnailData>;

// Only the verified, joined GET is allowed to see the protected work wrapper.
function joinedThumbnailText(target: ThumbnailTarget, text: string) {
  if (target.kind !== "chart") return text;
  const value = readDocumentJson(text);
  if (!object(value) || !object(value.body) || value.body.kind !== "chart" ||
      !isProtectedChartWorkText(value.body.document)) return text;
  if (value.id !== target.id || value.body.id !== target.id || value.version !== target.version ||
      "dataset" in value.body) throw new TypeError();
  const { entry, visualOnly } = projectWorkPortableEntry({ id: target.id, version: target.version,
    body: { id: target.id, kind: "chart", document: value.body.document } });
  if (!visualOnly) throw new TypeError();
  return JSON.stringify(entry);
}

export class RestrictedThumbnail extends Error {}

export async function readThumbnail(target: ThumbnailTarget, signal: AbortSignal, get = fetch): Promise<ThumbnailData> {
  if (!validId(target.id) || !validId(target.library) ||
      !Number.isSafeInteger(target.version) || target.version < 1) throw new TypeError();
  const path = apiPrefix + (target.kind === "ranking" ? workRoute : itemsRoute) + "/" + target.id;
  const visit = pinWorkVisit(target.library);
  function check() {
    signal.throwIfAborted();
    visit();
    return joinedHeaders();
  }
  async function read(url: string) {
    const result = await get(url, { method: "GET", signal, cache: "no-store", redirect: "error",
      headers: { ...check(), "X-WildBench-Thumbnail": "1" } });
    if (result.status === 403 && url === path && target.kind !== "ranking") {
      const refusal = readDocumentJson(await result.text());
      check();
      if (object(refusal) && typeof refusal.error === "string" && /^PRIVATE_[A-Z_]+_(WORK|CHART)_REQUIRED$/.test(refusal.error)) {
        throw new RestrictedThumbnail("受保护作品不显示原值缩略图。请从作品目录打开对应的专用视图。");
      }
    }
    if (!result.ok) throw new TypeError(`读取作品缩略图失败（HTTP ${result.status}）。`);
    const text = await result.text();
    check();
    return text;
  }
  // GET /:id alone may return a recycled item. Recheck the active catalog after
  // receiving the body; metadata-only edits need not invalidate the content.
  const data = thumbnailData(target, joinedThumbnailText(target, await read(path)));
  const head = JSON.parse(await read(path + "/metadata"));
  check();
  if (head?.id !== target.id || head.kind !== target.kind || head.version !== target.version ||
      head.trashed === true) throw new TypeError();
  return data;
}
