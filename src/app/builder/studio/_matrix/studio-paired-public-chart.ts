import { defaultChartAppearance, serializeChartDocument } from "../../../../shared/charts/chart-document";
import { projectProtectedPairedToGallery, readProtectedPairedMatrix } from "../../../../shared/charts/paired-matrix-copy";
import type { Item } from "../../../../shared/work-items";

/** Presentation only: this returns a bare chart, never the private provenance
 * of its matrix. The separate private download retains the exact work bytes.
 */
export function publicStudioPairedChart(library: string, item: Item) {
  if (item.body.kind !== "matrix" || item.body.id !== item.id) throw new TypeError("不能导出未核对的配对作品。");
  const payload = readProtectedPairedMatrix(item.body.document);
  const sides = payload.privateOrigin.sides;
  const { spec } = projectProtectedPairedToGallery(payload, { library, id: item.id, version: item.version },
    { left: sides.left.columnId, right: sides.right.columnId, rows: payload.draft.rowIds ?? [] });
  return { spec, appearance: defaultChartAppearance };
}

export function serializePublicStudioPairedChart(library: string, item: Item): string {
  return serializeChartDocument(publicStudioPairedChart(library, item));
}
