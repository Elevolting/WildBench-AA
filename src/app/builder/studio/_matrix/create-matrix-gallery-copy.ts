import { apiPrefix } from "../../../../shared/import-api";
import { projectMatrixToGallery, type MatrixChartRequest } from "../../../../shared/charts/matrix-chart-projection";
import { defaultChartAppearance, serializeChartDocument } from "../../../../shared/charts/chart-document";
import { readMatrixFile } from "../../../../shared/matrix-document";
import { itemsRoute, normalizeDocument, type Item } from "../../../../shared/work-items";
import { validId } from "../../../../shared/work-library";
import { joinedDirectory } from "../../joined-item";
import { storageDigest } from "../../storage-receipts";
import { joinedHeaders } from "../../work-session-headers";
import { WorkConflict, workClient } from "../work-client";

export type MatrixGalleryOrigin = { id: string; library: string; version: number };

async function chartReceipt(id: string, operationId: string) {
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

export async function createMatrixGalleryCopy(origin: MatrixGalleryOrigin, request: MatrixChartRequest,
  stillCurrent: () => boolean, server: typeof api = api) {
  const { id, library, version } = origin;
  if (!validId(id) || !validId(library) || !Number.isSafeInteger(version) || version < 1) {
    throw new WorkConflict("只能从原工作库中已保存的矩阵创建独立图表。");
  }
  const changed = "原矩阵的工作库、作品或版本已变化；请回到原矩阵核对，不会覆盖原件。";
  function check() { if (server.library() !== library || !stillCurrent()) throw new WorkConflict(changed); }
  function isCurrent(item: Item, expected: string, kind: "matrix" | "chart", revision: number) {
    return item.id === expected && item.body.id === expected && item.body.kind === kind && item.version === revision;
  }
  check();
  const original = await server.read(id);
  check();
  if (!isCurrent(original,id,"matrix",version)) throw new WorkConflict(changed);
  const output = projectMatrixToGallery(readMatrixFile(original.body.document), request);
  const document = normalizeDocument("chart", serializeChartDocument({ spec: output.spec, appearance: defaultChartAppearance }));
  const digest = await server.digest(JSON.stringify(["matrix-gallery-v1", library, id, version, document]));
  check();
  if (!digest || !/^[a-f0-9]{64}$/.test(digest)) throw new WorkConflict("无法为副本分配可核对的标识。");
  const targetId = "work-" + digest, operationId = "matrix-gallery-" + digest;
  if (targetId === id || !validId(targetId) || !validId(operationId)) throw new WorkConflict("无法分配独立作品。");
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
  const target:Item={id:targetId,version:0,body:{id:targetId,kind:"chart",document}};
  try{await server.save(target,document,{operationId,verify:check});}
  catch { check(); }
  try{return await verify();}
  catch(error){if(error instanceof WorkConflict)throw error;throw new WorkConflict(uncertain);}
}
