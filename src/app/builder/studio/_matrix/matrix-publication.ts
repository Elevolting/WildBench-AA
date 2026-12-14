import { matrixPublication } from "../../../../shared/matrix-scoring";
import { matrixToMarkdown } from "../../markdown-export";
import type { MatrixPresentation } from "../../matrix-presentation";
import type { MatrixDraft } from "../../matrix-store";

export { matrixPublication };

export function publishedMatrixMarkdown(draft: MatrixDraft, presentation: MatrixPresentation): string {
  const { previewSpec, publishedRows, displayAverage, weightedFormat } = matrixPublication(draft, presentation);
  const exported = { ...previewSpec, rows: publishedRows.map(item => item.row) };
  return matrixToMarkdown(exported, publishedRows, displayAverage || presentation.viewMode === "weighted-bar", weightedFormat);
}
