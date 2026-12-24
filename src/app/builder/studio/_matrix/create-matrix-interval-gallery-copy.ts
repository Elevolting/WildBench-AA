import { createProtectedIntervalDocument, readProtectedIntervalDocument, serializeProtectedIntervalDocument,
  type ProtectedIntervalDocument } from "../../../../shared/charts/protected-interval-document";
import type { MatrixIntervalOrigin } from "../../../../shared/charts/matrix-interval-projection";
import { validId, type WorkSummary } from "../../../../shared/work-library";
import { galleryChartReceipt, ProtectedIntervalChartRefused, readGalleryChartItem, submitProtectedIntervalChart }
  from "../../chart-library/protected-interval-chart-work";
import { joinedDirectory } from "../../joined-item";
import { storageDigest } from "../../storage-receipts";
import { joinedHeaders } from "../../work-session-headers";
import { WorkConflict } from "../work-client";
import { readStudioIntervalMatrix, readStudioMatrixItem } from "./studio-interval-work";

class CopyVerificationConflict extends WorkConflict {}

const transport = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  list: joinedDirectory, readMatrix: readStudioMatrixItem, readChart: readGalleryChartItem,
  digest: storageDigest, submit: submitProtectedIntervalChart, receipt: galleryChartReceipt,
};

function active(rows: WorkSummary[], id: string, kind: "chart" | "matrix", version: number) {
  const matches = rows.filter(row => row.id === id);
  return matches.length === 1 && matches[0].kind === kind && matches[0].version === version && matches[0].trashed === false;
}

export interface ProtectedIntervalGallerySelection {
  rows: readonly string[];
  expected: ProtectedIntervalDocument;
}

/** Save a confirmed preview from an active, saved v3 matrix. The server repeats the proof in the write transaction. */
export async function createProtectedIntervalGalleryCopy(origin: MatrixIntervalOrigin, selection: ProtectedIntervalGallerySelection,
  stillCurrent: () => boolean, server: typeof transport = transport): Promise<{ id: string; version: 1 }> {
  const { library, id, version } = origin;
  const source = { library, id, version };
  const changed = "原工作库、区间矩阵或已保存版本已变化，请回原矩阵核对框选。";
  const current = () => server.library() === library && stillCurrent();
  function check() { if (!current()) throw new WorkConflict(changed); }
  if (!validId(library) || !validId(id) || !Number.isSafeInteger(version) || version < 1) throw new WorkConflict(changed);
  check();

  // Freeze the exact approved preview and stable selections before the first await.
  const document = serializeProtectedIntervalDocument(selection.expected);
  const preview = readProtectedIntervalDocument(document);
  const from = preview.privateOrigin.source, rows = Array.from(selection.rows);
  const selected = preview.privateOrigin.rows.map(row => row.sourceRowId);
  if (from.library !== library || from.id !== id || from.version !== version ||
      rows.length !== selected.length || new Set(rows).size !== rows.length || !rows.every(row => selected.includes(row))) {
    throw new WorkConflict("预览中的原矩阵和本次稳定行框选不一致；没有创建副本。");
  }
  const digest = await server.digest(JSON.stringify(["matrix-gallery-protected-interval-v1", library, id, version, selected, document]));
  check();
  if (!digest || !/^[a-f0-9]{64}$/.test(digest)) throw new WorkConflict("无法分配可核对的区间图表副本标识。");
  const target = "work-" + digest, operation = "matrix-interval-" + digest;
  if (id === target) throw new WorkConflict("未取得与原矩阵不同的副本标识。");
  const uncertain = "未能核实区间图表副本（记录 " + target.slice(-8) + "）。请在原库核对；相同框选不会另建。";
  const moved = "同一框选的区间图表副本已不在活动 v1。请在原库核对，不会覆盖。";

  async function verify() {
    try {
      const saved = await server.readChart(library, target, current);
      check();
      if (saved.id !== target || saved.body.id !== target || saved.body.kind !== "chart" || saved.version !== 1) throw new CopyVerificationConflict(moved);
      if (saved.body.document !== document || !await server.receipt(library, target, 1, operation, current)) {
        throw new CopyVerificationConflict(uncertain);
      }
      check();
      const latest = await server.list();
      check();
      if (!active(latest, target, "chart", 1)) throw new CopyVerificationConflict(moved);
      return { id: target, version: 1 as const };
    } catch (error) {
      check();
      if (error instanceof CopyVerificationConflict) throw error;
      throw new WorkConflict(uncertain, { cause: error });
    }
  }

  const before = await server.list();
  check();
  if (before.some(row => row.id === target)) return verify();
  if (!active(before, id, "matrix", version)) throw new WorkConflict(changed);
  const head = await server.readMatrix(library, id, current);
  check();
  if (head.id !== id || head.body.id !== id || head.body.kind !== "matrix" || head.version !== version) throw new WorkConflict(changed);
  const expected = createProtectedIntervalDocument(readStudioIntervalMatrix(head.body.document), source, rows, preview.document.appearance);
  if (serializeProtectedIntervalDocument(expected) !== document) {
    throw new WorkConflict("预览的区间原值、原名次或角色列与已保存矩阵不同；没有创建副本。");
  }
  const latest = await server.list();
  check();
  if (latest.some(row => row.id === target)) return verify();
  if (!active(latest, id, "matrix", version)) throw new WorkConflict(changed);

  try {
    await server.submit(library, { id: target, version: 0, body: { id: target, kind: "chart", document } }, operation, current);
  } catch (issue) {
    check();
    if (issue instanceof ProtectedIntervalChartRefused) throw issue;
    // Commit may precede a failed network acknowledgement. Never resend here.
  }
  return verify();
}
