import { digestBytes } from "../../../shared/document-digest";
import { decodeDocumentBytes } from "../../../shared/document-text";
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
  const text = decodeDocumentBytes(bytes);
  const table = prepareEvaluationImport(format, text);
  // Hash the bytes before BOM stripping or CSV/JSON normalization.
  const fileDigest = await digestBytes(bytes);
  if (!current()) return;
  return { ...table, fileDigest };
}
