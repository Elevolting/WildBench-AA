import { apiPrefix } from "../../../../shared/import-api";
import type { MatrixChartRequest } from "../../../../shared/charts/matrix-chart-projection";
import { projectMatrixGalleryTarget } from "./project-matrix-gallery-target";
import { defaultChartAppearance, serializeChartDocument } from "../../../../shared/charts/chart-document";
import { createProtectedBoxDocument, serializeProtectedBoxDocument,
  type ProtectedBoxDocument } from "../../../../shared/charts/protected-box-document";
import { readMatrixFile } from "../../../../shared/matrix-document";
import { itemsRoute, normalizeDocument, type Item } from "../../../../shared/work-items";
import { validId } from "../../../../shared/work-library";
import { joinedDirectory } from "../../joined-item";
import { storageDigest } from "../../storage-receipts";
import { joinedHeaders } from "../../work-session-headers";
import { WorkConflict, workClient } from "../work-client";

export type MatrixGalleryOrigin = { id: string; library: string; version: number };

export async function chartReceipt(id: string, operationId: string) {
  const response = await fetch(apiPrefix + itemsRoute + "/" + id + "/receipt", {
    headers: { ...joinedHeaders(), "X-WildBench-Receipt-Kind": "chart", "X-WildBench-Operation": operationId },
    cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  const receipt = await response.json();
  return response.ok && receipt.version === 1 && receipt.acceptedVersion === 1;
}
const api = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  list: joinedDirectory, read: workClient.read, save: workClient.save, digest: storageDigest, chartReceipt,
};

export function copyContext(origin: MatrixGalleryOrigin, stillCurrent: () => boolean, server: Pick<typeof api, "library">) {
  const { id, library, version } = origin;
  if (!validId(id) || !validId(library) || !Number.isSafeInteger(version) || version < 1) {
    throw new WorkConflict("只能从原工作库中已保存的矩阵创建独立图表。");
  }
  const changed = "原矩阵的工作库、作品或版本已变化；请回到原矩阵核对，不会覆盖原件。";
  function check() { if (server.library() !== library || !stillCurrent()) throw new WorkConflict(changed); }
  function isCurrent(item: Item, expected: string, kind: "matrix" | "chart", revision: number) {
    return item?.id === expected && item.body?.id === expected && item.body.kind === kind && item.version === revision;
  }
  return { changed, check, isCurrent };
}

export interface LegacyMatrixGalleryCopyConfirmation {
  legacyId: string;
  targetId: string;
}

export class LegacyMatrixGalleryCopy extends WorkConflict {
  constructor(readonly confirmation: LegacyMatrixGalleryCopyConfirmation) {
    super("同一内容已有旧副本（记录 " + confirmation.legacyId.slice(-8) +
      "）。旧记录没有本次所选行列的标识，不能核对成同一副本。");
  }
}

function inSourceOrder(available: readonly string[] | undefined, requested: readonly string[]): string[] {
  const positions = new Map(available?.map((id, index) => [id, index]));
  const position = (id: string) => positions.get(id) ?? Number.MAX_SAFE_INTEGER;
  // Keep duplicate and missing IDs for the projector to reject rather than silently filtering them.
  return [...requested].sort((a, b) => position(a) - position(b));
}

export async function createMatrixGalleryCopy(origin: MatrixGalleryOrigin,
  request: MatrixChartRequest & { confirmLegacyCopy?: LegacyMatrixGalleryCopyConfirmation },
  stillCurrent: () => boolean, server: typeof api = api) {
  const { id, library, version } = origin;
  const { changed, check, isCurrent } = copyContext(origin, stillCurrent, server);
  check();
  const original = await server.read(id);
  check();
  if (!isCurrent(original,id,"matrix",version)) throw new WorkConflict(changed);
  const draft = readMatrixFile(original.body.document);
  const selectedRows = inSourceOrder(draft.rowIds, request.rows);
  const selectedColumns = inSourceOrder(draft.columnIds, request.columns);
  const output = projectMatrixGalleryTarget(draft, { kind: request.kind, rows: selectedRows, columns: selectedColumns });
  const document = normalizeDocument("chart", serializeChartDocument({ spec: output.spec, appearance: defaultChartAppearance }));
  const [digest, previousDigest] = await Promise.all([
    server.digest(JSON.stringify(["matrix-gallery-v2", library, id, version, selectedRows, selectedColumns, document])),
    server.digest(JSON.stringify(["matrix-gallery-v1", library, id, version, document])),
  ]);
  check();
  if (![digest, previousDigest].every(value => value && /^[a-f0-9]{64}$/.test(value))) {
    throw new WorkConflict("无法为副本分配可核对的标识。");
  }
  const targetId = "work-" + digest, operationId = "matrix-gallery-" + digest;
  const legacyId = "work-" + previousDigest;
  if (targetId === id || targetId === legacyId || !validId(targetId) || !validId(operationId)) {
    throw new WorkConflict("无法分配独立作品。");
  }
  const uncertain = `未能核实图表副本 ${targetId}。请在原库核对；相同范围重试不会创建第二份。`;
  const verify = async () => {
    const copied = await server.read(targetId);
    check();
    if (!isCurrent(copied,targetId,"chart",1) || normalizeDocument("chart",copied.body.document) !== document ||
      !await server.chartReceipt(targetId, operationId)) throw new WorkConflict(uncertain);
    check();
    const rows = await server.list();
    check();
    const matches = rows.filter(row => row.id === targetId);
    if (matches.length !== 1 || matches[0].kind !== "chart" || matches[0].trashed || matches[0].version !== 1) {
      throw new WorkConflict("已找到同一副本，但版本不再是 v1。请选择该作品核对，不会覆盖。");
    }
    return { id:targetId,version:1,omittedCellSources:output.omittedCellSources };
  };
  const rows = await server.list();
  check();
  if (rows.some(row=>row.id===targetId)) return verify();
  const source = rows.filter(row=>row.id===id);
  if (source.length!==1 || source[0].kind!=="matrix" || source[0].trashed || source[0].version!==version) throw new WorkConflict(changed);
  if (rows.some(row => row.id === legacyId) &&
      (request.confirmLegacyCopy?.legacyId !== legacyId || request.confirmLegacyCopy?.targetId !== targetId)) {
    throw new LegacyMatrixGalleryCopy({ legacyId, targetId });
  }
  const target:Item={id:targetId,version:0,body:{id:targetId,kind:"chart",document}};
  try{await server.save(target,document,{operationId,verify:check});}
  catch { check(); }
  try{return await verify();}
  catch(error){if(error instanceof WorkConflict)throw error;throw new WorkConflict(uncertain);}
}

class ProtectedCopyRejection extends Error {}

// Unlike the generic save helper, this operation does not retry a PUT on I/O
// failure. The exact private item and its receipt are read back instead.
async function submitProtectedCopy(target: Item, operationId: string, check: () => void) {
  const headers = { ...joinedHeaders(), "Content-Type": "application/json" };
  check();
  const response = await fetch(apiPrefix + itemsRoute + "/" + encodeURIComponent(target.id), {
    method: "PUT", headers, cache: "no-store", signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ body: target.body, baseVersion: target.version, operationId }),
  });
  if (response.ok) return;
  const error = await response.json().catch(() => null);
  if (error?.error === "BOX_CHART_SOURCE_CONFLICT") {
    throw new ProtectedCopyRejection("原矩阵或所选箱线来源已变化，未创建副本。请重新预览。");
  }
  if (response.status === 403 || error?.error === "LIBRARY_CHANGED") {
    throw new ProtectedCopyRejection("工作库已切换或未明确加入，未创建副本。");
  }
  if (response.status === 400 || response.status === 422) {
    throw new ProtectedCopyRejection("保护箱线内容未通过工作库核对，未创建副本。");
  }
  throw new Error("未收到保护箱线副本的确认。");
}

