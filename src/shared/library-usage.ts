// Counts only. No database path, asset bytes, hashes, IDs or titles cross this boundary.
const counts = [
  "pageSize", "pageCount", "databaseBytes", "fileBytes", "freePageBytes",
  "works", "trashed", "revisions", "publications", "uniqueImages", "references", "rawBytes",
  "duplicateImages", "repeatReferences", "repeatedRawBytes", "historyReferences", "publicationReferences",
  "activeImages", "trashOnlyImages", "historyOnlyImages", "historyOnlyBytes", "unreferencedImages",
] as const;
export type LibraryUsage = Record<typeof counts[number], number> & { allocatedBytes: number | null };

function invalid(): never {
  throw new TypeError("工作库统计不一致，请保留原库并重新核对。");
}
function count(n: unknown): number {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) invalid();
  return n;
}

export function readLibraryUsage(value: unknown): LibraryUsage {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  const row = value as Record<string, unknown>;
  const result = { allocatedBytes: row.allocatedBytes === null ? null : count(row.allocatedBytes) } as LibraryUsage;
  for (const key of counts) result[key] = count(row[key]);
  if (!result.pageSize || !result.pageCount || result.pageSize * result.pageCount !== result.databaseBytes ||
      result.freePageBytes > result.databaseBytes || result.freePageBytes % result.pageSize ||
      result.trashed > result.works || result.works > result.revisions || result.publications > result.revisions ||
      result.activeImages + result.trashOnlyImages + result.historyOnlyImages + result.unreferencedImages !== result.uniqueImages ||
      result.references !== result.uniqueImages - result.unreferencedImages + result.repeatReferences ||
      result.duplicateImages > result.repeatReferences || result.historyOnlyBytes > result.rawBytes ||
      result.historyReferences > result.references || result.publicationReferences > result.references) invalid();
  return result;
}
