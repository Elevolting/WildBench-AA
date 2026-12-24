import { digestBytes } from "../../../shared/document-digest";
import { publicationArchive } from "../../../shared/publication-archive";
import { selectedPngQuality } from "../chart-library/export-chart-png";
import { downloadBlob } from "../download-blob";

const maxBytes = 32 * 1024 * 1024;

type Range = { start: number; end: number };
export type PngPages = {
  groups: readonly Range[];
  totalRows: number;
  pageRows: number;
  quality: ReturnType<typeof selectedPngQuality>;
  layout?: "phone-square";
  render: (rows: Range, index: number) => Promise<Blob>;
};

export function checkPageRows(ids: readonly string[]) {
  if (!ids.length || ids.length > 360 || ids.some(id => !id) || ids.length !== new Set(ids).size) {
    throw new Error("行标识或分页数量无法核对。");
  }
}

/** All layouts publish a single, complete ZIP. Verification also runs after the final encoder and digest. */
export async function downloadPngPages(plan: PngPages, filename: string, verify: (() => Promise<void>) | undefined) {
  const { groups, layout, totalRows, pageRows, quality, render } = plan;
  const files: [string, Uint8Array | string][] = [];
  const pages = [];
  let total = 0;
  async function check() {
    await verify?.();
    if (selectedPngQuality() !== quality) throw new Error("PNG 分辨率已变化，未生成分页包。请核对后重新导出。");
  }
  for (const [index, range] of groups.entries()) {
    await check();
    const png = await render(range, index);
    total += png.size;
    if (total > maxBytes - 65536) throw new RangeError("分页图片超出 32 MiB，请降低 PNG 分辨率。");
    const bytes = new Uint8Array(await png.arrayBuffer());
    const sha256 = await digestBytes(bytes);
    const file = `page-${String(index + 1).padStart(2, "0")}.png`;
    files.push([file, bytes]);
    pages.push({ page: index + 1, file, first: range.start + 1, last: range.end, sha256 });
  }
  await check();
  const manifest = { version: 1, layout, totalRows, pageRows, quality, pages };
  files.push(["manifest.json", JSON.stringify(manifest, null, 2) + "\n"]);
  downloadBlob(new Blob([publicationArchive(files, maxBytes)], { type: "application/zip" }), filename);
}
