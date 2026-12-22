import { writeIntervalMatrixWorkDocument } from "../matrix-interval-work";
import { readDocumentJson } from "../document-json";
import { requireIntervalProjection } from "../matrix-interval-transfer";
import { validId } from "../work-library";
import type { IntervalChartSpec } from "./chart-spec";
import { readChartDocument } from "./chart-document";
import { planEditableIntervalMatrixCopy } from "./interval-matrix-copy";

export const intervalGalleryOperationPrefix = "gallery-interval-";

export interface IntervalGallerySource {
  id: string;
  version: number;
  indices: readonly number[];
}

export function intervalSourceIndices(count: number, selection?: readonly number[]): number[] {
  if (!Number.isSafeInteger(count) || count < 1 || count > 100 || (selection !== undefined && !Array.isArray(selection))) {
    throw new TypeError("区间来源记录或框选无效。");
  }
  const indices = Array.from(selection ?? Array.from({ length: count }, (_, i) => i));
  if (!indices.length || new Set(indices).size !== indices.length ||
      indices.some(index => !Number.isSafeInteger(index) || index < 0 || index >= count)) {
    throw new TypeError("请选择有效且不重复的原图区间记录。");
  }
  return indices.sort((a, b) => a - b);
}

/** The request carries canonical original indices, not names or newly minted row IDs. */
export function readIntervalGallerySource(input: unknown): IntervalGallerySource {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length !== 3 ||
      !["id", "version", "indices"].every(key => Object.hasOwn(input, key))) throw new TypeError("区间副本缺少原图版本或框选。");
  const { id, version, indices } = input as Record<string, unknown>;
  if (!validId(id) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1 || !Array.isArray(indices)) {
    throw new TypeError("区间副本的原图版本或框选无效。");
  }
  const sorted = intervalSourceIndices(100, indices);
  if (!sorted.every((index, i) => index === indices[i])) throw new TypeError("区间框选必须按原图顺序提交。");
  return { id, version, indices: sorted };
}

export function intervalGalleryAxesInput(library: string, from: IntervalGallerySource): string {
  return JSON.stringify(["gallery-interval-axes-v1", library, from.id, from.version, from.indices]);
}

export function intervalGalleryWorkDocument(spec: IntervalChartSpec, from: IntervalGallerySource, axes: string): string {
  if (!/^[a-f0-9]{64}$/.test(axes)) throw new TypeError("区间副本行列标识无效。");
  return writeIntervalMatrixWorkDocument(planEditableIntervalMatrixCopy(spec, from.indices,
    (axis, index) => axis + "-" + axes + "-" + (index + 1)).payload);
}

export function intervalGalleryTargetInput(library: string, from: IntervalGallerySource, document: string): string {
  return JSON.stringify(["gallery-interval-copy-v1", library, from.id, from.version, from.indices, document]);
}

export function intervalGalleryTokens(digest: string | null): { id: string; operationId: string } {
  if (!digest || !/^[a-f0-9]{64}$/.test(digest)) throw new TypeError("无法给区间副本分配可核对的标识。");
  return { id: "work-" + digest, operationId: intervalGalleryOperationPrefix + digest };
}

/** The same saved-source gate is used by the preview, action and transaction. */
export function readStrictIntervalGallerySource(text: string): IntervalChartSpec {
  const { spec } = readChartDocument(text);
  if (spec.kind !== "interval") throw new TypeError("仅原生区间图可创建私有区间副本。");
  const raw = readDocumentJson(text);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("原区间图数据格式无效。");
  const { libraryAppearance: _appearance, ...saved } = raw;
  void _appearance; // This copy deliberately excludes Gallery appearance.
  requireIntervalProjection(saved, spec, "原区间图");

  // JSON.parse keeps the last spelling of a key. A protected copy must not
  // silently choose between two claims, including escape-equivalent keys.
  const objects: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") objects.push(new Set());
    else if (match[0] === "}") objects.pop();
    else if (match[1]) {
      const key: string = JSON.parse(match[0].slice(0, -match[1].length));
      const fields = objects.at(-1);
      if (fields?.has(key)) throw new TypeError("已保存的区间图含重复字段，未创建副本。");
      fields?.add(key);
    }
  }
  return spec;
}
