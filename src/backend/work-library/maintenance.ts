import { lstatSync } from "node:fs";
import { readLibraryUsage } from "../../shared/library-usage";
import type { DatabaseSync } from "./store";

// A reference is a distinct (work, revision, image), not an occurrence of a
// data URL. Do not read image payloads or hydrate revisions for accounting.
export function libraryUsage(db: DatabaseSync, filename: string) {
  db.exec("BEGIN");
  try {
    const format = Number(db.prepare("PRAGMA user_version").get()?.user_version);
    if (!Number.isSafeInteger(format) || format < 5) throw new TypeError("不支持的库格式。");
    // Libraries with no publications are still format 5. A read must not
    // create the optional table or upgrade a workspace.
    const published = format >= 6;
    const summary = db.prepare(`WITH linked AS (
      SELECT r.hash, count(*) AS n,
        sum(c.version=r.version AND c.trashed=0) AS active,
        sum(c.version=r.version AND c.trashed=1) AS trash,
        sum(c.version>r.version) AS history,
        ${published ? "count(p.id)" : "0"} AS frozen
      FROM work_image_refs r JOIN work_catalog c ON c.id=r.id
      ${published ? "LEFT JOIN work_publications p ON p.id=r.id AND p.version=r.version" : ""}
      GROUP BY r.hash
    ), refs AS (
      SELECT i.bytes, coalesce(l.n,0) AS n, coalesce(l.active,0) AS active, coalesce(l.trash,0) AS trash,
        coalesce(l.history,0) AS history, coalesce(l.frozen,0) AS frozen
      FROM work_images i LEFT JOIN linked l USING(hash)
    )
    SELECT (SELECT count(*) FROM work_catalog) AS works,
      (SELECT count(*) FROM work_catalog WHERE trashed=1) AS trashed,
      (SELECT count(*) FROM revisions) AS revisions,
      ${published ? "(SELECT count(*) FROM work_publications)" : "0"} AS publications,
      (SELECT count(*) FROM work_image_refs) AS total,
      count(*) AS uniqueImages, coalesce(sum(n),0) AS links, coalesce(sum(bytes),0) AS rawBytes,
      count(*) FILTER (WHERE n>1) AS duplicateImages,
      coalesce(sum(n-1) FILTER (WHERE n>1),0) AS repeatReferences,
      coalesce(sum(bytes*(n-1)) FILTER (WHERE n>1),0) AS repeatedRawBytes,
      coalesce(sum(history),0) AS historyReferences, coalesce(sum(frozen),0) AS publicationReferences,
      count(*) FILTER (WHERE active>0) AS activeImages,
      count(*) FILTER (WHERE active=0 AND trash>0) AS trashOnlyImages,
      count(*) FILTER (WHERE history>0 AND active=0 AND trash=0) AS historyOnlyImages,
      coalesce(sum(bytes) FILTER (WHERE history>0 AND active=0 AND trash=0),0) AS historyOnlyBytes,
      count(*) FILTER (WHERE n=0) AS unreferencedImages,
      count(*) FILTER (WHERE n<>active+trash+history) AS inconsistent
    FROM refs`).get();
    if (!summary || summary.total !== summary.links || summary.inconsistent !== 0) throw new TypeError("素材引用不完整。");
    const pageSize = Number(db.prepare("PRAGMA page_size").get()?.page_size);
    const pageCount = Number(db.prepare("PRAGMA page_count").get()?.page_count);
    const free = Number(db.prepare("PRAGMA freelist_count").get()?.freelist_count);
    const stat = lstatSync(filename);
    if (!stat.isFile()) throw new TypeError("工作库文件不可用。");
    // POSIX st_blocks uses 512-byte units. Null means unknown, not zero.
    const allocatedBytes = process.platform !== "win32" && Number.isSafeInteger(stat.blocks) ? stat.blocks * 512 : null;
    const result = readLibraryUsage({ ...summary, references: summary.links, pageSize, pageCount,
      databaseBytes: pageSize * pageCount, freePageBytes: pageSize * free, fileBytes: stat.size, allocatedBytes });
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
