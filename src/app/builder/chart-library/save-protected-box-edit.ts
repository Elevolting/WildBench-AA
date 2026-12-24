import { readProtectedBoxDocument, serializeProtectedBoxDocument, type ProtectedBoxDocument } from "../../../shared/charts/protected-box-document";
import { sameDocumentValue } from "../../../shared/document-json";
import { itemsRoute, normalizeDocument, type Item } from "../../../shared/work-items";
import { apiPrefix } from "../../../shared/import-api";
import { validId } from "../../../shared/work-library";
import { storageDigest } from "../storage-receipts";
import { joinedHeaders } from "../work-session-headers";
import { WorkConflict, workClient } from "../studio/work-client";

type Transport = {
  library: () => string | undefined;
  read: (id: string) => Promise<Item>;
  digest: (text: string) => Promise<string | null>;
  put: (base: Item, document: string, operationId: string, verify: () => void) => Promise<Item>;
};

const api: Transport = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  read: workClient.read,
  digest: storageDigest,
  async put(base, document, operationId, verify) {
    verify();
    // This is a validated private-work envelope, not a public chart download.
    // The generic save helper normalizes ordinary chart JSON only.
    const normalized = normalizeDocument("chart", document, "private-work");
    const headers = { ...joinedHeaders(), "Content-Type": "application/json" };
    verify();
    // One outbound write only. An uncertain response is reconciled by the
    // exact read below, not a generic transport retry.
    const response = await fetch(apiPrefix + itemsRoute + "/" + encodeURIComponent(base.id), {
      method: "PUT", headers, cache: "no-store", signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ body: { ...base.body, id: base.id, document: normalized },
        baseVersion: base.version, operationId }),
    });
    if (!response.ok) throw new WorkConflict("保护箱线未确认写入。");
    const receipt = await response.json() as { snapshot: Item };
    return receipt.snapshot;
  },
};

function unchangedOrigin(initial: ProtectedBoxDocument, next: ProtectedBoxDocument): boolean {
  if (!sameDocumentValue(initial.privateOrigin, next.privateOrigin)) return false;
  const old = initial.document.spec, updated = next.document.spec;
  if (!sameDocumentValue(old.measure, updated.measure) ||
      !sameDocumentValue(old.whiskerPercentiles, updated.whiskerPercentiles) ||
      old.description !== updated.description || old.source !== updated.source || old.referenceUrl !== updated.referenceUrl) return false;
  const byId = new Map(old.rows.map(row => [row.targetRowId, row.value]));
  return old.rows.length === updated.rows.length && updated.rows.every(row => {
    const prior = byId.get(row.targetRowId);
    return prior?.name === row.value.name && prior.provider === row.value.provider;
  });
}

/** Explicit existing-work save. A protected chart must never go through the
 * ordinary merge, which would materialize a bare chart's libraryAppearance. */
export async function saveProtectedBoxEdit(base: Item, next: ProtectedBoxDocument, library: string,
  stillCurrent: () => boolean, transport: Transport = api): Promise<Item> {
  const conflict = () => new WorkConflict("受保护箱线的原作品或版本已变化，请重新核对；未覆盖其他修改。");
  const verify = () => {
    if (!stillCurrent() || transport.library() !== library) throw conflict();
  };
  verify();
  if (!validId(base.id) || base.body.id !== base.id || base.body.kind !== "chart" ||
      !Number.isSafeInteger(base.version) || base.version < 1) throw conflict();
  const prior = readProtectedBoxDocument(base.body.document);
  const before = serializeProtectedBoxDocument(prior);
  const document = serializeProtectedBoxDocument(next);
  if (!unchangedOrigin(prior, readProtectedBoxDocument(document))) throw new WorkConflict("受保护箱线不能更改原指标、尾须或来源行映射。");
  function isExact(item: Item, version: number, content: string): boolean {
    if (item.id !== base.id || item.body.id !== base.id || item.body.kind !== "chart" || item.version !== version) return false;
    try { return serializeProtectedBoxDocument(readProtectedBoxDocument(item.body.document)) === content; }
    catch { return false; }
  }
  const current = await transport.read(base.id);
  verify();
  // A lost response may have stored this exact one revision; do not write again.
  if (isExact(current, base.version + 1, document)) return current;
  if (!isExact(current, base.version, before)) throw conflict();
  if (document === before) return current;
  const digest = await transport.digest(JSON.stringify(["protected-box-edit-v1", library, base.id, base.version, document]));
  verify();
  if (!digest || !/^[a-f0-9]{64}$/.test(digest) || !validId("box-edit-" + digest)) throw new Error("无法分配稳定的箱线操作标识。");
  const operationId = "box-edit-" + digest;
  try {
    const saved = await transport.put(current, document, operationId, verify);
    verify();
    if (isExact(saved, base.version + 1, document)) return saved;
  } catch { /* Only re-read the exact work; never try to overwrite a newer head. */ }
  verify();
  const checked = await transport.read(base.id);
  verify();
  if (isExact(checked, base.version + 1, document)) return checked;
  throw conflict();
}
