import { assertBenchmarkEditionMatrixUpdate, benchmarkEditionSourceUtf8, createBenchmarkEditionMatrixWork,
  readBenchmarkEditionMatrixWork, writeBenchmarkEditionMatrixWork, type BenchmarkEditionMatrixSelection }
  from "../../../shared/charts/benchmark-edition-matrix-work";
import { benchmarkEditionGalleryTargetInput, benchmarkEditionGalleryTokens } from "../../../shared/matrix-benchmark-edition-work";
import type { Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { joinedHeaders } from "../work-session-headers";
import { activeLinkedWork, linkedAttempt, type LinkedAttempt } from "../studio/_matrix/studio-linked-work";
import { proveStudioBenchmarkEditionHead, submitStudioBenchmarkEditionItem } from "../studio/_matrix/studio-benchmark-edition-work";
import { ProtectedMatrixSaveUnconfirmed, ProtectedMatrixWriteRefused } from "../studio/_matrix/studio-protected-matrix-transport";
import { WorkConflict, workClient } from "../studio/work-client";

export type BenchmarkEditionCopyCapture = {
  library: string; item: Item; selection: BenchmarkEditionMatrixSelection;
};
export type BenchmarkEditionCopyReceipt = { id: string; version: number; preservedEdits: boolean };

export async function prepareGalleryBenchmarkEditionCopy(capture: BenchmarkEditionCopyCapture, stillCurrent: () => boolean):
  Promise<LinkedAttempt<BenchmarkEditionCopyReceipt> & { id: string; operationId: string }> {
  const { library, item } = capture;
  const { id: sourceId, version, body } = item, raw = body.document;
  const { editionOrdinals, metricOrdinals, rowOrdinals } = capture.selection;
  // Freeze all three selection axes before awaiting any digest or connector call.
  const selection: BenchmarkEditionMatrixSelection = { ...capture.selection, editionOrdinals: [...editionOrdinals],
    metricOrdinals: [...metricOrdinals], rowOrdinals: [...rowOrdinals] };
  const current = () => joinedHeaders()["X-WildBench-Library"] === library && stillCurrent();
  const changed = "原库、原作品版本或完整指标对和原行框选已变化，请重新核对。";
  const check = () => { if (!current()) throw new WorkConflict(changed); };
  if (!validId(library) || !validId(sourceId) || body.id !== sourceId || body.kind !== "chart" ||
      !Number.isSafeInteger(version) || version < 1 || typeof raw !== "string") throw new WorkConflict(changed);
  check();
  benchmarkEditionSourceUtf8(raw);
  const rawSha256 = await storageDigest(raw);
  check();
  if (!rawSha256) throw new WorkConflict("不能核对原版图的 UTF-8 字节。");
  const initial = createBenchmarkEditionMatrixWork(raw, { library, id: sourceId, version, rawSha256 }, selection);
  const document = writeBenchmarkEditionMatrixWork(initial);
  const { id, operationId } = benchmarkEditionGalleryTokens(await storageDigest(benchmarkEditionGalleryTargetInput(initial)));
  check();
  if (id === sourceId) throw new WorkConflict("目标与源图标识冲突，没有写入。");

  async function verify() {
    try {
      const confirmed = await proveStudioBenchmarkEditionHead(library, id, current, head => {
        if (head.version === 1) return head.body.document === document;
        // Existing later edits are allowed, never overwritten or rebound.
        assertBenchmarkEditionMatrixUpdate(initial, readBenchmarkEditionMatrixWork(head.body.document));
        return true;
      }, { acceptedVersion: 1, operationId });
      return { id, version: confirmed.version, preservedEdits: confirmed.version > 1 };
    } catch (cause) {
      throw new ProtectedMatrixSaveUnconfirmed("未核实版本并排副本（记录 " + id.slice(-8) + "）；只核对原操作，不会另建。", { cause });
    }
  }

  return { id, operationId, ...linkedAttempt(async () => {
    check();
    const before = await joinedDirectory();
    check();
    if (before.some(row => row.id === id)) return verify();
    if (activeLinkedWork(before, sourceId, "chart")?.version !== version) throw new WorkConflict(changed);
    const source = await workClient.read(sourceId);
    check();
    if (source?.id !== sourceId || source.body?.id !== sourceId || source.body.kind !== "chart" ||
        source.version !== version || source.body.document !== raw) throw new WorkConflict(changed);
    const latest = await joinedDirectory();
    check();
    if (latest.some(row => row.id === id)) return verify();
    if (activeLinkedWork(latest, sourceId, "chart")?.version !== version) throw new WorkConflict(changed);
    try { await submitStudioBenchmarkEditionItem(library, { id, version: 0, body: { id, kind: "matrix", document } }, operationId, current); }
    catch (error) { if (current() && error instanceof ProtectedMatrixWriteRefused) throw error; }
    return verify();
  }, verify) };
}
