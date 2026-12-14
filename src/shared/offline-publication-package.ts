import { checksummedPublication, preparePublicationFiles } from "./matrix-publication-package";
import type { PublicationRecord, PublicationSnapshot } from "./matrix-publication-snapshot";
import { renderOfflineDocument } from "./offline-document";
import { offlineScript } from "./offline-runtime";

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

function checkText(value: string | null | undefined, label: string, citationUrl = false) {
  if (!value) return;
  // Normalization is for detection only. Preserve the original bytes and IDs.
  const text = value.normalize("NFKC").replace(/\p{Cf}/gu, "");
  if (/[\p{Cc}\p{Cs}]/u.test(text) || credential.test(text) ||
      (!citationUrl && privateLocation.some(pattern => pattern.test(text)))) {
    throw new TypeError("未生成离线包：" + label + "疑似含内部路径、链接、凭据或异常字符。请核对原稿并另发公开快照。");
  }
}

function checkScope(snapshot: PublicationSnapshot) {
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

export async function buildOfflinePublicationPackage(record: PublicationRecord) {
  const { frozen, version, digest, files } = await preparePublicationFiles(record, "offline");
  checkScope(frozen);
  // Only the fixed, local controller is allowed to run. Snapshot strings never
  // enter the script, so the hash stays identical across exports in this build.
  if (!offlineScript || /[\r\0]|<\/script/i.test(offlineScript)) throw new TypeError("离线阅读脚本格式异常。");
  const scriptDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(offlineScript));
  const policy = "sha256-" + btoa(String.fromCharCode(...new Uint8Array(scriptDigest)));
  const page = renderOfflineDocument(frozen, version, digest, policy);
  return checksummedPublication([...files, ["index.html", page]], 16 * 1024 * 1024);
}
