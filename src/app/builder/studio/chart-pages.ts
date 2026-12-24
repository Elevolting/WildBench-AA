import { renderPagedChartPng, selectedPngQuality } from "../chart-library/export-chart-png";
import { checkPageRows, downloadPngPages, type PngPages } from "./paged-png";

const pageRows = 12;
const matrixRows = "table[aria-label='Studio 原生矩阵数值表'] > tbody > tr[data-matrix-output-row]";
type Verify = () => Promise<void>;
type Paper = { explicitInkWidth?: number; sortByWeighted: boolean };

type Sheet = {
  selector: string;
  attribute: "data-generation-row" | "data-matrix-output-row";
  ids: readonly string[];
  order: string;
  unit: "项" | "行";
  filename: string;
  prepare?: (clone: HTMLElement, client: HTMLElement) => void;
};

async function exportSheet(card: HTMLElement, background: string | undefined, sheet: Sheet, verify: Verify | undefined) {
  const { ids, selector, attribute } = sheet;
  checkPageRows(ids);
  const quality = selectedPngQuality();
  await card.ownerDocument.fonts.ready;
  const dimensions = () => [card.offsetWidth, card.querySelector<HTMLElement>("#studio-score-plot")?.clientWidth,
    card.ownerDocument.defaultView?.innerWidth].join(":");
  const originalSize = dimensions();
  function checkedRows(element: HTMLElement) {
    const rows = [...element.querySelectorAll<HTMLElement>(selector)];
    if (rows.length !== ids.length || rows.some((row, i) => row.getAttribute(attribute) !== ids[i])) {
      throw new Error("当前图形的名单或顺序已变化，请核对后再导出分页。");
    }
    return rows;
  }
  async function check() {
    await verify?.();
    if (!card.isConnected || dimensions() !== originalSize) throw new Error("画布尺寸已变化，请重新导出分页。");
    checkedRows(card);
  }
  const groups = Array.from({ length: Math.ceil(ids.length / pageRows) }, (_, index) =>
    ({ start: index * pageRows, end: Math.min(ids.length, (index + 1) * pageRows) }));
  const render: PngPages["render"] = ({ start, end }, index) =>
    renderPagedChartPng(card, background, quality, clone => {
      // Keep the full sheet's ranks, labels and scales and drop only out-of-page rows.
      checkedRows(clone).forEach((row, i) => {
        if (i < start || i >= end) row.remove();
        else row.removeAttribute(attribute);
      });
      clone.dataset.frameRatio = "auto";
      clone.style.setProperty("--frame-live-ratio", "auto");
      clone.style.aspectRatio = "auto";
      clone.style.blockSize = "auto";
      const client = clone.querySelector<HTMLElement>("[data-frame-ink]") ?? clone;
      sheet.prepare?.(clone, client);
      const badge = clone.ownerDocument.createElement("p");
      badge.dataset.frameRole = "page";
      badge.textContent = `第 ${index + 1}/${groups.length} 页 · 第 ${start + 1}–${end} ${sheet.unit} · ${sheet.order}`;
      badge.style.cssText = "margin:8px 0 0;text-align:center;color:var(--muted);font-size:12px;line-height:18px";
      client.appendChild(badge);
    });
  await downloadPngPages({ groups, pageRows, totalRows: ids.length, quality, render }, sheet.filename, check);
}

export function pagedRankingPng(card: HTMLElement, background: string | undefined, ids: readonly string[], order: string, verify?: Verify) {
  return exportSheet(card, background, {
    selector: "#studio-score-plot > [data-generation-row]", attribute: "data-generation-row",
    filename: "ranking-pages.zip", unit: "项", order, ids,
  }, verify);
}

export function pagedMatrixPng(card: HTMLElement, background: string | undefined, paper: Paper, verify?: Verify) {
  const ids = [...card.querySelectorAll<HTMLElement>(matrixRows)].map(row => row.dataset.matrixOutputRow ?? "");
  return exportSheet(card, background, {
    selector: matrixRows, attribute: "data-matrix-output-row", ids, unit: "行", filename: "matrix-pages.zip",
    order: paper.sortByWeighted ? "按加权综合分降序" : "按原始行序",
    prepare(clone, client) {
      clone.style.overflow = "visible";
      // Natural pages should not inherit the tall sheet's landscape width.
      // Retain explicit column sizes and any explicitly authored ink width.
      const table = clone.querySelector<HTMLElement>("[data-matrix-page-width]");
      const intrinsic = Number(table?.dataset.matrixPageWidth ?? 0);
      if (table && Number.isFinite(intrinsic) && intrinsic > 0) {
        const inkWidth = Math.ceil(Math.max(intrinsic, paper.explicitInkWidth ?? 0, 580));
        table.style.width = "auto";
        table.style.inlineSize = "auto";
        if (client !== clone) client.style.setProperty("--frame-ink-width", inkWidth + "px");
        clone.style.width = "auto";
        clone.style.inlineSize = "max-content";
        if (client === clone) table.style.minInlineSize = inkWidth + "px";
      }
    },
  }, verify);
}
