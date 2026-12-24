export interface OfflineAnnotation {
  id: string;
  rowId: string;
  text: string;
}

export interface OfflineReview {
  schema: "wildbench-review-v1";
  snapshotSha256: string;
  version: number;
  annotations: OfflineAnnotation[];
}

/** Shared by the offline page and Studio. No imports, work metadata, filename,
 * storage, network or markup needed. The receiver still verifies membership
 * against its own immutable publication and compares the current row identity. */
export function readOfflineReview(value: unknown): OfflineReview {
  function exact(input: unknown, names: string[]): input is Record<string, unknown> {
    return !!input && typeof input === "object" && !Array.isArray(input) &&
      Object.keys(input).length === names.length && names.every(name => Object.hasOwn(input, name));
  }
  function valid(id: unknown): id is string {
    return typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
  }
  if (!exact(value, ["schema", "version", "snapshotSha256", "annotations"]) ||
      value.schema !== "wildbench-review-v1" || typeof value.snapshotSha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(value.snapshotSha256) || typeof value.version !== "number" ||
      !Number.isSafeInteger(value.version) || value.version < 1 || !Array.isArray(value.annotations)) {
    throw new TypeError("请使用离线榜单导出的批注 JSON，核对发布版本与快照摘要。");
  }
  if (value.annotations.length < 1 || value.annotations.length > 500) {
    throw new RangeError("请选中 1 至 500 条批注。");
  }
  const ids = new Set<string>();
  const annotations: OfflineAnnotation[] = [];
  for (const item of value.annotations) {
    const prefix = "第 " + (annotations.length + 1) + " 条批注";
    if (!exact(item, ["id", "rowId", "text"]) || !valid(item.id) || !valid(item.rowId) || ids.has(item.id)) {
      throw new TypeError(prefix + "字段、行标识或批注标识无效，不能重复使用批注标识。");
    }
    if (typeof item.text !== "string" || !item.text.trim() || item.text.length > 2000) {
      throw new TypeError(prefix + "请填写 1 至 2000 字的纯文本。");
    }
    // Detection only. Preserve the submitted text verbatim, including newlines.
    const text = item.text.normalize("NFKC").replace(/\p{Cf}/gu, "");
    if (!text.trim() || /[\p{Cc}\p{Cs}]/u.test(text.replace(/[\t\n\r]/g, "")) ||
        /\\|(?:^|[^\p{L}\p{N}])\/\S|[a-z]:\/|%(?:25|2f|5c)/iu.test(text) ||
        /(?:file|data|blob|asset|javascript|content|smb)\s*:|\blocalhost\b|\.(?:local|lan|internal|corp|intranet)\b/i.test(text) ||
        /\b(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2,3}\b/i.test(text) ||
        /bearer\s+|(?:key|token|password|secret|signature)\s*[=:]|\b(?:sk-|ghp_|github_pat_)[a-z0-9_-]{16,}/i.test(text)) {
      throw new TypeError(prefix + "疑似含路径、链接、凭据或异常字符，请核对后再分享。");
    }
    ids.add(item.id);
    annotations.push({ id: item.id, rowId: item.rowId, text: item.text });
  }
  const result: OfflineReview = { schema: "wildbench-review-v1", version: value.version,
    snapshotSha256: value.snapshotSha256, annotations };
  if (new TextEncoder().encode(JSON.stringify(result)).length > 512 * 1024) {
    throw new RangeError("批注文件不能超过 512 KiB，请分批导出。");
  }
  return result;
}
