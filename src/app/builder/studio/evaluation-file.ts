import { prepareEvaluationImport } from "../../../shared/evaluation-import";

const byteLimit = 1024 * 1024;

// Do not call File.text(): a malformed sequence would silently become a
// replacement character and could change a model identifier or source.
export async function readEvaluationFile(file: Pick<File, "name" | "size" | "arrayBuffer">, current: () => boolean) {
  const format = file.name.match(/\.(csv|json)$/i)?.[1].toLowerCase();
  if (format !== "csv" && format !== "json") throw new TypeError("请选择 .csv 或 .json 文件。");
  if (!file.size || file.size > byteLimit) throw new RangeError("请选择非空且不超过 1 MiB 的文件。");
  if (!current()) return;
  const bytes = await file.arrayBuffer();
  if (!current()) return;
  if (bytes.byteLength !== file.size) throw new TypeError("读取期间文件大小有变化，请重新选择。");
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new TypeError("文件不是有效的 UTF-8，请核对编码后重新选择。");
  }
  const table = prepareEvaluationImport(format, text);
  // Hash the bytes before BOM stripping or CSV/JSON normalization.
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  if (!current()) return;
  const fileDigest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  return { ...table, fileDigest };
}
