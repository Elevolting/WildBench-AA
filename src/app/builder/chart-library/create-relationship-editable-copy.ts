import { readChartDocument } from "../../../shared/charts/chart-document";
import { editableRelationshipRoster, planEditableRelationshipMatrixCopy } from "../../../shared/charts/relationship-matrix-copy";
import { readDocumentJson } from "../../../shared/document-json";
import { apiPrefix } from "../../../shared/import-api";
import { serializeMatrixFile } from "../../../shared/matrix-document";
import { itemsRoute, normalizeDocument, type Item } from "../../../shared/work-items";
import { object, validId, type WorkSummary } from "../../../shared/work-library";
import { joinedDirectory } from "../joined-item";
import { storageDigest } from "../storage-receipts";
import { WorkConflict, workClient } from "../studio/work-client";
import { joinedHeaders } from "../work-session-headers";

const route = (id: string) => apiPrefix + itemsRoute + "/" + encodeURIComponent(id);
class RelationshipCopyRejection extends WorkConflict {}

function sameWireFields(raw: unknown, normalized: unknown): boolean {
  if (Object.is(raw, normalized)) return true;
  if (!raw || !normalized || typeof raw !== "object" || typeof normalized !== "object" ||
      Array.isArray(raw) !== Array.isArray(normalized)) return false;
  const authored = raw as Record<string, unknown>;
  const expected = Object.entries(normalized).filter(([, value]) => value !== undefined);
  return Object.keys(authored).length === expected.length &&
    expected.every(([key, value]) => Object.hasOwn(authored, key) && sameWireFields(authored[key], value));
}

/** The old bare chart reader is intentionally permissive. The new explicit
 * action must verify actual author data before that reader can discard it. */
export function readRelationshipEditableCopySource(text: string) {
  const raw = readDocumentJson(text);
  if (!object(raw)) throw new TypeError("原图数据格式无效。");
  const levels: Set<string>[] = [];
  // Syntax is already parsed. Decode object keys, including escape-equivalent
  // spellings, while leaving quotes and braces within strings uninterpreted.
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") levels.push(new Set());
    else if (match[0] === "}") levels.pop();
    else if (match[1]) {
      const key: string = JSON.parse(match[0].slice(0, -match[1].length));
      const level = levels.at(-1);
      if (level?.has(key)) throw new TypeError("原图含重复字段，未创建副本。");
      level?.add(key);
    }
  }
  const { spec, appearance } = readChartDocument(text);
  if (spec.kind !== "scatter" && spec.kind !== "frontier") throw new TypeError("此入口只复制原始关系散点或帕累托记录。");
  const { libraryAppearance, ...data } = raw;
  if (!sameWireFields(data, spec) ||
      (libraryAppearance !== undefined && !sameWireFields(libraryAppearance, appearance))) {
    throw new TypeError("原图含此入口无法完整识别的数据或外观字段，未创建副本。");
  }
  return spec;
}

