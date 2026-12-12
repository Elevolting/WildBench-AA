import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "./store";

export const imageSchema = [
  `CREATE TABLE work_images (
    hash TEXT PRIMARY KEY, data TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>0)
  ) STRICT`,
  `CREATE TABLE work_image_refs (
    id TEXT NOT NULL, version INTEGER NOT NULL, hash TEXT NOT NULL REFERENCES work_images(hash),
    PRIMARY KEY(id,version,hash),
    FOREIGN KEY(id,version) REFERENCES revisions(id,version) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
  ) STRICT`,
];

function invalid(): never {
  throw Object.assign(new Error("INVALID"), { code: "INVALID" });
}

function hash(data: Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

// Keep the exact JSON bytes, including nested serialized chart/matrix documents,
// MIME spelling and whitespace. Only canonical base64 payloads are factored out.
export function pack(db: DatabaseSync, id: string, version: number, json: string) {
  if (!/data:image\//i.test(json)) return json;
  let nonce = randomUUID();
  while (json.includes(nonce)) nonce = randomUUID();
  const seen = new Set<string>();
  const compact = json.replace(/(data:image\/[\w.+-]+;base64,)([a-z0-9+/]+={0,2})(?=\\*")/gi,
    (full: string, prefix: string, encoded: string) => {
      const bytes = Buffer.from(encoded, "base64");
      if (!bytes.length || bytes.toString("base64") !== encoded) return full;
      const digest = hash(bytes);
      if (!seen.has(digest)) {
        db.prepare("INSERT INTO work_images VALUES (?, ?, ?) ON CONFLICT(hash) DO NOTHING").run(digest, encoded, bytes.length);
        db.prepare("INSERT INTO work_image_refs VALUES (?, ?, ?)").run(id, version, digest);
        seen.add(digest);
      }
      return prefix + nonce + digest;
    });
  // A stored envelope is an array, impossible for a valid user body. On the wire it is always unpacked.
  return seen.size ? JSON.stringify([id, nonce, compact]) : json;
}

export function unpack(db: DatabaseSync, id: string, version: number, json: string): string {
  if (!json.startsWith("[")) return json;
  const [owner, nonce, compact] = JSON.parse(json);
  if (owner !== id || typeof nonce !== "string" || !/^[0-9a-f-]{36}$/.test(nonce) || typeof compact !== "string") invalid();
  const rows = db.prepare(`SELECT hash,data,bytes FROM work_image_refs JOIN work_images USING(hash)
    WHERE id=? AND version=?`).all(id, version);
  const images = new Map<string, string>();
  for (const row of rows) {
    const binary = Buffer.from(String(row.data), "base64");
    if (binary.length !== row.bytes || hash(binary) !== row.hash || binary.toString("base64") !== row.data) invalid();
    images.set(String(row.hash), String(row.data));
  }
  const used = new Set<string>();
  const full = compact.replace(new RegExp(nonce + "([a-f0-9]{64})", "g"), (_: string, digest: string) => {
    used.add(digest);
    return images.get(digest) ?? invalid();
  });
  if (!used.size || used.size !== images.size || full.includes(nonce)) invalid();
  return full;
}

export function stats(db: DatabaseSync) {
  const images = db.prepare("SELECT count(*) AS n,sum(bytes) AS raw,sum(length(data)) AS encoded FROM work_images").get();
  return {
    uniqueImages: Number(images?.n ?? 0), references: Number(db.prepare("SELECT count(*) AS n FROM work_image_refs").get()?.n),
    rawBytes: Number(images?.raw ?? 0), encodedBytes: Number(images?.encoded ?? 0),
  };
}

export function pruneUnreferenced(db: DatabaseSync) {
  db.exec("DELETE FROM work_images WHERE hash NOT IN (SELECT hash FROM work_image_refs)");
}
