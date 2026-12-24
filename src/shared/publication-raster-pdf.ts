const encoder = new TextEncoder();
const pixelLimit = 8_000_000;
const dimensionLimit = 8192;
const oneLine = (value: number) => Number(value.toFixed(4)).toString();

function dimensions(width: number, height: number) {
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0 && n <= dimensionLimit) ||
      width * height > pixelLimit) throw new RangeError("图像版 PDF 不支持此尺寸；请分段或降低导出分辨率。");
}

/**
 * One lossless RGB image on a PDF page. No active content, hyperlinks, private
 * metadata or synthetic text layer: PDF pixels are the source capture's pixels.
 */
export async function rasterPublicationPdf(rgb: Uint8Array<ArrayBuffer>, width: number, height: number) {
  dimensions(width, height);
  if (rgb.length !== width * height * 3) throw new RangeError("RGB 数据长度与尺寸不符。");
  const compressed = new Uint8Array(await new Response(new Blob([rgb]).stream()
    .pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  const xref = [0];
  function add(contents: string | Uint8Array<ArrayBuffer>) {
    const bytes = typeof contents === "string" ? encoder.encode(contents) : contents;
    offset += bytes.length;
    parts.push(bytes);
  }
  function object(id: number, ...body: (string | Uint8Array<ArrayBuffer>)[]) {
    xref[id] = offset;
    add(id + " 0 obj\n");
    for (const piece of body) add(piece);
    add("\nendobj\n");
  }
  // Bounded page size, same aspect ratio; the pixel data is not downsampled.
  const scale = Math.min(0.75, 2160 / Math.max(width, height));
  const w = oneLine(width * scale);
  const h = oneLine(height * scale);
  const contents = "q\n" + w + " 0 0 " + h + " 0 0 cm\n/Plot Do\nQ\n";
  add("%PDF-1.4\n");
  add(new Uint8Array([37, 226, 227, 207, 211, 10]));
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + w + " " + h +
    "] /Resources << /XObject << /Plot 5 0 R >> >> /Contents 4 0 R >>");
  object(4, "<< /Length " + contents.length + " >>\nstream\n" + contents + "endstream");
  object(5, "<< /Type /XObject /Subtype /Image /Width " + width + " /Height " + height +
    " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length " + compressed.length +
    " >>\nstream\n", compressed, "\nendstream");
  const index = offset;
  add("xref\n0 6\n0000000000 65535 f \n" +
    xref.slice(1).map(at => String(at).padStart(10, "0") + " 00000 n \n").join("") +
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + index + "\n%%EOF\n");
  return new Blob(parts, { type: "application/pdf" });
}

export async function publicationPngToRasterPdf(png: Blob) {
  if (png.type !== "image/png" || png.size < 24 || png.size > 32 * 1024 * 1024) {
    throw new TypeError("PDF 只接受本批已核对的 PNG。");
  }
  const header = new DataView(await png.slice(0, 24).arrayBuffer());
  if (header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
      header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452) throw new TypeError("PNG 头无效。");
  const width = header.getUint32(16);
  const height = header.getUint32(20);
  dimensions(width, height);
  const bitmap = await createImageBitmap(png);
  try {
    if (bitmap.width !== width || bitmap.height !== height) throw new Error("PNG 实际尺寸不符。");
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
    if (!ctx) throw new Error("无法获得离屏画布。");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
      rgb[j] = rgba[i]; rgb[j + 1] = rgba[i + 1]; rgb[j + 2] = rgba[i + 2];
    }
    return await rasterPublicationPdf(rgb, width, height);
  } finally {
    bitmap.close();
  }
}
