import { joinedHeaders } from "../work-session-headers";
import { apiPrefix } from "../../../shared/import-api";

const size = 512 * 1024;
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
export async function stagePayload(text: string, transfer?: Transfer) {
  if (text.length < size / 4) return text;
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= size) return text;
  if (bytes.length > 32 * 1024 * 1024) throw new Error("超过 32 MiB，请分批导入。");
  const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  const url = apiPrefix + "/migrations/stage/" + digest;
  const headers = { ...joinedHeaders(), "Content-Type": "application/json" };
  const options = () => ({ headers, signal: transfer ? AbortSignal.any([transfer.signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000) });
  const status = await fetch(url, options());
  if (!status.ok) throw new Error("无法读取暂存进度。");
  const parts = new Set<number>((await status.json()).parts);
  const total = Math.ceil(bytes.length / size);
  for (let n = 0; n < total; n++) {
    if (parts.has(n)) continue;
    transfer?.report("分块暂存 " + (n + 1) + "/" + total);
    const encoded = hex(bytes.subarray(n * size, (n + 1) * size));
    const response = await fetch(url, { ...options(), method: "PUT", body: JSON.stringify({ n, size: bytes.length, encoded }) });
    if (!response.ok) throw new Error(`第 ${n + 1}/${total} 块暂存失败，请选择相同文件续传。`);
  }
  return JSON.stringify({ stage: digest });
}
