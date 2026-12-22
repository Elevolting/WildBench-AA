import { quarterSourceUtf8, readQuarterChoice, type QuarterChoice } from "../../../shared/charts/quarter-snapshot-source";
import { assertQuarterSnapshotUpdate, createQuarterSnapshot, serializeQuarterSnapshot } from "../../../shared/charts/quarter-snapshot";
import { quarterGalleryTargetInput, quarterGalleryTokens,
  readQuarterMatrixWorkDocument } from "../../../shared/matrix-quarter-work";
import type { Item } from "../../../shared/work-items";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { readStudioQuarterItem, studioQuarterReceipt, submitStudioQuarterItem,
  QuarterWriteRefused } from "../studio/_matrix/studio-quarter-work";
import { WorkConflict, workClient } from "../studio/work-client";
import { joinedHeaders } from "../work-session-headers";

export interface GalleryQuarterSelection {
  library: string;
  item: Item;
  choice: QuarterChoice;
}

type Outcome = { id: string; version: number; preservedEdits: boolean };

const transport = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  list: joinedDirectory, readChart: workClient.read, readCopy: readStudioQuarterItem, digest: storageDigest,
  submit: submitStudioQuarterItem, receipt: studioQuarterReceipt,
};

function active(rows: WorkSummary[], id: string, version: number, kind: "matrix" | "chart") {
  const matched = rows.filter(row => row.id === id);
  return matched.length === 1 && matched[0].version === version && matched[0].kind === kind && matched[0].trashed === false;
}

function copyScope(quarter: GalleryQuarterSelection, stillCurrent: () => boolean, server: typeof transport) {
  const { library, item, choice } = quarter;
  const { id, version } = item, { document: raw } = item.body;
  const changed = "原季度作品、库或已确认的完整组已变化，请回原图核对。";
  if (!validId(library) || !validId(id) || item.body.id !== id || item.body.kind !== "chart" ||
      !Number.isSafeInteger(version) || version < 1 || typeof raw !== "string") throw new WorkConflict(changed);
  const current = () => server.library() === library && stillCurrent();
  const check = () => { if (!current()) throw new WorkConflict(changed); };
  check();
  const selected = readQuarterChoice({ mode: choice.mode, firstObservations: [...choice.firstObservations].sort((a, b) => a - b) });
  quarterSourceUtf8(raw); // storageDigest encodes this verified string as the same exact UTF-8.
  return { library, id, version, raw, selected, changed, check, current };
}

async function prepare(quarter: GalleryQuarterSelection, stillCurrent: () => boolean, server: typeof transport) {
  const source = copyScope(quarter, stillCurrent, server);
  const rawSha256 = await server.digest(source.raw);
  source.check();
  if (!rawSha256) throw new WorkConflict("无法取得原季度图的 UTF-8 字节证明。");
  const initial = createQuarterSnapshot(source.raw, { id: source.id, library: source.library, version: source.version, rawSha256 },
    source.selected);
  const document = serializeQuarterSnapshot(initial);
  const { id, operationId } = quarterGalleryTokens(await server.digest(quarterGalleryTargetInput(document)));
  source.check();
  const uncertain = "未能核实季度副本（记录 " + id.slice(-8) + "）。请只读核对本次操作，不会自动另建。";
  const verify = async (): Promise<Outcome> => {
    try {
      const saved = await server.readCopy(source.library, id, source.current);
      source.check();
      if (saved.id !== id || saved.body.id !== id || saved.body.kind !== "matrix" || saved.version < 1 ||
          (saved.version === 1 && saved.body.document !== document)) throw new Error("unexpected exact quarter work");
      // The original matching operation created v1. An edited head may be returned
      // only if it has the identical capture, original axes, scope and whole cohorts.
      assertQuarterSnapshotUpdate(initial, readQuarterMatrixWorkDocument(saved.body.document));
      if (!await server.receipt(source.library, id, saved.version, 1, operationId, source.current)) throw new Error("missing first copy receipt");
      const latest = await server.list();
      source.check();
      if (!active(latest, id, saved.version, "matrix")) throw new Error("copy not active");
      return { id, version: saved.version, preservedEdits: saved.version > 1 };
    } catch (error) {
      // A new source state cannot downgrade an unconfirmed creation to a refusal.
      throw new GalleryQuarterUnconfirmed(uncertain, { cause: error });
    }
  };
  return { ...source, target: id, operationId, document, verify };
}

export class GalleryQuarterUnconfirmed extends WorkConflict {}

/** Explicit reconciliation after an uncertain creation. Never writes, even if no target is visible yet. */
export async function verifyGalleryQuarterCopy(selection: GalleryQuarterSelection, stillCurrent: () => boolean,
  server: typeof transport = transport): Promise<Outcome> {
  return (await prepare(selection, stillCurrent, server)).verify();
}

export async function createGalleryQuarterCopy(selection: GalleryQuarterSelection, stillCurrent: () => boolean,
  server: typeof transport = transport): Promise<Outcome> {
  const copy = await prepare(selection, stillCurrent, server);
  const { library, id, version, raw, changed, check, current, target, operationId, document } = copy;
  const before = await server.list();
  check();
  if (before.some(row => row.id === target)) return copy.verify();
  if (target === id || !active(before, id, version, "chart")) throw new WorkConflict(changed);
  const head = await server.readChart(id);
  check();
  if (head?.id !== id || head.body?.id !== id || head.body.kind !== "chart" ||
      head.version !== version || head.body.document !== raw) throw new WorkConflict(changed);
  const latest = await server.list();
  check();
  if (latest.some(row => row.id === target)) return copy.verify();
  if (!active(latest, id, version, "chart")) throw new WorkConflict(changed);
  try {
    await server.submit(library, { id: target, version: 0, body: { id: target, kind: "matrix", document } }, operationId, current);
  } catch (error) {
    if (current() && error instanceof QuarterWriteRefused) throw error;
  }
  return copy.verify();
}
