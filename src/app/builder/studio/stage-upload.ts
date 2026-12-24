import { joinedHeaders, pinWorkVisit } from "../work-session-headers";
import { apiPrefix } from "../../../shared/import-api";

export const chunkSize = 512 * 1024;
const size = chunkSize;
const hexDigits = Array.from({ length: 256 }, (_, index) => index.toString(16).padStart(2, "0"));
function hex(bytes: Uint8Array) {
  let value = "";
  for (const byte of bytes) value += hexDigits[byte];
  return value;
}

export interface Transfer {
  signal: AbortSignal;
  report: (message: string) => void;
}

// Stable digest is the resume key. Chunk retries are byte-checked; SQL rows remain invisible to the work directory.
export async function stagePayload(text: string, transfer?: Transfer, rankingImport = false) {
  if (text.length < size / 4) return text;
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= size) return text;
  if (bytes.length > 32 * 1024 * 1024) throw new Error("超过 32 MiB，请分批导入。");
  const headers: Record<string, string> = { ...joinedHeaders(), "Content-Type": "application/json" };
  const check = pinWorkVisit(headers["X-WildBench-Library"]);
  const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  const url = apiPrefix + "/migrations/stage/" + digest;
  const options = () => ({ headers, signal: transfer ? AbortSignal.any([transfer.signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000) });
  check();
  const status = await fetch(url, options());
  if (!status.ok) throw new Error("无法读取暂存进度。");
  const { parts, receipts } = await status.json() as {
    parts: number[];
    receipts?: { n: number; size: number; sha256: string | null; tag: string }[];
  };
  const known = new Map(receipts?.map(item => [item.n, item]));
  const total = Math.ceil(bytes.length / size);
  for (let n = 0; n < total; n++) {
    transfer?.signal.throwIfAborted();
    const chunk = bytes.subarray(n * size, (n + 1) * size);
    const prior = known.get(n);
    if (!receipts && parts.includes(n)) continue; // Previous server: whole-file check still applies.
    if (prior && prior.size === bytes.length &&
        prior.sha256 === hex(new Uint8Array(await crypto.subtle.digest("SHA-256", chunk)))) continue;
    transfer?.report((prior ? "修复暂存块 " : "分块暂存 ") + (n + 1) + "/" + total);
    const body = JSON.stringify({ n, size: bytes.length, encoded: hex(chunk), replaceTag: prior?.tag });
    check();
    try {
      const response = await fetch(url, { ...options(), method: "PUT", body });
      if (!response.ok) throw new Error(String(response.status));
    } catch (issue) {
      transfer?.signal.throwIfAborted();
      const next = rankingImport ? "请在同一工作库重选原文件续传。" :
        transfer ? "请使用相同来源和文件重新预览续传。" : "请保留原稿并重试。";
      throw new Error(`第 ${n + 1}/${total} 块暂存失败，${next}`, { cause: issue });
    }
  }
  check();
  return JSON.stringify({ stage: digest });
}
