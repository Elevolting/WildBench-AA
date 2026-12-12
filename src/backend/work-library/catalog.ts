import type { DatabaseSync, Snapshot } from "./store";

export const catalogSchema = `CREATE TABLE work_catalog (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL,
  version INTEGER NOT NULL, updatedAt TEXT NOT NULL, count INTEGER NOT NULL,
  trashed INTEGER NOT NULL DEFAULT 0 CHECK (trashed IN (0,1)), lastOpened TEXT,
  FOREIGN KEY (id,version) REFERENCES revisions(id,version)
) STRICT`;

export interface Summary {
  id: string;
  title: string;
  kind: "ranking" | "matrix" | "chart" | "asset";
  version: number;
  updatedAt: string;
  count: number;
  trashed: boolean;
  lastOpened: string | null;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function describe({ id, body }: Snapshot) {
  const kind = body.kind === "matrix" || body.kind === "chart" || body.kind === "asset" ? body.kind : "ranking";
  let document: Record<string, unknown> = {};
  if (typeof body.document === "string") {
    try { document = object(JSON.parse(body.document)); } catch { /* Preserve readable legacy metadata. */ }
  }
  const source = kind === "ranking" ? object(body.dataset) : kind === "matrix" ? object(document.spec) : document;
  const title = [body.title, source.title, kind === "asset" ? source.alias : undefined, source.name].find(v => typeof v === "string" && v.trim());
  const rows = [source.models, source.rows, source.entries, source.points, source.values].find(Array.isArray);
  return { title: typeof title === "string" ? title : id, kind, count: rows?.length ?? (kind === "asset" ? 1 : 0) };
}

// Never hydrate a body on directory reads. Only the target summary is changed in the write transaction.
export function indexSnapshot(db: DatabaseSync, item: Snapshot, now = new Date().toISOString()) {
  const { title, kind, count } = describe(item);
  const updated = typeof item.body.updatedAt === "string" && Number.isFinite(Date.parse(item.body.updatedAt))
    ? item.body.updatedAt : now;
  db.prepare(`INSERT INTO work_catalog (id,title,kind,version,updatedAt,count) VALUES (?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,version=excluded.version,
    updatedAt=excluded.updatedAt,count=excluded.count`).run(item.id, title, kind, item.version, updated, count);
}

export function directory(db: DatabaseSync): Summary[] {
  return db.prepare("SELECT * FROM work_catalog ORDER BY id").all().map(row => ({
    id: String(row.id), title: String(row.title), kind: row.kind as Summary["kind"],
    version: Number(row.version), updatedAt: String(row.updatedAt), count: Number(row.count),
    trashed: row.trashed === 1, lastOpened: typeof row.lastOpened === "string" ? row.lastOpened : null,
  }));
}

export function validateCatalog(db: DatabaseSync) {
  if (db.prepare("PRAGMA foreign_key_check").get() || db.prepare(`SELECT r.id FROM revisions r
      LEFT JOIN work_catalog c ON c.id=r.id GROUP BY r.id HAVING c.version IS NULL OR c.version<>max(r.version)`).get()) {
    throw Object.assign(new Error("INVALID"), { code: "INVALID" });
  }
}
