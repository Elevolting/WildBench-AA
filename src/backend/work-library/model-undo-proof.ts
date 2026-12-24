import { isDeepStrictEqual } from "node:util";
import { modelIdentityKey, parseCustomData } from "../../shared/model-card-records";
import type { DatabaseSync } from "./database";

const maxAdvance = 64;
const maxBytes = 8 * 1024 * 1024;

// A custom ID is derived from provider + name and can be reused. Include an
// entry even for an absent optional field, so a missing card cannot match a
// cleared field. Treat overrides and the fields they mask as one unit.
function project(raw: string) {
  const body = JSON.parse(raw);
  if (body?.id !== "workspace-models" || body.kind !== "asset" ||
      (body.catalogRemoved !== undefined && body.catalogRemoved !== false)) return null;
  const { modelLibrary } = JSON.parse(body.document);
  if (typeof modelLibrary !== "string") return null;
  const data = parseCustomData(modelLibrary);
  const owners = new Map(data.models.map(model => [modelIdentityKey(model), model.id]));
  const fields = new Map<string, string>();
  for (const { id, details } of data.models) {
    const override = data.descriptions[id];
    fields.set("description:" + id, JSON.stringify([details?.description, override?.summary]));
    fields.set("purpose:" + id, JSON.stringify([details?.purpose, override?.useCase]));
    fields.set("version:" + id, JSON.stringify([details?.version]));
    fields.set("source:" + id, JSON.stringify([details?.sourceUrl, details?.sourceKind]));
  }
  const ids = new Set(owners.values());
  for (const [id, entry] of Object.entries(data.descriptions)) {
    if (ids.has(id)) continue;
    if (entry?.summary !== undefined) fields.set("summary:" + id, entry.summary);
    if (entry?.useCase !== undefined) fields.set("useCase:" + id, entry.useCase);
  }
  for (const key of new Set([...owners.keys(), ...Object.keys(data.colors)])) {
    fields.set("color:" + key, JSON.stringify([owners.get(key), data.colors[key]]));
  }
  return { fields, owners };
}

// One read snapshot pins the original receipt and the requested active head.
// The client still must CAS against that head. No catalog, model identifier,
// field value or prior revision is returned by this proof.
export function modelUndoProof(db: DatabaseSync, operation: string, from: number, to: number): boolean {
  if (![from, to].every(v => Number.isSafeInteger(v) && v > 0) ||
      to < from || to - from > maxAdvance || (from === 1 && to !== from) ||
      operation.startsWith("studio-asset-edit-")) return false;
  const start = from === to ? from : from - 1;
  const rows = db.prepare(`SELECT r.version,r.operation_id,
      CASE WHEN c.version<>a.version AND length(CAST(r.body AS BLOB))<=? THEN r.body END AS body
    FROM work_catalog c
    JOIN revisions a ON a.id=c.id AND a.version=? AND a.operation_id=?
    JOIN revisions r ON r.id=c.id AND r.version BETWEEN ? AND c.version
    WHERE c.id='workspace-models' AND c.kind='asset' AND c.trashed=0 AND c.version=?
      AND c.version=(SELECT max(version) FROM revisions WHERE id=c.id)
    ORDER BY r.version`).iterate(maxBytes, from, operation, start, to);
  let previous: ReturnType<typeof project> = null;
  let seen = 0, remaining = maxBytes;
  const expected = new Map<string, string | undefined>();
  for (const row of rows) {
    if (typeof row.version !== "number" || row.version !== start + seen) return false;
    seen++;
    if (from === to) return true; // No concurrent change. Never hydrate the catalog here.
    if (typeof row.body !== "string" || (remaining -= Buffer.byteLength(row.body)) < 0 ||
        (row.version >= from && String(row.operation_id).startsWith("trash:"))) return false;
    const state = project(row.body);
    if (!state) return false;
    if (row.version < from) previous = state;
    else if (row.version === from) {
      // A create, rename or removal needs the exact original head. Only
      // field edits can commute with intervening revisions.
      if (!previous || !isDeepStrictEqual(previous.owners, state.owners)) return false;
      for (const key of new Set([...previous.fields.keys(), ...state.fields.keys()])) {
        const value = state.fields.get(key);
        if (previous.fields.get(key) !== value) expected.set(key, value);
      }
      if (!expected.size) return false;
    } else {
      // Check every intervening version, not just the final spelling (ABA).
      // A two-field submission is one edit: never approve a partial rollback.
      for (const [key, value] of expected) if (state.fields.get(key) !== value) return false;
    }
  }
  return seen === to - start + 1;
}
