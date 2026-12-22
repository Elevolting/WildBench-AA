import type { Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { readChartDocument } from "../../../shared/charts/chart-document";
import { pairedAxisCompatibility } from "../../../shared/charts/paired-axis-compatibility";
import { planProtectedPairedMatrix } from "../../../shared/charts/paired-matrix-copy";

export function pairedGalleryCopyPreview(library: string, item: Item) {
  if (!validId(library) || !validId(item.id) || item.body.id !== item.id || item.body.kind !== "chart" ||
      !Number.isSafeInteger(item.version) || item.version < 1) throw new TypeError("须先打开已加入工作库的原配对图。");
  const { spec } = readChartDocument(item.body.document);
  if (spec.kind !== "paired") throw new TypeError("只有原生配对图使用此入口。");
  const compatibility = pairedAxisCompatibility(spec.measures);
  const [left, right] = spec.measures;
  const rows = spec.rows.map((row, index) => ({ ...row, index }));
  const indices = rows.filter(row => !row.hidden).map(row => row.index);
  let blocked = "";
  if (compatibility === "different-units") blocked = "左右端登记单位不同，只可查看并列原值。不能创建无损配对副本。";
  else if (compatibility === "legacy-unregistered" || compatibility === "unverified-unit") {
    blocked = "左右端须都明确登记同一单位。旧图仍可查看，但不猜测单位或共同口径。";
  } else if (compatibility !== "shared" || !left.comparisonGroup || left.comparisonGroup !== right.comparisonGroup) {
    blocked = "须明确登记相同的比较口径、数值格式、线性尺度和左右轴方向。";
  } else if (!indices.length) blocked = "没有可选择的可见原配对记录。";
  else {
    try {
      // The existing pure planner checks raw fields, appearance, and original axes.
      planProtectedPairedMatrix(item.body.document, { library, id: item.id, version: item.version },
        indices, (kind, index) => kind + "-paired-preview-" + index);
    } catch (error) {
      blocked = error instanceof Error ? error.message : "不能完整保留原配对作品。";
    }
  }
  return { title: spec.title, left, right, rows, blocked };
}

export type PairedGalleryCopyPreview = ReturnType<typeof pairedGalleryCopyPreview>;

export function pairedGalleryOriginalIndices(preview: PairedGalleryCopyPreview, picks: ReadonlySet<number>): number[] {
  if (preview.blocked || !picks.size) return [];
  const selected = preview.rows.flatMap(row => !row.hidden && picks.has(row.index) ? [row.index] : []);
  if (selected.length !== picks.size) throw new TypeError("选择包含不可用的原配对记录，请重新框选。");
  return selected; // Click order never changes the original row order.
}

export function isExactPairedGallerySource(live: Item | undefined, frozen: Item): boolean {
  return !!live && live.id === frozen.id && live.version === frozen.version &&
    live.body.id === frozen.body.id && live.body.kind === "chart" && frozen.body.kind === "chart" &&
    live.body.document === frozen.body.document;
}
