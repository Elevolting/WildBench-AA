/** Reject malformed UTF-8 before a replacement character can become an authored value. */
export function decodeDocumentBytes(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new TypeError("文件含有无效的 UTF-8 编码。请从原件重新导出 UTF-8 文件。", { cause });
  }
}

export async function readDocumentFile(file: Blob) {
  return decodeDocumentBytes(await file.arrayBuffer());
}

/** Preserve BOM and every original scalar. TextEncoder alone silently replaces isolated surrogates. */
export function exactUtf8(text: string): Uint8Array<ArrayBuffer> {
  if (/[\uD800-\uDFFF]/u.test(text)) throw new TypeError("原文包含无法按 UTF-8 逐字核对的字符，请检查来源文件的编码。");
  return new TextEncoder().encode(text);
}
