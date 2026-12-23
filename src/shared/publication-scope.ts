import type { PublicationRecord, PublicationSnapshot } from "./matrix-publication-snapshot";

// Public structure ≠ permission to disseminate every caption. Check the verified
// projection, not the private work. Only explicit, validated citation URLs may
// contain a scheme. Reject suspicious fields; never redact or re-hash a published copy.
const privateLocation = [
  /\\|(?:^|[^\p{L}\p{N}\p{Sc}])\/\S|[a-z]:\/|%(?:25|2f|5c)/iu,
  /(?:^|\/)(?:home|users|tmp|var|private|internal|workspace|appdata|assets|uploads?|secrets?|credentials?|\.git)\//i,
  /\/[^/\s]+\.(?:svg|png|webp|jpeg|jpg|gif|pdf|csv|json|zip|db|sqlite3?)\b/i,
  /(?:[a-z][a-z0-9+.-]*:\/\/|\b(?:file|data|blob|javascript|content|asset|smb)\s*:)/i,
  /(?:\blocalhost|\.(?:local|lan|internal|corp|intranet))\b|\b(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2,3}\b/i,
];
const credential = /(?:bearer\s+|(?:key|token|password|secret|signature)\s*[=:]|\b(?:sk-|ghp_|github_pat_)[a-z0-9_-]{16,})/i;

/** Detection only. Never rewrite author text or persist a supposedly redacted copy. */
export function unsafePublicationText(value:string, citationUrl=false):boolean {
  const text=value.normalize("NFKC").replace(/\p{Cf}/gu,"");
  return /[\p{Cc}\p{Cs}]/u.test(text) || credential.test(text) || (!citationUrl && privateLocation.some(pattern=>pattern.test(text)));
}
export const publicationExportLabels = { standard: "复算包", offline: "离线包", json: "快照 JSON" } as const;
export type PublicationExport = keyof typeof publicationExportLabels;
const imageLabels = { svg: "SVG", png: "PNG", pdf: "图像版 PDF", batch: "批量图片" } as const;
const scopeLabels = { ...publicationExportLabels, ...imageLabels, changes: "升降表 JSON", poster: "更新海报 SVG" } as const;
export type PublicationComparisonExport = "changes" | "poster";
type ScopeMode = keyof typeof scopeLabels;

// Every label is constructed here from static captions and numeric positions.
// No snapshot text or exception supplied by the host enters a user-facing alert.
export class PublicationScopeError extends TypeError {
  constructor(mode: ScopeMode, label: string) {
    super("未生成" + scopeLabels[mode] + "：" + label + "疑似含内部路径、链接、凭据或异常字符。请核对原稿并另发公开快照。");
  }
}

/** For verified public projections only. Local storage, preview and recovery stay intact. */
export function checkPublicationScope(snapshot: PublicationSnapshot, mode: PublicationExport) {
  inspectProjection(snapshot, mode, "");
}

function inspectProjection(snapshot: PublicationSnapshot, mode: ScopeMode, prefix: string) {
  function checkText(value: string | null | undefined, label: string, citationUrl = false) {
    if (!value) return;
    // Normalization is for detection only. Preserve the original bytes and IDs.
    if (unsafePublicationText(value,citationUrl)) {
      throw new PublicationScopeError(mode, prefix + label);
    }
  }
  checkText(snapshot.title, "标题");
  snapshot.columns.forEach((column, i) => {
    const at = "第 " + (i + 1) + " 列的";
    checkText(column.id, at + "标识");
    checkText(column.label, at + "名称");
    checkText(column.unit, at + "单位");
  });
  snapshot.rows.forEach((row, i) => {
    const at = "第 " + (i + 1) + " 行的";
    checkText(row.id, at + "标识");
    checkText(row.name, at + "模型名");
    checkText(row.provider, at + "厂商");
    checkText(row.endpoint, at + "端点");
    checkText(row.serviceTier, at + "服务档位");
    checkText(row.modelVersion, at + "模型版本");
    checkText(row.reasoningEffort, at + "推理档位");
  });
  // recomputePublication already requires a matching visible cell, an explicit
  // declaration, and a public-format HTTPS URL. No citation is dereferenced.
  snapshot.citations?.forEach((source, i) => {
    const at = "第 " + (i + 1) + " 条出处的";
    checkText(source.dataset, at + "数据集");
    checkText(source.datasetVersion, at + "版本");
    checkText(source.sourceUrl, at + "网址", true);
  });
}

// The local preview is not an export. Run this again on every download,
// including cached rasters, and per job before rendering any batch image.
export function checkImageScope(record: PublicationRecord, format: keyof typeof imageLabels) {
  inspectProjection(record.snapshot, format, "");
}

// Both records come from publicationClient.read, which checks the exact ID,
// version, digest and recomputation. Check each original roster, not the joined
// row order: removed models and prior labels also appear in public differences.
export function checkComparisonScope(previous: PublicationRecord, current: PublicationRecord, mode: PublicationComparisonExport) {
  if (!previous.library || previous.library !== current.library || !previous.id || previous.id !== current.id ||
      previous.snapshot.kind !== current.snapshot.kind || previous.version === current.version ||
      ![previous, current].every(r => Number.isSafeInteger(r.version) && r.version > 0 && /^[a-f0-9]{64}$/.test(r.digest))) {
    throw new TypeError("请重新核对两个发布版本。");
  }
  inspectProjection(previous.snapshot, mode, "基准版 v" + previous.version + " · ");
  inspectProjection(current.snapshot, mode, "目标版 v" + current.version + " · ");
}
