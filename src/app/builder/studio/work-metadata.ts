import { apiPrefix } from "../../../shared/import-api";
import { itemsRoute } from "../../../shared/work-items";
import { validId, workRoute, type WorkSummary } from "../../../shared/work-library";
import { joinedHeaders, pinWorkVisit } from "../work-session-headers";

export interface WorkMetadata {
  id: string;
  kind: Exclude<WorkSummary["kind"], "asset">;
  version: number;
  metadataVersion: number;
  favorite: boolean;
  tags: string[];
  editOrder: number | null;
  lastEditedAt: string | null;
}

function route(kind: WorkMetadata["kind"]) {
  return kind === "ranking" ? workRoute : itemsRoute;
}

function metadataVisit(library: string) {
  if (!validId(library)) throw new TypeError("请先加入有效的工作库。");
  const check = pinWorkVisit(library);
  check();
  return { headers: joinedHeaders(), check };
}

function valid(value: WorkMetadata) {
  return value && validId(value.id) && ["ranking", "matrix", "chart"].includes(value.kind) &&
    Number.isSafeInteger(value.version) && value.version > 0 &&
    Number.isSafeInteger(value.metadataVersion) && value.metadataVersion >= 0 &&
    typeof value.favorite === "boolean" && Array.isArray(value.tags) && value.tags.every(tag => typeof tag === "string") &&
    (value.editOrder === null ? value.lastEditedAt === null :
      Number.isSafeInteger(value.editOrder) && value.editOrder > 0 && typeof value.lastEditedAt === "string" &&
      Number.isFinite(Date.parse(value.lastEditedAt)));
}

// The two endpoints share one server edit clock. Never infer edits from opens,
// client dates, or metadata changes. Imported and legacy rows may have no clock.
export async function readMetadata(library: string, signal: AbortSignal) {
  const { headers, check } = metadataVisit(library);
  const entries = new Map<string, WorkMetadata>();
  await Promise.all([workRoute, itemsRoute].map(async path => {
    const response = await fetch(apiPrefix + path + "?order=edited", {
      headers, cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    });
    if (!response.ok) throw new Error(`${path} 读取失败（HTTP ${response.status}），请刷新工作库。`);
    const result: { items: WorkMetadata[] } = await response.json();
    check();
    if (!Array.isArray(result?.items)) throw new TypeError("作品目录无效。");
    for (const row of result.items) {
      if (!valid(row) || route(row.kind) !== path || entries.has(row.id)) throw new Error("作品标识不一致，请刷新。");
      entries.set(row.id, row);
    }
  }));
  return entries;
}

export function parseTags(text: string) {
  const tags = text.split(/\r?\n/).map(tag => tag.trim().normalize("NFC")).filter(Boolean);
  if (tags.length > 24 || tags.some(tag => Array.from(tag).length > 40 || Array.from(tag).some(c => {
    const n = c.charCodeAt(0);
    return n < 32 || (n >= 127 && n <= 159);
  }))) throw new Error("最多 24 个标签，每个最多 40 字，不含控制字符。");
  if (new Set(tags).size !== tags.length) throw new Error("有重复的标签，请修改。");
  return tags;
}

export async function saveMetadata(library: string, base: WorkMetadata, favorite: boolean, tags: string[]) {
  const { headers, check } = metadataVisit(library);
  const url = apiPrefix + route(base.kind) + "/" + encodeURIComponent(base.id) + "/metadata";
  const body = { baseVersion: base.version, metadataVersion: base.metadataVersion, favorite, tags };
  const unchanged = favorite === base.favorite && JSON.stringify(tags) === JSON.stringify(base.tags);
  const expected = base.metadataVersion + Number(!unchanged);
  function accepted(value: WorkMetadata) {
    check();
    return valid(value) && value.id === base.id && value.kind === base.kind && value.version === base.version &&
      value.metadataVersion === expected && value.favorite === favorite && JSON.stringify(value.tags) === JSON.stringify(tags);
  }
  // POST has no operation receipt: do not retry an ambiguous write.
  let response: Response | undefined;
  let result: WorkMetadata | undefined;
  try {
    response = await fetch(url, {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(8000), cache: "no-store",
    });
    if (response.ok) result = await response.json();
  } catch { /* Resolve a lost response by reading this exact target below. */ }
  check();
  if (response && !response.ok && response.status < 500) {
    throw new Error("作品或标记已变化，未覆盖。请复制待稿，取消本次编辑后刷新工作库。");
  }
  if (result && accepted(result)) return result;
  const read = await fetch(url, {
    headers, cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (read.ok) {
    const current: WorkMetadata = await read.json();
    if (accepted(current)) return current;
  }
  throw new Error("未能确认保存，待稿已保留。请先核对原作品。");
}
