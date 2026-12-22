import { readTimelineGallerySource, timelineGalleryAxesInput, timelineGalleryDocument,
  timelineGalleryTargetInput, timelineGalleryTokens } from "../../../shared/matrix-timeline-work";
import type { Item } from "../../../shared/work-items";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { joinedHeaders } from "../work-session-headers";
import { readStudioTimelineItem, studioTimelineReceipt, submitStudioTimelineItem,
  TimelineWriteRefused } from "../studio/_matrix/studio-timeline-work";
import { WorkConflict, workClient } from "../studio/work-client";

export interface TimelineSelection {
  library: string;
  item: Item;
  utcEpochMs: number;
  firstObservations?: readonly number[];
}

export class GalleryTimelineUnconfirmed extends WorkConflict {}

const transport = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  list: joinedDirectory, readChart: workClient.read, readTimeline: readStudioTimelineItem, digest: storageDigest,
  submit: submitStudioTimelineItem, receipt: studioTimelineReceipt,
};

function active(rows: WorkSummary[], id: string, version: number, kind: "matrix" | "chart") {
  const matches = rows.filter(row => row.id === id);
  return matches.length === 1 && matches[0].version === version && matches[0].kind === kind && matches[0].trashed === false;
}

async function planTimelineCopy(selection: TimelineSelection, stillCurrent: () => boolean, server: typeof transport) {
  const { library, item, utcEpochMs } = selection;
  const from = readTimelineGallerySource({ id: item.id, version: item.version, utcEpochMs,
    ...(selection.firstObservations === undefined ? {} : { firstObservations: [...selection.firstObservations].sort((a, b) => a - b) }),
  });
  const source = item.body.document;
  const changed = "原时序图、工作库或确认框选已变化，请重新打开核对。";
  if (!validId(library) || item.body.id !== from.id || item.body.kind !== "chart" || typeof source !== "string") throw new WorkConflict(changed);
  const current = () => server.library() === library && stillCurrent();
  function check() { if (!current()) throw new WorkConflict(changed); }
  check();
  const axes = await server.digest(timelineGalleryAxesInput(library, from));
  check();
  if (!axes) throw new WorkConflict("无法保留时序原系列的稳定标识。");
  const document = timelineGalleryDocument(source, from, axes);
  const { id, operationId } = timelineGalleryTokens(await server.digest(timelineGalleryTargetInput(library, from, document)));
  check();
  const uncertain = "未能核实时序快照（记录 " + id.slice(-8) + "）。请在原库核对；同一框选不会另建。";
  async function verify() {
    try {
      const saved = await server.readTimeline(library, id, current);
      check();
      if (saved.id !== id || saved.body.id !== id || saved.body.kind !== "matrix" || saved.version !== 1 ||
          saved.body.document !== document || !await server.receipt(library, id, 1, operationId, current)) {
        throw new GalleryTimelineUnconfirmed(uncertain);
      }
      const latest = await server.list();
      check();
      if (!active(latest, id, 1, "matrix")) {
        throw new GalleryTimelineUnconfirmed("时序副本已不在活动 v1；不会覆盖，请在原库核对。");
      }
      return { id, version: 1 as const };
    } catch (issue) {
      if (issue instanceof GalleryTimelineUnconfirmed) throw issue;
      throw new GalleryTimelineUnconfirmed(uncertain, { cause: issue });
    }
  }
  return { library, from, source, changed, current, check, document, id, operationId, verify };
}

/** Reconcile only the already-captured source, UTC instant and exact rows. No PUT. */
export async function verifyGalleryTimelineCopy(selection: TimelineSelection, stillCurrent: () => boolean,
  server: typeof transport = transport) {
  return (await planTimelineCopy(selection, stillCurrent, server)).verify();
}

/** Save only the chosen UTC instant and explicitly selected original series, never a reinterpreted trend. */
export async function createGalleryTimelineCopy(selection: TimelineSelection, stillCurrent: () => boolean,
  server: typeof transport = transport): Promise<{ id: string; version: 1 }> {
  const { library, from, source, changed, current, check, document, id, operationId, verify } =
    await planTimelineCopy(selection, stillCurrent, server);
  const before = await server.list();
  check();
  if (before.some(row => row.id === id)) return verify();
  if (id === from.id || !active(before, from.id, from.version, "chart")) throw new WorkConflict(changed);
  const head = await server.readChart(from.id);
  check();
  if (head?.id !== from.id || head.body?.id !== from.id || head.body.kind !== "chart" ||
      head.version !== from.version || head.body.document !== source) throw new WorkConflict(changed);
  const latest = await server.list();
  check();
  if (latest.some(row => row.id === id)) return verify();
  if (!active(latest, from.id, from.version, "chart")) throw new WorkConflict(changed);
  try {
    await server.submit(library, { id, version: 0, body: { id, kind: "matrix", document } }, operationId, current, from);
  } catch (issue) {
    if (current() && issue instanceof TimelineWriteRefused) throw issue;
    // The first PUT may have committed. Only read the exact target and receipt.
  }
  return verify();
}
