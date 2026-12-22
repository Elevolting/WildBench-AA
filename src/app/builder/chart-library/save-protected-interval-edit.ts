import { assertProtectedIntervalUpdate, readProtectedIntervalDocument, serializeProtectedIntervalDocument,
  type ProtectedIntervalDocument } from "../../../shared/charts/protected-interval-document";
import type { Item } from "../../../shared/work-items";
import { validId } from "../../../shared/work-library";
import { verifyExportHead } from "../studio/live-export-head";
import { WorkConflict } from "../studio/work-client";
import { storageDigest } from "../storage-receipts";
import { joinedHeaders } from "../work-session-headers";
import { galleryChartReceipt, ProtectedIntervalChartRefused, readGalleryChartItem,
  submitProtectedIntervalChart } from "./protected-interval-chart-work";

export async function saveProtectedIntervalEdit(base: Item, next: ProtectedIntervalDocument, library: string,
  stillCurrent: () => boolean): Promise<Item> {
  const conflict = () => new WorkConflict("原区间图或版本已变化，未确认本次保存。请重新读取核对，未覆盖其他修改。");
  const matches = () => joinedHeaders()["X-WildBench-Library"] === library && stillCurrent();
  const check = () => { if (!matches()) throw conflict(); };
  check();
  if (!validId(library) || !validId(base.id) || base.body.id !== base.id || base.body.kind !== "chart" ||
      !Number.isSafeInteger(base.version) || base.version < 1 || base.version >= Number.MAX_SAFE_INTEGER) throw conflict();
  const prior = readProtectedIntervalDocument(base.body.document);
  if (prior.privateOrigin.source.library !== library) throw conflict();
  const before = serializeProtectedIntervalDocument(prior), document = serializeProtectedIntervalDocument(next);
  assertProtectedIntervalUpdate(prior, readProtectedIntervalDocument(document));

  const expected = base.version + 1;
  const proof = async (item: Item) => {
    if (item.version !== expected || !exact(item, document) ||
        !await galleryChartReceipt(library, base.id, expected, operationId, matches)) throw conflict();
    await assertActive(expected);
    return item;
  };
  function exact(item: Item, contents: string) {
    if (item.id !== base.id || item.body.id !== base.id || item.body.kind !== "chart") return false;
    try { return serializeProtectedIntervalDocument(readProtectedIntervalDocument(item.body.document)) === contents; }
    catch { return false; }
  }
  async function assertActive(version: number) {
    await verifyExportHead({ library, kind: "chart", id: base.id, version });
    check();
  }

  const digest = document === before ? null : await storageDigest(JSON.stringify(
    ["protected-interval-edit-v1", library, base.id, base.version, document],
  ));
  check();
  if (document !== before && (!digest || !/^[a-f0-9]{64}$/.test(digest))) {
    throw new Error("无法分配稳定的区间编辑标识。");
  }
  const operationId = "interval-edit-" + digest;
  const head = await readGalleryChartItem(library, base.id, matches);
  if (document !== before && head.version === expected) return proof(head);
  if (head.version !== base.version || !exact(head, before)) throw conflict();
  await assertActive(base.version);
  if (document === before) return head;
  try {
    await submitProtectedIntervalChart(library, { ...base, body: { ...base.body, document } }, operationId, matches);
  } catch (error) {
    if (error instanceof ProtectedIntervalChartRefused) throw error;
    // Transport failure may be a lost receipt. Reconcile exactly; never write again here.
  }
  check();
  return proof(await readGalleryChartItem(library, base.id, matches));
}