const api = {
  library: () => joinedHeaders()["X-WildBench-Library"],
  list: joinedDirectory,
  read: workClient.read,
  digest: storageDigest,
  async receipt(id: string, operationId: string) {
    // The route's default receipt kind for work items is matrix.
    const response = await fetch(route(id) + "/receipt", { cache: "no-store", signal: AbortSignal.timeout(8000),
      headers: { ...joinedHeaders(), "X-WildBench-Operation": operationId } });
    if (!response.ok) return false;
    const reply = await response.json();
    return reply.version === 1 && reply.acceptedVersion === 1;
  },
  async submit(target: Item, operationId: string, check: () => void) {
    const headers = { ...joinedHeaders(), "Content-Type": "application/json" };
    const body = JSON.stringify({ body: target.body, baseVersion: 0, operationId });
    check();
    // Unlike generic save, never retry a PUT when the response is uncertain.
    const response = await fetch(route(target.id), { method: "PUT", headers, body,
      cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (response.ok) return;
    const result = await response.json().catch(() => null);
    if (response.status === 403 || result?.error === "LIBRARY_CHANGED") {
      throw new RelationshipCopyRejection("工作库已切换或未明确加入，未创建副本。");
    }
    if (response.status === 400 || response.status === 422) {
      throw new RelationshipCopyRejection("所选原始坐标未通过保存核对，未创建副本。");
    }
    // A conflict may also be a concurrent same-ID creation; only its exact
    // v1 operation and document can make this attempt report success.
    throw new Error("未得到确定的副本写入回执。");
  },
};

export type RelationshipCopySelection = { library: string; item: Item; originalIndices: readonly number[] };

function active(rows: readonly WorkSummary[], id: string, kind: "chart" | "matrix", version: number) {
  const matching = rows.filter(row => row.id === id);
  return matching.length === 1 && matching[0].kind === kind && matching[0].version === version && matching[0].trashed === false;
}

/** Browser-side, joined action. The ordinary matrix PUT does not authenticate
 * the source in its own transaction. Source proof here is a final client read. */
export async function createRelationshipEditableCopy(input: RelationshipCopySelection, stillCurrent: () => boolean,
  transport: typeof api = api): Promise<{ id: string; version: 1 }> {
  const { library, item } = input;
  const { id, version } = item;
  const raw = item.body.document;
  if (!validId(library) || !validId(id) || item.body.id !== id || item.body.kind !== "chart" ||
      !Number.isSafeInteger(version) || version < 1 || typeof raw !== "string") {
    throw new WorkConflict("只能复制已加入工作库中当前保存的原图。");
  }
  const changed = "原图的工作库、作品、版本或原始内容已变化，请重新核对框选。";
  function check() {
    if (!stillCurrent() || transport.library() !== library) throw new WorkConflict(changed);
  }
  check();
  const source = readRelationshipEditableCopySource(raw);
  const roster = editableRelationshipRoster(source);
  if (roster.length <= 200 && roster.every(row => !row.unavailable.length)) {
    throw new WorkConflict("此图可使用原有普通复制入口，不另建选点副本。");
  }
  const { sourceIndices } = planEditableRelationshipMatrixCopy(source, input.originalIndices,
    (axis, index) => axis + "-preview-" + index);
  const rawDigest = await transport.digest(raw);
  check();
  if (!rawDigest || !/^[a-f0-9]{64}$/.test(rawDigest)) throw new WorkConflict("无法核对原图的原始内容。");
  const intent = ["gallery-mixed-relationship-v1", library, id, version, rawDigest, source.kind, sourceIndices];
  const namespace = await transport.digest(JSON.stringify([...intent, "axes"]));
  check();
  if (!namespace || !/^[a-f0-9]{64}$/.test(namespace)) throw new WorkConflict("无法分配副本行列标识。");
  const { draft } = planEditableRelationshipMatrixCopy(source, sourceIndices, (axis, index) => axis + "-" + namespace + "-" + (index + 1));
  const document = normalizeDocument("matrix", serializeMatrixFile(draft));
  const digest = await transport.digest(JSON.stringify([...intent, "copy", document]));
  check();
  if (!digest || !/^[a-f0-9]{64}$/.test(digest)) throw new WorkConflict("无法分配独立副本标识。");
  const targetId = "work-" + digest, operationId = "relationship-copy-" + digest;
  if (targetId === id || !validId(targetId) || !validId(operationId)) throw new WorkConflict("无法分配独立副本标识。");
  const uncertain = "未能核实坐标副本（记录 " + targetId.slice(-8) + "）。请回原库核对；不会自动重发写入。";
  const moved = "同一坐标副本已不在活动 v1，未覆盖，请从原库核对。";

  async function verify() {
    try {
      const copy = await transport.read(targetId);
      check();
      if (copy?.id !== targetId || copy.body?.id !== targetId || copy.body.kind !== "matrix" || copy.version !== 1) {
        throw new WorkConflict(moved);
      }
      if (copy.body.document !== document || !await transport.receipt(targetId, operationId)) throw new WorkConflict(uncertain);
      check();
      const after = await transport.list();
      check();
      if (!active(after, targetId, "matrix", 1)) throw new WorkConflict(moved);
      return { id: targetId, version: 1 as const };
    } catch (issue) {
      if (issue instanceof WorkConflict) throw issue;
      throw new WorkConflict(uncertain);
    }
  }

  const listed = await transport.list();
  check();
  if (listed.some(row => row.id === targetId)) return verify();
  if (!active(listed, id, "chart", version)) throw new WorkConflict(changed);
  const head = await transport.read(id);
  check();
  if (head?.id !== id || head.body?.id !== id || head.body.kind !== "chart" ||
      head.version !== version || head.body.document !== raw) throw new WorkConflict(changed);
  const now = await transport.list();
  check();
  if (now.some(row => row.id === targetId)) return verify();
  if (!active(now, id, "chart", version)) throw new WorkConflict(changed);
  const target: Item = { id: targetId, version: 0, body: { id: targetId, kind: "matrix", document } };
  try { await transport.submit(target, operationId, check); }
  catch (issue) {
    check();
    if (issue instanceof RelationshipCopyRejection) throw issue;
    // After this point only reads are allowed, even after a lost acknowledgement.
  }
  check();
  return verify();
}
