import { editableChartCopy } from "../../../shared/charts/editable-chart-copy";
import { prepareMatrixWrite } from "../../../shared/matrix-document";
import { normalizeDocument, type Item } from "../../../shared/work-items";
import { validId, type WorkSummary } from "../../../shared/work-library";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { workClient, WorkConflict } from "../studio/work-client";
import { joinedHeaders } from "../work-session-headers";
import { readChartDocument } from "./chart-document";

const api = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  list: joinedDirectory,
  read: workClient.read,
  save: workClient.save,
  digest: storageDigest,
};

export async function createEditableCopy(
  source: { library: string; item: Item; selection?: readonly number[]; at?: number },
  stillCurrent: () => boolean,
  transport: typeof api = api,
): Promise<{ id: string; version: number }> {
  const { item, library } = source;
  if (!library || !validId(item.id) || item.id !== item.body.id || item.body.kind !== "chart" ||
      !Number.isSafeInteger(item.version) || item.version < 1) {
    throw new WorkConflict("只能复制已保存的图表，原图未更改。");
  }
  const changed = "原图或工作库已变更，请取消后重新核对复制范围。";
  function check() {
    if (transport.library() !== library || !stillCurrent()) throw new WorkConflict(changed);
  }
  check();
  const spec = readChartDocument(item.body.document).spec;
  const namespace = await transport.digest(JSON.stringify([
    "gallery-matrix-axes-v1", library, item.id, item.version, source.selection ?? null, ...(source.at === undefined ? [] : [source.at]),
  ]));
  check();
  if (!namespace || !/^[a-f0-9]{64}$/.test(namespace)) throw new Error("无法分配副本行列标识。");
  const { draft } = editableChartCopy(spec, source.selection,
    (dimension, index) => `${dimension}-${namespace}-${index + 1}`, source.at);
  const raw = normalizeDocument("matrix", prepareMatrixWrite(draft).raw);
  const canonical = normalizeDocument("matrix", raw);
  const digest = await transport.digest(JSON.stringify(["gallery-copy-matrix-v1", library, item.id, item.version, canonical]));
  check();
  if (!digest || !validId("work-" + digest) || !validId("chart-matrix-" + digest)) {
    throw new Error("无法分配副本标识。");
  }
  const id = "work-" + digest;
  const operationId = "chart-matrix-" + digest;
  if (id === item.id) throw new Error("无法分配独立作品标识。");
  const uncertain = `未能核实矩阵副本（${id}）。请回原库核对；重试不会另建一份。`;
  function active(rows: readonly WorkSummary[], expectedId: string, kind: "chart" | "matrix", version: number) {
    const matches = rows.filter(row => row.id === expectedId);
    return matches.length === 1 && matches[0].kind === kind && !matches[0].trashed &&
      matches[0].version === version;
  }
  async function confirm(rows: readonly WorkSummary[]) {
    if (!active(rows, id, "matrix", 1)) throw new WorkConflict("该副本已存在且不再是初始版本，请在原库按作品标识打开，不会覆盖它。标识：" + id);
    const copy = await transport.read(id);
    check();
    const latest = await transport.list();
    check();
    if (!active(latest, id, "matrix", 1) || copy.id !== id || copy.body.id !== id ||
        copy.body.kind !== "matrix" || copy.version !== 1 || normalizeDocument("matrix", copy.body.document) !== canonical) {
      throw new WorkConflict(uncertain);
    }
    return { id, version: copy.version };
  }

  const before = await transport.list();
  check();
  if (before.some(row => row.id === id)) return confirm(before);
  if (!active(before, item.id, "chart", item.version)) throw new WorkConflict(changed);
  const head = await transport.read(item.id);
  check();
  const latest = await transport.list();
  check();
  if (!active(latest, item.id, "chart", item.version) || head.id !== item.id || head.body.id !== item.id ||
      head.version !== item.version || head.body.kind !== "chart" || head.body.document !== item.body.document) {
    throw new WorkConflict(changed);
  }
  if (latest.some(row => row.id === id)) return confirm(latest);

  try {
    const target: Item = { id, version: 0, body: { id, kind: "matrix", document: canonical } };
    await transport.save(target, canonical, { operationId, verify: () => { throw new WorkConflict(uncertain); } });
  } catch {
    // Never overwrite another version or create a second ID in response to a lost acknowledgement.
  }
  if (transport.library() !== library || !stillCurrent()) throw new WorkConflict(uncertain);
  const after = await transport.list();
  check();
  if (!after.some(row => row.id === id)) throw new WorkConflict(uncertain);
  return confirm(after);
}
