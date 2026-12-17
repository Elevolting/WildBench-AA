import { publicationArchive } from "../../../../shared/publication-archive";
import { renderPagedChartPng } from "../../chart-library/export-chart-png";

const rowSelector = "table[aria-label='Studio 原生矩阵数值表'] > tbody > tr[data-matrix-output-row]";
const pageRows = 12;
const maxPackBytes = 32 * 1024 * 1024;

export function planMatrixPages(rows: readonly string[], size = pageRows) {
  if (!Number.isInteger(size) || size < 1 || size > 48 || !rows.length ||
      rows.length > 360 || rows.some(key => !key) || rows.length !== new Set(rows).size) throw new Error("行标识或分页数量无法核对。");
  const pages = [];
  for (let i = 0; i < rows.length; i += size) pages.push(rows.slice(i, i + size));
  return pages;
}

export async function pagedMatrixPng(card: HTMLElement, background: string | undefined, paper: { explicitInkWidth?: number; sortByWeighted: boolean }, verify?: () => Promise<void>) {
  const rowIds = [...card.querySelectorAll<HTMLElement>(rowSelector)].map(row => row.dataset.matrixOutputRow ?? "");
  const pages = planMatrixPages(rowIds);
  const files: Array<[string, Uint8Array | string]> = [];
  const manifestPages = [];
  let total = 0;
  for (const [index, ids] of pages.entries()) {
    if (verify) await verify();
    const png = await renderPagedChartPng(card, background, clone => {
      const all = [...clone.querySelectorAll<HTMLElement>(rowSelector)];
      if (all.length !== rowIds.length || all.some((row, i) => row.dataset.matrixOutputRow !== rowIds[i])) {
        throw new Error("矩阵显示名单已变化，未生成分页包。");
      }
      const included = new Set(ids);
      for (const row of all) {
        if (!included.has(row.dataset.matrixOutputRow ?? "")) row.remove();
        else delete row.dataset.matrixOutputRow;
      }
      clone.dataset.frameRatio = "auto";
      clone.style.setProperty("--frame-live-ratio", "auto");
      clone.style.aspectRatio = "auto";
      clone.style.blockSize = "auto";
      clone.style.overflow = "visible";
      const client = clone.querySelector<HTMLElement>("[data-frame-ink]") ?? clone;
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
      const badge = clone.ownerDocument.createElement("p");
      badge.textContent = `第 ${index + 1}/${pages.length} 页 · 第 ${index * pageRows + 1}–${index * pageRows + ids.length} 行 · ${paper.sortByWeighted ? "按加权综合分降序" : "按原始行序"}`;
      badge.dataset.frameRole = "page";
      badge.style.cssText = "margin:8px 0 0;text-align:center;color:var(--muted);font-size:12px;line-height:18px";
      client.appendChild(badge);
    });
    const bytes = new Uint8Array(await png.arrayBuffer());
    total += bytes.length;
    if (total > maxPackBytes - 65536) throw new RangeError("分页图片超出 32 MiB，未生成压缩包。请降低 PNG 分辨率。");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const sha256 = Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
    const file = `page-${String(index + 1).padStart(2, "0")}.png`;
    manifestPages.push({ page: index + 1, file, first: index * pageRows + 1, last: index * pageRows + ids.length, sha256 });
    files.push([file, bytes]);
  }
  if (verify) await verify();
  files.push(["manifest.json", JSON.stringify({ version: 1, totalRows: rowIds.length, pageRows, pages: manifestPages }, null, 2) + "\n"]);
  const url = URL.createObjectURL(new Blob([publicationArchive(files, maxPackBytes)], { type: "application/zip" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "matrix-pages.zip";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