const protectedApi = {
  library: api.library, list: api.list, read: api.read, digest: api.digest, chartReceipt, submit: submitProtectedCopy,
};

export interface ProtectedMatrixGallerySelection {
  rows: readonly string[];
  expected: ProtectedBoxDocument;
}

/** A separate target and operation namespace. No path through the ordinary chart serializer. */
export async function createProtectedMatrixGalleryCopy(origin: MatrixGalleryOrigin, selection: ProtectedMatrixGallerySelection,
  stillCurrent: () => boolean, server: typeof protectedApi = protectedApi): Promise<{ id: string; version: 1 }> {
  const { id, library, version } = origin;
  const { changed, check, isCurrent } = copyContext(origin, stillCurrent, server);
  check();
  const original = await server.read(id);
  check();
  if (!isCurrent(original, id, "matrix", version)) throw new WorkConflict(changed);
  const expected = createProtectedBoxDocument(readMatrixFile(original.body.document), origin, selection.rows);
  const document = serializeProtectedBoxDocument(expected);
  if (serializeProtectedBoxDocument(selection.expected) !== document) {
    throw new WorkConflict("预览的箱线资料与原矩阵不一致；请重新核对框选，未创建副本。");
  }
  // The projector orders the exact stable source IDs by the saved roster.
  // Names and numeric values may be identical for two different selections.
  const selected = expected.privateOrigin.rows.map(row => row.sourceRowId);
  const digest = await server.digest(JSON.stringify(["matrix-gallery-protected-box-v1", library, id, version, selected, document]));
  check();
  if (!digest || !/^[a-f0-9]{64}$/.test(digest)) throw new WorkConflict("无法为保护箱线副本分配可核对的标识。");
  const targetId = "work-" + digest, operationId = "matrix-box-" + digest;
  if (targetId === id || !validId(targetId) || !validId(operationId)) throw new WorkConflict("无法分配独立作品。");
  const uncertain = "未能核实保护箱线副本（记录 " + targetId.slice(-8) + "）。请在原库核对；相同框选不会另建第二份。";
  const moved = "已找到同一保护箱线副本，但已不在活动 v1。请在工作库核对，不会覆盖。";
  async function verify() {
    const copied = await server.read(targetId);
    check();
    if (!isCurrent(copied, targetId, "chart", 1)) throw new WorkConflict(moved);
    if (copied.body.document !== document || !await server.chartReceipt(targetId, operationId)) {
      throw new WorkConflict(uncertain);
    }
    check();
    const rows = await server.list();
    check();
    const target = rows.filter(row => row.id === targetId);
    if (target.length !== 1 || target[0].kind !== "chart" || target[0].trashed !== false || target[0].version !== 1) {
      throw new WorkConflict(moved);
    }
    return { id: targetId, version: 1 as const };
  }
  const rows = await server.list();
  check();
  if (!rows.some(row => row.id === targetId)) {
    const source = rows.filter(row => row.id === id);
    if (source.length !== 1 || source[0].kind !== "matrix" || source[0].trashed !== false || source[0].version !== version) {
      throw new WorkConflict(changed);
    }
    const target: Item = { id: targetId, version: 0, body: { id: targetId, kind: "chart", document } };
    try { await server.submit(target, operationId, check); }
    catch (error) {
      check();
      if (error instanceof ProtectedCopyRejection) throw error;
      // A lost receipt can follow a successful commit. From here only read.
    }
    check();
  }
  try { return await verify(); }
  catch (error) {
    if (error instanceof WorkConflict) throw error;
    throw new WorkConflict(uncertain);
  }
}
