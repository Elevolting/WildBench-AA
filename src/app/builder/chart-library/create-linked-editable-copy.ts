import { assertLinkedMatrixWorkSourceUnchanged, linkedGalleryTargetInput, linkedGalleryTokens, makeLinkedMatrixWorkDocument,
  readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument } from "../../../shared/matrix-linked-work";
import type { Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { activeLinkedWork, linkedAttempt, LinkedSaveUnconfirmed, LinkedWriteRefused,
  proveStudioLinkedHead, submitStudioLinkedItem, type LinkedAttempt } from "../studio/_matrix/studio-linked-work";
import { WorkConflict, workClient } from "../studio/work-client";
import { joinedHeaders } from "../work-session-headers";

export interface GalleryLinkedSelection {
  library: string;
  item: Item;
  originalIndices: readonly number[];
}

type Target = { id: string; version: number };

/** Prepare an explicit whole-series selection. The exact live source is also
 * rechecked in the server's save transaction, not authorized by this preflight alone. */
export async function prepareGalleryLinkedCopy(selection: GalleryLinkedSelection, stillCurrent: () => boolean):
  Promise<LinkedAttempt<Target> & { id: string; operationId: string }> {
  const { library, item } = selection;
  const { id: sourceId, version: sourceVersion, body } = item;
  const sourceRaw = body.document;
  const selected = Array.from(selection.originalIndices);
  const changed = "原工作库、档位图或已选择的整组记录已变化，请重开并核对。";
  const current = () => joinedHeaders()["X-WildBench-Library"] === library && stillCurrent();
  function check() { if (!current()) throw new WorkConflict(changed); }
  if (!validId(library) || !validId(sourceId) || body.id !== sourceId || body.kind !== "chart" ||
      !Number.isSafeInteger(sourceVersion) || sourceVersion < 1 || typeof sourceRaw !== "string") throw new WorkConflict(changed);
  check();

  const linked = await makeLinkedMatrixWorkDocument({ library, id: sourceId, version: sourceVersion, raw: sourceRaw }, selected);
  check();
  const document = writeLinkedMatrixWorkDocument(linked);
  const hash = await storageDigest(linkedGalleryTargetInput(linked));
  check();
  if (!hash) throw new WorkConflict("无法核对独立档位副本标识。");
  const { id, operationId } = linkedGalleryTokens(hash);
  if (id === sourceId) throw new WorkConflict("未取得独立档位副本标识。");
  const uncertain = "未能核实档位副本（记录 " + id.slice(-8) + "）。请从原库只读核对，不会另建。";
  async function verify() {
    try {
      const saved = await proveStudioLinkedHead(library, id, current, head => {
        if (head.version === 1) return head.body.document === document;
        // An already edited copy is still the very same confirmed origin; the
        // exact original operation must be recorded at revision 1.
        assertLinkedMatrixWorkSourceUnchanged(linked, readLinkedMatrixWorkDocument(head.body.document));
        return true;
      }, { version: 1, operationId });
      return { id, version: saved.version };
    } catch (issue) {
      check();
      throw new LinkedSaveUnconfirmed(uncertain, { cause: issue });
    }
  }

  return { id, operationId, ...linkedAttempt(async () => {
    check();
    const listed = await joinedDirectory();
    check();
    if (listed.some(row => row.id === id)) return verify();
    if (activeLinkedWork(listed, sourceId, "chart")?.version !== sourceVersion) throw new WorkConflict(changed);
    const source = await workClient.read(sourceId);
    check();
    if (source?.id !== sourceId || source.body?.id !== sourceId || source.body.kind !== "chart" ||
        source.version !== sourceVersion || source.body.document !== sourceRaw) throw new WorkConflict(changed);
    const latest = await joinedDirectory();
    check();
    if (latest.some(row => row.id === id)) return verify();
    if (activeLinkedWork(latest, sourceId, "chart")?.version !== sourceVersion) throw new WorkConflict(changed);
    try {
      await submitStudioLinkedItem(library, { id, version: 0, body: { id, kind: "matrix", document } }, operationId, current);
    } catch (issue) {
      check();
      if (issue instanceof LinkedWriteRefused) throw issue;
      // The single write may have committed; neither this attempt nor a read-only
      // reconciliation sends another PUT. The stable tokens also dedupe across tabs.
    }
    return verify();
  }, verify) };
}
