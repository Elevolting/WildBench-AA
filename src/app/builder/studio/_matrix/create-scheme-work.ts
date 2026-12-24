import { serializeMatrixDraft, type MatrixDraft } from "../../../../shared/matrix-document";
import { normalizeDocument, type Item } from "../../../../shared/work-items";
import { validId, type WorkSummary } from "../../../../shared/work-library";
import { joinedDirectory } from "../../joined-item";
import { storageDigest } from "../../storage-receipts";
import { joinedHeaders } from "../../work-session-headers";
import { workClient } from "../work-client";

export interface SchemeSource {
  library: string;
  id: string;
  version: number;
  raw: string;
}

const api = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  list: joinedDirectory,
  read: workClient.read,
  save: workClient.save,
};

// A scheme creates a new work. Never use a matrix cell intent, merge-by-position,
// or switch the active matrix on a late receipt. Repeating the same explicit action
// on the same saved source resolves to the same target, including after a restart.
export async function createSchemeWork(source: SchemeSource, draft: MatrixDraft,
    stillCurrent: () => boolean) {
  if (!source.library || !validId(source.id) || !Number.isSafeInteger(source.version) || source.version < 1 ||
      !draft.rowIds || !draft.columnIds) throw new Error("请先保存带有行列标识的原矩阵。");
  function check() {
    if (api.library() !== source.library || !stillCurrent()) throw new Error("工作库或原矩阵已变更，请重新核对。");
  }
  function active(list: WorkSummary[], target: string, version: number) {
    const found = list.filter(item => item.id === target);
    return found.length === 1 && found[0].kind === "matrix" && found[0].trashed === false && found[0].version === version;
  }
  function matches(item: Item, target: string, version: number, raw: string) {
    return item.id === target && item.version === version && item.body.id === target &&
      item.body.kind === "matrix" && normalizeDocument("matrix", item.body.document) === raw;
  }

  check();
  // Materialize omitted presentation/artwork before hashing: the client normalizes
  // the payload again and a first pass can append these defaults in another order.
  const filled = normalizeDocument("matrix", serializeMatrixDraft(draft));
  const document = normalizeDocument("matrix", filled);
  const digest = await storageDigest(JSON.stringify(["matrix-scheme-v1", source.library, source.id, source.version, document]));
  if (!digest) throw new Error("无法核对新作品标识。");
  const id = "work-" + digest;
  const operationId = "scheme-" + digest;
  if (id === source.id || !validId(id) || !validId(operationId)) throw new Error("无法分配独立作品标识。");
  check();
  const before = await api.list();
  check();
  const stale = "原矩阵已更新或不在作品库，请先刷新核对。";
  if (!active(before, source.id, source.version)) throw new Error(stale);
  const original = await api.read(source.id);
  check();
  if (!matches(original, source.id, source.version, normalizeDocument("matrix", source.raw))) throw new Error(stale);
  const current = await api.list();
  check();
  if (!active(current, source.id, source.version)) throw new Error(stale);

  const uncertain = "未能核对新作品 " + id + "。请检查作品库；按相同方案和原版本重试不会另建一份。";
  if (!before.some(item => item.id === id) && !current.some(item => item.id === id)) {
    const target: Item = { id, version: 0, body: { id, kind: "matrix", document } };
    try {
      // Stop the generic retry on a lost ACK. Read this exact ID instead.
      await api.save(target, document, { operationId, verify: () => { throw new Error(uncertain); } });
    } catch {
      // Even a rejected write can race a concurrent identical create. Only a
      // separate read of the exact active version can confirm the result.
    }
  }
  const switched = "可能已在原库建立新作品，请回原库核对 " + id + "。";
  function confirmScope() {
    if (api.library() !== source.library || !stillCurrent()) throw new Error(switched);
  }
  confirmScope();
  try {
    const item = await api.read(id);
    check();
    if (!matches(item, id, 1, document)) throw new Error(uncertain);
    const after = await api.list();
    check();
    if (!active(after, id, 1)) throw new Error(uncertain);
    return { id, version: 1, sourceChanged: !active(after, source.id, source.version) };
  } catch (cause) {
    confirmScope();
    throw new Error(uncertain, { cause });
  }
}
