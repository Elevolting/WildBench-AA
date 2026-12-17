import { publicationArchive } from "../../../../shared/publication-archive";
import { parsePngQuality, renderPagedChartPng } from "../../chart-library/export-chart-png";
import { planMatrixPages } from "../_matrix/matrix-paged-png";

const rowSelector = "#studio-score-plot > [data-generation-row]";
const pageRows = 12;
const maxPackBytes = 32 * 1024 * 1024;

function checkedRows(card: HTMLElement, expected: readonly string[]) {
  const rows = [...card.querySelectorAll<HTMLElement>(rowSelector)];
  if (rows.length !== expected.length || rows.some((row, i) => row.dataset.generationRow !== expected[i])) {
    throw new Error("当前图形的名单或顺序已变化，请核对后再导出分页。");
  }
  return rows;
}

export async function pagedRankingPng(
  card: HTMLElement, background: string | undefined, ids: readonly string[], order: string, verify?: () => Promise<void>,
) {
  const pages = planMatrixPages(ids, pageRows);
  await card.ownerDocument.fonts.ready;
  const dimensions = () => [
    card.offsetWidth, card.querySelector<HTMLElement>("#studio-score-plot")?.clientWidth,
    card.ownerDocument.defaultView?.innerWidth,
  ].join(":");
  const fixedDimensions = dimensions();
  const quality = parsePngQuality(document.documentElement.dataset.pngQuality ?? null);
  const entries: Array<[string, Uint8Array | string]> = [];
  const manifestPages: { page: number; file: string; first: number; last: number; sha256: string }[] = [];
  let totalSize = 0;
  async function check() {
    if (verify) await verify();
    if (!card.isConnected || dimensions() !== fixedDimensions || quality !== parsePngQuality(document.documentElement.dataset.pngQuality ?? null)) {
      throw new Error("导出期间画布或 PNG 分辨率已变化，未生成分页包。");
    }
    checkedRows(card, ids);
  }

  for (const [index, page] of pages.entries()) {
    await check();
    const first = index * pageRows + 1;
    const last = first + page.length - 1;
    const png = await renderPagedChartPng(card, background, clone => {
      const rows = checkedRows(clone, ids);
      // Keep the visual ranks, label formatting and bar scales of the full
      // chart. Rebuilding the chart with a subset would change them.
      rows.forEach((row, i) => { if (i + 1 < first || i + 1 > last) row.remove(); });
      clone.dataset.frameRatio = "auto";
      clone.style.setProperty("--frame-live-ratio", "auto");
      clone.style.aspectRatio = "auto";
      clone.style.blockSize = "auto";
      const badge = clone.ownerDocument.createElement("p");
      badge.dataset.frameRole = "page";
      badge.textContent = "第 " + (index + 1) + "/" + pages.length + " 页 · 第 " + first + "–" + last + " 项 · " + order;
      badge.style.cssText = "margin:8px 0 0;text-align:center;color:var(--muted);font-size:12px;line-height:18px";
      (clone.querySelector("[data-frame-ink]") ?? clone).appendChild(badge);
    });
    const bytes = new Uint8Array(await png.arrayBuffer());
    totalSize += bytes.length;
    if (totalSize > maxPackBytes - 65536) throw new RangeError("分页图片超出 32 MiB，未生成压缩包。请降低 PNG 分辨率。");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const sha256 = Array.from(digest, n => n.toString(16).padStart(2, "0")).join("");
    const file = "page-" + String(index + 1).padStart(2, "0") + ".png";
    entries.push([file, bytes]);
    manifestPages.push({ page: index + 1, file, first, last, sha256 });
  }

  await check();
  entries.push(["manifest.json", JSON.stringify({
    version: 1, totalRows: ids.length, pageRows, quality, pages: manifestPages,
  }, null, 2) + "\n"]);
  const url = URL.createObjectURL(new Blob([publicationArchive(entries, maxPackBytes)], { type: "application/zip" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "ranking-pages.zip";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
