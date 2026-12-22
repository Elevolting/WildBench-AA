import { apiPrefix } from "../../../shared/import-api";
import {
  intervalGalleryAxesInput, intervalGalleryTargetInput, intervalGalleryTokens, intervalGalleryWorkDocument,
  intervalSourceIndices, readStrictIntervalGallerySource, type IntervalGallerySource,
} from "../../../shared/charts/interval-gallery-copy-proof";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode } from "../../../shared/matrix-interval-work";
import { itemsRoute, type Item } from "../../../shared/work-items";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { joinedHeaders } from "../work-session-headers";
import { readStudioMatrixItem } from "../studio/_matrix/studio-interval-work";
import { WorkConflict, workClient } from "../studio/work-client";

class IntervalCopyRefused extends Error {}

const mode = { [intervalMatrixWorkHeader]: intervalMatrixWorkMode };

async function putProtectedInterval(target: Item, operationId: string, intervalSource: IntervalGallerySource, verify: () => void) {
  const headers = { ...joinedHeaders(), ...mode, "Content-Type": "application/json" };
  verify();
  const response = await fetch(apiPrefix + itemsRoute + "/" + encodeURIComponent(target.id), {
    method: "PUT", headers, cache: "no-store", signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ baseVersion: 0, operationId, intervalSource, body: target.body }),
  });
  if (response.ok) return;
  const error = await response.json().catch(() => null);
  if (error?.error === "INTERVAL_MATRIX_SOURCE_CONFLICT") {
    throw new IntervalCopyRefused("工作库中的原区间图、版本或框选已变化；未创建，请重新打开原图核对。");
  }
  if (response.status === 403 || error?.error === "LIBRARY_CHANGED") throw new IntervalCopyRefused("未明确加入原工作库，未创建区间副本。");
  if (response.status === 400 || response.status === 422) throw new IntervalCopyRefused("区间原值或来源校验未通过，未创建副本。");
  throw new Error("未能确认区间副本回执。");
}

async function matrixCopyReceipt(id: string, operationId: string) {
  const response = await fetch(apiPrefix + itemsRoute + "/" + encodeURIComponent(id) + "/receipt", {
    headers: { ...joinedHeaders(), ...mode, "X-WildBench-Operation": operationId },
    cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return false;
  const proof = await response.json();
  return proof?.version === 1 && proof.acceptedVersion === 1;
}

const api = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  list: joinedDirectory, readChart: workClient.read, readPrivate: readStudioMatrixItem, digest: storageDigest,
  submit: putProtectedInterval, receipt: matrixCopyReceipt,
};

/** Creates a v3 work from a saved native interval chart, never a downgraded ordinary matrix. */
export async function createGalleryIntervalMatrixCopy(
  selection: { library: string; item: Item; indices?: readonly number[] }, stillCurrent: () => boolean,
  server: typeof api = api,
): Promise<{ id: string; version: 1 }> {
  const { item, library } = selection;
  const changed = "原区间图或工作库已变化，请重新核对框选。";
  if (!validId(library) || !validId(item.id) || item.id !== item.body.id || item.body.kind !== "chart" ||
      !Number.isSafeInteger(item.version) || item.version < 1) throw new WorkConflict(changed);
  function check() { if (server.library() !== library || !stillCurrent()) throw new WorkConflict(changed); }
  function active(rows: WorkSummary[], id: string, version: number, kind: "matrix" | "chart") {
    const matched = rows.filter(row => row.id === id);
    return matched.length === 1 && matched[0].version === version && matched[0].kind === kind && matched[0].trashed === false;
  }
  check();
  const spec = readStrictIntervalGallerySource(item.body.document);
  const from = { id: item.id, version: item.version, indices: intervalSourceIndices(spec.rows.length, selection.indices) };
  const axes = await server.digest(intervalGalleryAxesInput(library, from));
  check();
  if (!axes) throw new Error("无法保留区间副本的行列标识。");
  const document = intervalGalleryWorkDocument(spec, from, axes);
  const { id, operationId } = intervalGalleryTokens(await server.digest(intervalGalleryTargetInput(library, from, document)));
  check();
  const uncertain = "未能核实区间副本（记录 " + id.slice(-8) + "）。请回原工作库核对；相同框选不会另建。";
  async function verify() {
    const saved = await server.readPrivate(library, id, stillCurrent);
    check();
    if (saved.id !== id || saved.body?.id !== id || saved.body.kind !== "matrix" || saved.version !== 1 ||
        saved.body.document !== document || !await server.receipt(id, operationId)) throw new WorkConflict(uncertain);
    check();
    const current = await server.list();
    check();
    if (!active(current, id, 1, "matrix")) throw new WorkConflict("副本已存在但不再是活动 v1；不会覆盖，请在原库核对。");
    return { id, version: 1 as const };
  }

  const before = await server.list();
  check();
  if (before.some(row => row.id === id)) return verify();
  if (id === item.id || !active(before, item.id, item.version, "chart")) throw new WorkConflict(changed);
  const head = await server.readChart(item.id);
  check();
  if (head?.id !== item.id || head.body?.id !== item.id || head.body.kind !== "chart" ||
      head.version !== item.version || head.body.document !== item.body.document) throw new WorkConflict(changed);
  const latest = await server.list();
  check();
  if (latest.some(row => row.id === id)) return verify();
  if (!active(latest, item.id, item.version, "chart")) throw new WorkConflict(changed);

  try {
    await server.submit({ id, version: 0, body: { id, kind: "matrix", document } }, operationId, from, check);
  } catch (issue) {
    check();
    if (issue instanceof IntervalCopyRefused) throw issue;
    // After an ambiguous response, only read the exact version and receipt. Never resend the PUT here.
  }
  try { return await verify(); }
  catch (issue) {
    if (issue instanceof WorkConflict) throw issue;
    throw new WorkConflict(uncertain, { cause: issue });
  }
}
