import type { DatabaseSync } from "./store";

// The catalog is repairable. Attach user labels to immutable creation instead,
// so rebuilding a missing index row cannot accidentally remove those labels.
export const metadataSchema = `CREATE TABLE work_metadata (
  id TEXT PRIMARY KEY, firstVersion INTEGER NOT NULL DEFAULT 1 CHECK (firstVersion=1),
  metadataVersion INTEGER NOT NULL DEFAULT 0 CHECK (metadataVersion BETWEEN 0 AND 9007199254740991),
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0,1)),
  tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),
  editOrder INTEGER UNIQUE CHECK (editOrder BETWEEN 1 AND 9007199254740991),
  lastEditedAt TEXT, CHECK ((editOrder IS NULL)=(lastEditedAt IS NULL)),
  FOREIGN KEY (id,firstVersion) REFERENCES revisions(id,version) ON DELETE CASCADE
) STRICT`;

function invalid(): never {
  throw Object.assign(new Error("INVALID"), { code: "INVALID" });
}

function labels(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 24) invalid();
  const result: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string" || raw.length > 256 || Buffer.from(raw).toString() !== raw ||
        Array.from(raw).some(c => { const n = c.charCodeAt(0); return n < 32 || (n >= 127 && n <= 159); })) invalid();
    const tag = raw.trim().normalize("NFC");
    if (!tag || Array.from(tag).length > 40 || result.includes(tag)) invalid();
    result.push(tag);
  }
  return result;
}

function decode(row: Record<string, unknown>) {
  const { id, kind, title, version, favorite, metadataVersion, editOrder, lastEditedAt, tags } = row;
  if (typeof id !== "string" || typeof title !== "string" || typeof version !== "number" ||
      (kind !== "ranking" && kind !== "matrix" && kind !== "chart")) invalid();
  if (metadataVersion === null) return { id, kind, title, version, metadataVersion: 0,
    favorite: false, tags: [] as string[], editOrder: null, lastEditedAt: null };
  if (typeof metadataVersion !== "number" || !Number.isSafeInteger(metadataVersion) || metadataVersion < 0 ||
      (favorite !== 0 && favorite !== 1) || typeof tags !== "string" ||
      (metadataVersion === 0 && (favorite || tags !== "[]")) ||
      (editOrder === null ? lastEditedAt !== null :
        typeof editOrder !== "number" || !Number.isSafeInteger(editOrder) || editOrder <= 0 ||
        typeof lastEditedAt !== "string" || !Number.isFinite(Date.parse(lastEditedAt)) ||
        new Date(lastEditedAt).toISOString() !== lastEditedAt)) invalid();
  let parsed: unknown;
  try { parsed = JSON.parse(tags); } catch { invalid(); }
  const list = labels(parsed);
  if (JSON.stringify(list) !== tags) invalid();
  return { id, kind, title, version, metadataVersion, favorite: favorite === 1, tags: list, editOrder, lastEditedAt };
}

const columns = "c.id,c.kind,c.title,c.version,m.metadataVersion,m.favorite,m.tags,m.editOrder,m.lastEditedAt";

export function validateMetadata(db: DatabaseSync) {
  for (const row of db.prepare(`SELECT ${columns} FROM work_metadata m
    LEFT JOIN work_catalog c ON c.id=m.id`).iterate()) decode(row);
}

// Record only accepted content saves, including an explicit new revision from
// history. No client timestamps, openings, metadata edits, import or index repair.
// A legacy/imported row has unknown edit time until the next accepted save.
export function edited(db: DatabaseSync, id: string) {
  const seq = db.prepare("SELECT coalesce(max(editOrder),0) AS seq FROM work_metadata").get()?.seq;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq + 1)) invalid();
  db.prepare(`INSERT INTO work_metadata(id,editOrder,lastEditedAt) VALUES (?,?,?)
    ON CONFLICT(id) DO UPDATE SET editOrder=excluded.editOrder,lastEditedAt=excluded.lastEditedAt`)
    .run(id, seq + 1, new Date().toISOString());
}

function visible(items: boolean) {
  return `SELECT ${columns} FROM work_catalog c LEFT JOIN work_metadata m ON m.id=c.id
    WHERE c.trashed=0 AND ${items ? "c.kind IN ('matrix','chart')" : "c.kind='ranking'"}`;
}

export function recentEdits(db: DatabaseSync, items: boolean) {
  return db.prepare(visible(items) + " ORDER BY m.editOrder DESC, c.id").all().map(decode);
}

export function read(db: DatabaseSync, items: boolean, id: string) {
  const row = db.prepare(visible(items) + " AND c.id=?").get(id);
  return row ? decode(row) : null;
}

export function change(db: DatabaseSync, items: boolean, id: string, data: Record<string, unknown>) {
  const { baseVersion, metadataVersion, favorite } = data;
  if (Object.keys(data).length !== 4 || typeof baseVersion !== "number" || !Number.isSafeInteger(baseVersion) ||
      baseVersion < 1 || typeof metadataVersion !== "number" || !Number.isSafeInteger(metadataVersion) ||
      metadataVersion < 0 || typeof favorite !== "boolean") invalid();
  const tags = JSON.stringify(labels(data.tags));
  db.exec("BEGIN IMMEDIATE");
  try {
    const current = read(db, items, id);
    if (current && (current.version !== baseVersion || current.metadataVersion !== metadataVersion)) {
      throw Object.assign(new Error("VERSION_CONFLICT"), { code: "VERSION_CONFLICT" });
    }
    if (current && (current.favorite !== favorite || JSON.stringify(current.tags) !== tags)) {
      if (!Number.isSafeInteger(metadataVersion + 1)) invalid();
      db.prepare(`INSERT INTO work_metadata(id,metadataVersion,favorite,tags) VALUES (?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET metadataVersion=excluded.metadataVersion,
          favorite=excluded.favorite,tags=excluded.tags`).run(id, metadataVersion + 1, Number(favorite), tags);
    }
    const result = read(db, items, id);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
