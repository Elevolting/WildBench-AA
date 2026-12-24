import { projectMatrixToGallery, type MatrixChartRequest } from "../../../../shared/charts/matrix-chart-projection";
import type { MatrixDraft } from "../../../../shared/matrix-document";

/** The Gallery group renderer draws a single increasing, linear value axis.
 * A successful raw serialization alone does not prove its marks honor the
 * source scale. Use this same boundary for preview and the actual action. */
export function projectMatrixGalleryTarget(draft: MatrixDraft, request: MatrixChartRequest) {
  const projected = projectMatrixToGallery(draft, request);
  if (request.kind !== "group") return projected;
  const axes = projected.spec.measures;
  if (axes.some(axis => !axis.unit || !axis.unit.trim())) {
    throw new TypeError("并列柱图必须至少选择两列明确登记的同单位指标；未登记不能当作相同。可改选「基准小多图」保留原值。");
  }
  if (axes.some(axis => axis.scale !== "linear" || axis.reversed)) {
    throw new TypeError("并列柱图只提供正向线性共轴，不能保真显示对数或反向轴。可改选「基准小多图」复制原数值，或导出矩阵 JSON 保留原轴设置。");
  }
  return projected;
}
