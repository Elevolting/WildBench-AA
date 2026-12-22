import { assertRawMetricMatrixWorkUnchanged, makeRawMetricMatrixWorkDocument, readRawMetricMatrixWorkDocument,
  writeRawMetricMatrixWorkDocument } from "../../../shared/charts/raw-metric-matrix-work";
import { rawMetricMatrixTargetInput, rawMetricMatrixTokens } from "../../../shared/matrix-raw-metric-work";
import { validId } from "../../../shared/work-library";
import type { RawMetricCopyConfirmation } from "../raw-metric-matrix-browser-model";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { activeLinkedWork, linkedAttempt, type LinkedAttempt } from "../studio/_matrix/studio-linked-work";
import { proveStudioRawMetricHead, RawMetricSaveUnconfirmed, RawMetricWriteRefused, submitStudioRawMetricItem }
  from "../studio/_matrix/studio-raw-metric-work";
import { WorkConflict, workClient } from "../studio/work-client";
import { joinedHeaders } from "../work-session-headers";

type Created = { id: string; version: number };

export async function prepareGalleryRawMetricCopy(confirmation: RawMetricCopyConfirmation, stillCurrent: () => boolean):
  Promise<LinkedAttempt<Created> & { id: string; operationId: string }> {
  const { kind, library, item, privateWire } = confirmation;
  const { id: sourceId, version: sourceVersion, body } = item;
  const sourceRaw = body.document, picked = Array.from(confirmation.originalIndices);
  const changed = "原工作库、图表版本或本次所选原值已变化，请重新打开核对。";
  const current = () => joinedHeaders()["X-WildBench-Library"] === library && stillCurrent();
  const check = () => { if (!current()) throw new WorkConflict(changed); };
  if (!validId(library) || !validId(sourceId) || body.id !== sourceId || body.kind !== "chart" || typeof sourceRaw !== "string" ||
      !Number.isSafeInteger(sourceVersion) || sourceVersion < 1) throw new WorkConflict(changed);
  check();
  const planned = await makeRawMetricMatrixWorkDocument(kind, { library, id: sourceId, version: sourceVersion, raw: sourceRaw }, picked);
  check();
  const document = writeRawMetricMatrixWorkDocument(planned);
  if (document !== privateWire) throw new WorkConflict("确认的私有原值正文与源图或稳定框选不同，未写入。");
  const digest = await storageDigest(rawMetricMatrixTargetInput(planned));
  check();
  if (!digest) throw new WorkConflict("不能取得独立原值作品标识。");
  const { id, operationId } = rawMetricMatrixTokens(digest);
  if (id === sourceId) throw new WorkConflict("目标与原图标识冲突，未写入。");

  async function verify() {
    try {
      const verified = await proveStudioRawMetricHead(library, id, current, head => {
        if (head.version === 1) return head.body.document === document;
        assertRawMetricMatrixWorkUnchanged(planned, readRawMetricMatrixWorkDocument(head.body.document));
        return true;
      }, { version: 1, operationId });
      return { id, version: verified.version };
    } catch (cause) {
      // The source becoming stale does not prove the earlier PUT failed.
      throw new RawMetricSaveUnconfirmed("原值副本尚未核实（记录 " + id.slice(-8) + "），只读核对，不会另建。", { cause });
    }
  }

  return { id, operationId, ...linkedAttempt(async () => {
    check();
    const before = await joinedDirectory();
    check();
    if (before.some(row => row.id === id)) return verify();
    if (activeLinkedWork(before, sourceId, "chart")?.version !== sourceVersion) throw new WorkConflict(changed);
    const source = await workClient.read(sourceId);
    check();
    if (source?.id !== sourceId || source.body?.id !== sourceId || source.body.kind !== "chart" ||
        source.version !== sourceVersion || source.body.document !== sourceRaw) throw new WorkConflict(changed);
    const latest = await joinedDirectory();
    check();
    if (latest.some(row => row.id === id)) return verify();
    if (activeLinkedWork(latest, sourceId, "chart")?.version !== sourceVersion) throw new WorkConflict(changed);
    try { await submitStudioRawMetricItem(library, { id, version: 0, body: { id, kind: "matrix", document } }, operationId, current); }
    catch (error) { if (current() && error instanceof RawMetricWriteRefused) throw error; }
    return verify();
  }, verify) };
}
