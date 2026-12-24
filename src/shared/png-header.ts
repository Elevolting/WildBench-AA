/** Decode the common PNG signature and IHDR geometry without rasterizing the image. */
export function readPngHeader(bytes: Uint8Array) {
  if (bytes.byteLength < 24 || ![137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) {
    throw new TypeError("文件缺少完整的 PNG 文件头。");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) throw new TypeError("PNG 缺少起始 IHDR 尺寸。");
  const width = view.getUint32(16), height = view.getUint32(20);
  if (!width || !height) throw new RangeError("PNG 宽高无效。");
  return { width, height };
}
