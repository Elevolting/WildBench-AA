import { createHash } from "node:crypto";
import { readAsset } from "../../shared/work-items";
import { unpack } from "./images";
import type { DatabaseSync, SaveRequest, Snapshot } from "./store";

const token = /^provider-(?:([0-9a-f]{64})-)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fields = ["alias", "color", "logo"] as const;
const maxBytes = 8 * 1024 * 1024;

function matches(operation: string, batch: string) {
  const found = token.exec(operation);
  return !!found && (found[1] ?? "") === batch;
}

function project(id: string, body: Record<string, unknown>) {
  if (body?.id !== id || body.kind !== "asset" || typeof body.document !== "string" ||
      (body.catalogRemoved !== undefined && typeof body.catalogRemoved !== "boolean")) return null;
  const asset = readAsset(body.document);
  if (asset.modelLibrary !== undefined) return null;
  return { name: asset.name, alias: asset.alias, color: asset.color, removed: body.catalogRemoved === true,
    logo: JSON.stringify([asset.logo, asset.logoVariant]) };
}

// A duplicate import can be rolled back without retiring the owner. Require
// both live summaries and this exact entry (never the archived raw input).
function selected(db: DatabaseSync, id: string, batch: string, name: string) {
  if (!batch) return id === "workspace-provider-" + createHash("sha256").update(name).digest("hex");
  if (!/^legacy-[0-9a-f]{64}$/.test(id) || !/^[0-9a-f]{64}$/.test(batch)) return false;
  return !!db.prepare(`SELECT 1 FROM migration_keys k
    JOIN migration_batches owner ON owner.batch_id=k.batch_id AND owner.rolled_back=0
    JOIN migration_batches chosen ON chosen.batch_id=? AND chosen.rolled_back=0
    JOIN revisions origin ON origin.id=k.work_id AND origin.version=1
      AND origin.operation_id=('import:' || k.batch_id || ':' || k.work_id)
    JOIN json_each(owner.summary) a ON json_extract(a.value,'$.id')=k.work_id
    WHERE k.work_id=? AND json_extract(a.value,'$.status')='new'
      AND json_extract(a.value,'$.key') IN (?,?)
      AND EXISTS (SELECT 1 FROM json_each(chosen.summary) b
        WHERE json_extract(b.value,'$.key')=json_extract(a.value,'$.key')
          AND json_extract(b.value,'$.id')=k.work_id AND json_extract(b.value,'$.status') IN ('new','duplicate'))`)
    .get(batch, id, "aa-builder-custom-providers-v1:" + name, "aa-builder-custom-logos-v1:" + name);
}

// Invoked under WorkStore.save's BEGIN IMMEDIATE, before replay or CAS.
export function providerWrite(db: DatabaseSync, request: SaveRequest, batch: string | undefined,
    current: () => Snapshot | null) {
  if (batch === undefined) return !token.test(request.operationId);
  if (!db.isTransaction || !matches(request.operationId, batch) || (batch && !request.baseVersion)) return false;
  const next = project(request.id, request.body);
  if (!next || !selected(db, request.id, batch, next.name)) return false;
  const prior = current();
  return prior ? project(request.id, prior.body)?.name === next.name : !request.baseVersion && !next.removed;
}

function read<T>(db: DatabaseSync, fn: () => T) {
  db.exec("BEGIN");
  try { return fn(); } finally { db.exec("COMMIT"); }
}

export function providerReceipt(db: DatabaseSync, id: string, operation: string, batch: string) {
  if (!matches(operation, batch)) return null;
  return read(db, () => {
    const row = db.prepare(`SELECT c.version, h.body, r.version AS accepted
      FROM work_catalog c JOIN revisions h ON h.id=c.id AND h.version=c.version
      LEFT JOIN revisions r ON r.id=c.id AND r.operation_id=?
      WHERE c.id=? AND c.kind='asset' AND c.trashed=0
        AND c.version=(SELECT max(version) FROM revisions WHERE id=c.id)`).get(operation, id);
    if (!row) return null;
    const version = Number(row.version);
    const head = project(id, JSON.parse(unpack(db, id, version, String(row.body))));
    if (!head || !selected(db, id, batch, head.name)) return null;
    // catalogRemoved is an accepted soft removal, not a trashed workspace item.
    return { version, acceptedVersion: row.accepted === null ? null : Number(row.accepted) };
  });
}

// A deterministic ID and equal endpoint values are not proof of continuity.
// Pin one active head, inspect every intervening revision, and never rebase
// a creation, removal or visibility change. The final PUT still needs CAS.
export function providerProof(db: DatabaseSync, id: string, from: number, to: number,
    field: string, batch: string, operation?: string): boolean {
  const undo = field === "undo";
  if (![from, to].every(v => Number.isSafeInteger(v) && v > 0) || to < from || to - from > 64 ||
      ![...fields, "create", "remove", "undo"].includes(field) ||
      (undo && (!operation || !matches(operation, batch))) ||
      (to > from && (field === "create" || field === "remove" || (undo && from === 1)))) return false;
  return read(db, () => {
    const start = undo && from < to ? from - 1 : from;
    const rows = db.prepare(`SELECT r.version,r.operation_id,
        CASE WHEN length(CAST(r.body AS BLOB))<=? THEN r.body END AS body
      FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version BETWEEN ? AND c.version
      WHERE c.id=? AND c.kind='asset' AND c.trashed=0 AND c.version=?
        AND c.version=(SELECT max(version) FROM revisions WHERE id=c.id)
      ORDER BY r.version`).iterate(maxBytes, start, id, to);
    let expected = start, remaining = maxBytes;
    let anchor: ReturnType<typeof project> = null;
    let check = fields.filter(key => key === field);
    for (const row of rows) {
      const version = expected++;
      if (version !== row.version || typeof row.body !== "string" ||
          (undo && version === from && row.operation_id !== operation) ||
          (to > from && String(row.operation_id).startsWith("trash:"))) return false;
      const raw = unpack(db, id, version, row.body);
      if ((remaining -= Buffer.byteLength(raw)) < 0) return false;
      const state = project(id, JSON.parse(raw));
      if (!state || (to > from && state.removed)) return false;
      if (!anchor) {
        if (!selected(db, id, batch, state.name)) return false;
      } else {
        const before = anchor;
        if (state.name !== before.name) return false;
        if (undo && version === from) {
          check = fields.filter(key => state[key] !== before[key]);
          if (!check.length) return false;
        } else if (check.some(key => state[key] !== before[key])) return false;
      }
      anchor = state;
    }
    return expected === to + 1;
  });
}
