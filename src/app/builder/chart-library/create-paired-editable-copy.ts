import { planPairedGalleryCreation } from "../../../shared/charts/paired-gallery-copy-proof";
import { readProtectedPairedMatrix } from "../../../shared/charts/paired-matrix-copy";
import { assertPairedMatrixWorkUnchanged } from "../../../shared/matrix-paired-work";
import type { Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { activePairedWork, pairedAttempt, PairedSaveUnconfirmed, PairedWriteRefused, proveStudioPairedHead,
  submitStudioPairedItem, type PairedAttempt } from "../studio/_matrix/studio-paired-work";
import { WorkConflict, workClient } from "../studio/work-client";
import { joinedHeaders } from "../work-session-headers";

export interface GalleryPairedSelection { library: string; item: Item; originalIndices: readonly number[] }
type Target = { id: string; version: 1; headVersion: number };

class AwaitPairedDigest extends Error {
  constructor(readonly key: string) { super(); }
}

/** Bridge the existing synchronous proof to browser Web Crypto. Cache exact
 * transcripts as requested by the proof (raw source, axes, target; no
 * duplicate hashing rules or private hash implementation in the browser).
 */
async function planGalleryPaired(selection: GalleryPairedSelection, check: () => void) {
  const { library, item, originalIndices } = selection;
  const source = { library, id: item.id, version: item.version,
    body: { id: item.body.id, kind: item.body.kind, document: item.body.document }, trashed: false };
  const rows = Array.from(originalIndices);
  const known = new Map<string, string>();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (let pass = 0; pass <= 3; pass++) {
    check();
    try {
      return planPairedGalleryCreation(library, source, { left: 0, right: 1 }, rows, bytes => {
        const key = decoder.decode(bytes), digest = known.get(key);
        if (!digest) throw new AwaitPairedDigest(key);
        return digest;
      });
    } catch (issue) {
      if (!(issue instanceof AwaitPairedDigest) || pass === 3) throw issue;
      const digest = await storageDigest(issue.key);
      check();
      if (!digest) throw new WorkConflict("无法核对配对副本的稳定标识。");
      known.set(issue.key, digest);
    }
  }
  throw new WorkConflict("无法生成完整的配对来源证明。");
}

export async function prepareGalleryPairedCopy(selection: GalleryPairedSelection, stillCurrent: () => boolean):
  Promise<PairedAttempt<Target> & { id: string; operationId: string }> {
  const { library, item } = selection;
  const { id: sourceId, version: sourceVersion, body } = item;
  const sourceRaw = body.document;
  const current = () => joinedHeaders()["X-WildBench-Library"] === library && stillCurrent();
  const changed = "原库、配对原图或原行框选已变化，请重开并核对。";
  function check() { if (!current()) throw new WorkConflict(changed); }
  if (!validId(library) || !validId(sourceId) || body.id !== sourceId || body.kind !== "chart" ||
      !Number.isSafeInteger(sourceVersion) || sourceVersion < 1) throw new WorkConflict(changed);

  const { proof, write } = await planGalleryPaired(selection, check);
  check();
  const { id, operationId } = write;
  const original = readProtectedPairedMatrix(write.body.document);
  async function verify(): Promise<Target> {
    try {
      const live = await proveStudioPairedHead(library, id, current, head => {
        if (head.version === 1) return head.body.document === write.body.document;
        assertPairedMatrixWorkUnchanged(original, readProtectedPairedMatrix(head.body.document));
        return true;
      }, { version: 1, operationId });
      return { id, version: 1, headVersion: live.version };
    } catch (issue) {
      check();
      throw new PairedSaveUnconfirmed("尚不能核实本次配对初建。只读核对，不会重新提交。", { cause: issue });
    }
  }

  return { id, operationId, ...pairedAttempt(async () => {
    check();
    const before = await joinedDirectory();
    check();
    if (before.some(row => row.id === id)) return verify();
    if (activePairedWork(before, sourceId, "chart")?.version !== sourceVersion) throw new PairedWriteRefused(changed);
    const active = await workClient.read(sourceId);
    check();
    if (active?.id !== sourceId || active.body?.id !== sourceId || active.body.kind !== "chart" ||
        active.version !== sourceVersion || active.body.document !== sourceRaw) throw new PairedWriteRefused(changed);
    const after = await joinedDirectory();
    check();
    if (after.some(row => row.id === id)) return verify();
    if (activePairedWork(after, sourceId, "chart")?.version !== sourceVersion) throw new PairedWriteRefused(changed);
    try { await submitStudioPairedItem(library, { id, version: 0, body: write.body }, operationId, current, proof); }
    catch (issue) {
      check();
      if (issue instanceof PairedWriteRefused) throw issue;
    }
    return verify();
  }, verify) };
}
