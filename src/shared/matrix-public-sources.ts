// This is an explicit, per-cell declaration for publication. Never promote
// free-form draft source, notes, references or asset URLs into public citations.
export interface PublicMeasurement {
  rowId: string;
  columnId: string;
  dataset: string;
  datasetVersion: string;
  sourceUrl: string;
  handEdited: boolean;
}

const fields = new Set(["rowId", "columnId", "dataset", "datasetVersion", "sourceUrl", "handEdited"]);

function publicIdentifier(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && value.trim() === value &&
    /^[\p{L}\p{N}][\p{L}\p{N} ._+()（）-]*$/u.test(value);
}

// Text citation only: no dereference, no local paths, credentials, signed
// query, port, escapes, IP literals, localhost or private DNS suffixes.
// The author must still declare that the resource itself is public.
export function publicUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 512 ||
      !/^https:\/\/[a-z0-9.-]+(?:\/[a-z0-9._~-]+)*\/?$/i.test(value)) return false;
  try {
    const url = new URL(value);
    if (url.href !== value && url.href !== value + "/") return false;
    if (/(^|\.)(?:internal|private|localhost|staging|dev|intranet|local|secrets?)(?:\.|$)/.test(url.hostname) ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname) ||
        /\.(?:local|localhost|internal|intranet|lan|corp|home|arpa|onion|invalid|test)$/.test(url.hostname)) return false;
    return !/(?:^|\/)(?:\.|\.\.|\.git|\.env|private|internal|confidential|credentials?|users|home|tmp|var|windows|workspace|appdata|secrets?)(?:\/|$)/i.test(url.pathname);
  } catch { return false; }
}

export function readPublicMeasurements(
  input: unknown, rowIds: readonly string[] | undefined, columnIds: readonly string[] | undefined,
): PublicMeasurement[] {
  if (!rowIds || !columnIds || !Array.isArray(input) || input.length > rowIds.length * columnIds.length) {
    throw new TypeError("公开出处需对应本稿的稳定行列标识。");
  }
  const rows = new Set(rowIds);
  const columns = new Set(columnIds);
  const seen = new Set<string>();
  const result: PublicMeasurement[] = input.map(entry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
        Object.keys(entry).some(k => !fields.has(k))) throw new TypeError("公开出处包含未知字段。");
    const { rowId, columnId, dataset, datasetVersion, sourceUrl, handEdited } = entry;
    const key = rowId + ":" + columnId;
    if (!rows.has(rowId) || !columns.has(columnId) || seen.has(key)) throw new TypeError("公开出处的行列标识缺失或重复。");
    if (!publicIdentifier(dataset, 120) || !publicIdentifier(datasetVersion, 80) || typeof handEdited !== "boolean") {
      throw new TypeError("请填写数据集、版本和手改状态；名称和版本不能包含路径。");
    }
    if (!publicUrl(sourceUrl)) throw new TypeError("请用公开 HTTPS 地址，不含本地路径、凭据、参数或片段。");
    seen.add(key);
    return { rowId, columnId, dataset, datasetVersion, sourceUrl, handEdited };
  });
  if (new TextEncoder().encode(JSON.stringify(result)).length > 1024 * 1024) throw new RangeError("公开出处总量不能超过 1 MiB。");
  return result;
}
