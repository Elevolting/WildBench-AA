import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { object } from "../../shared/work-library";
import { readDocumentJson, type JsonValue } from "../../shared/document-json";
import type { DatabaseSync, WorkStore } from "./store";

const chunkSize = 512 * 1024;
const maxSize = 32 * 1024 * 1024;
const valid = (id: string) => /^[0-9a-f]{64}$/.test(id);

function stage<T>(store: WorkStore, action: (db: DatabaseSync) => T): T {
  const path = join(store.rootDirectory, "staging.sqlite");
  if (existsSync(path) && !lstatSync(path).isFile()) throw new TypeError();
  const { DatabaseSync: Database } = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new(path: string) => DatabaseSync };
  const db = new Database(path);
  try {
    chmodSync(path, 0o600);
    db.exec("PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL");
    db.exec("CREATE TABLE IF NOT EXISTS parts(digest TEXT, n INTEGER, size INTEGER, encoded TEXT, PRIMARY KEY(digest,n)) STRICT");
    return action(db);
  } finally { db.close(); }
}

// Read back current bytes, not a checksum stored alongside potentially damaged
// data. The opaque replacement token binds the exact observed row (including
// malformed hex or a wrong declared length), not just the decoded prefix.
function receipt(row: Record<string, unknown>) {
  const encoded = String(row.encoded);
  const canonical = /^[0-9a-f]+$/.test(encoded) && encoded.length % 2 === 0;
  return {
    n: Number(row.n), size: Number(row.size),
    sha256: canonical ? createHash("sha256").update(Buffer.from(encoded, "hex")).digest("hex") : null,
    tag: createHash("sha256").update(String(row.size) + ":").update(encoded).digest("hex"),
  };
}

export function progress(store: WorkStore, digest: string) {
  if (!valid(digest)) throw new TypeError();
  return stage(store, db => {
    // Keep at most one encoded chunk at a time, including when resuming a 32 MiB file.
    const read = db.prepare("SELECT n,size,encoded FROM parts WHERE digest=? AND n=?");
    const receipts = db.prepare("SELECT n FROM parts WHERE digest=? ORDER BY n").all(digest).flatMap(({ n }) => {
      const row = read.get(digest, Number(n));
      return row ? [receipt(row)] : [];
    });
    return { parts: receipts.map(part => part.n), receipts };
  });
}

export function upload(store: WorkStore, digest: string, input: JsonValue) {
  if (!valid(digest) || !object(input) || typeof input.n !== "number" || typeof input.size !== "number" ||
      typeof input.encoded !== "string") throw new TypeError();
  const { n, size, encoded, replaceTag } = input;
  if (replaceTag !== undefined && (typeof replaceTag !== "string" || !valid(replaceTag))) throw new TypeError();
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(size) || size > maxSize || size <= 0 || n < 0 ||
      n * chunkSize >= size || !/^[a-f0-9]+$/.test(encoded) ||
      encoded.length !== 2 * Math.min(chunkSize, size - n * chunkSize)) throw new RangeError();
  return stage(store, db => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const part = db.prepare("SELECT * FROM parts WHERE digest=? AND n=?").get(digest, n);
      if (!part) {
        db.prepare("INSERT INTO parts VALUES(?,?,?,?)").run(digest, n, size, encoded);
      } else if (part.encoded !== encoded || part.size !== size) {
        // Old clients can still retry identical chunks but never overwrite a
        // different chunk. A racing repair must preview the new receipt first.
        if (!replaceTag || receipt(part).tag !== replaceTag) throw new TypeError();
        db.prepare("UPDATE parts SET size=?, encoded=? WHERE digest=? AND n=?").run(size, encoded, digest, n);
      }
      db.exec("COMMIT");
      return { n, size };
    } catch (issue) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw issue;
    }
  });
}

export function unpack(store: WorkStore, input: JsonValue): JsonValue {
  if (!object(input) || !("stage" in input)) return input;
  const digest = input.stage;
  if (typeof digest !== "string" || !valid(digest)) throw new TypeError();
  return stage(store, db => {
    const rows = db.prepare("SELECT * FROM parts WHERE digest=? ORDER BY n").all(digest);
    if (!rows.length || rows.some((row, i) => row.n !== i || row.size !== rows[0].size)) throw new TypeError();
    const bytes = Buffer.concat(rows.map(row => Buffer.from(String(row.encoded), "hex")));
    if (bytes.byteLength !== rows[0].size || createHash("sha256").update(bytes).digest("hex") !== digest) throw new TypeError();
    const value = readDocumentJson(bytes.toString("utf8"));
    if (!object(value)) throw new TypeError();
    return input.planId ? { ...value, planId: input.planId } : value;
  });
}
