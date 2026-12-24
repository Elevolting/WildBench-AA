import { activeWork, singleWrite, type WorkAttempt } from "../../work-attempt";
import { protectedLinkedChartTargetInput, protectedLinkedChartTokens } from "../../../../shared/charts/chart-work-document";
import { assertProtectedLinkedUpdate, createProtectedLinkedDocument, readProtectedLinkedDocument, serializeProtectedLinkedDocument }
  from "../../../../shared/charts/protected-linked-document";
import type { Item } from "../../../../shared/work-items";
import { validId } from "../../../../shared/work-library";
import { ProtectedLinkedChartSaveUnconfirmed, ProtectedLinkedChartWriteRefused, proveProtectedLinkedChartHead,
  submitProtectedLinkedChartItem } from "../../chart-library/protected-linked-chart-work";
import { joinedDirectory } from "../../joined-item";
import { storageDigest } from "../../storage-receipts";
import { joinedHeaders } from "../../work-session-headers";
import { WorkConflict } from "../work-client";
import { readStudioLinkedItem } from "./studio-linked-work";

export interface LinkedGalleryReverseSelection {
  library: string;
  item: Item;
  selectedStableRowIds: readonly string[];
}
type LinkedGalleryTarget = { id: string; version: number };

/** Prepare only from the agreed saved private matrix. The store repeats the
 * exact UTF-8 and complete-series proof with its active matrix in the write transaction. */
export async function prepareLinkedGalleryReverseCopy(selection: LinkedGalleryReverseSelection, stillCurrent: () => boolean):
  Promise<WorkAttempt<LinkedGalleryTarget> & { id: string; operationId: string }> {
  const { library, item } = selection;
  const { id: sourceId, version: sourceVersion, body } = item;
  const sourceRaw = body.document;
  const picked = Array.from(selection.selectedStableRowIds);
  const changed = "原档位矩阵、工作库或完整系列框选已变化，请重新读取核对。";
  const current = () => stillCurrent() && joinedHeaders()["X-WildBench-Library"] === library;
  function check() { if (!current()) throw new WorkConflict(changed); }
  if (!validId(library) || !validId(sourceId) || body.id !== sourceId || body.kind !== "matrix" ||
      typeof sourceRaw !== "string" || !Number.isSafeInteger(sourceVersion) || sourceVersion < 1) throw new WorkConflict(changed);
  check();
  const planned = await createProtectedLinkedDocument({ library, id: sourceId, version: sourceVersion, raw: sourceRaw }, picked);
  check();
  const document = serializeProtectedLinkedDocument(planned);
  const digest = await storageDigest(protectedLinkedChartTargetInput(planned));
  check();
  if (!digest) throw new WorkConflict("未取得原生档位图的独立记录标识。");
  const { id, operationId } = protectedLinkedChartTokens(digest);
  if (id === sourceId || id === planned.privateOrigin.nativeSource.id) throw new WorkConflict("副本与已有来源身份冲突，未创建。");

  async function verify() {
    try {
      const saved = await proveProtectedLinkedChartHead(library, id, current, head => {
        if (head.version === 1) return head.body.document === document;
        assertProtectedLinkedUpdate(planned, readProtectedLinkedDocument(head.body.document));
        return true;
      }, { version: 1, operationId });
      return { id, version: saved.version };
    } catch (issue) {
      check();
      throw new ProtectedLinkedChartSaveUnconfirmed("未核实原生档位副本（记录 " + id.slice(-8) +
        "）。请从原库只读核对，不会再次创建。", { cause: issue });
    }
  }

  return { id, operationId, ...singleWrite(async () => {
    check();
    const before = await joinedDirectory();
    check();
    if (before.some(row => row.id === id)) return verify();
    if (activeWork(before, sourceId, "matrix")?.version !== sourceVersion) throw new WorkConflict(changed);
    const source = await readStudioLinkedItem(library, sourceId, current);
    check();
    if (source.id !== sourceId || source.body.id !== sourceId || source.body.kind !== "matrix" ||
        source.version !== sourceVersion || source.body.document !== sourceRaw) throw new WorkConflict(changed);
    const latest = await joinedDirectory();
    check();
    if (latest.some(row => row.id === id)) return verify();
    if (activeWork(latest, sourceId, "matrix")?.version !== sourceVersion) throw new WorkConflict(changed);
    try {
      await submitProtectedLinkedChartItem(library, { id, version: 0, body: { id, kind: "chart", document } }, operationId, current);
    } catch (issue) {
      check();
      if (issue instanceof ProtectedLinkedChartWriteRefused) throw issue;
      // The write may have committed; this attempt's only next action is a read.
    }
    return verify();
  }, verify) };
}
