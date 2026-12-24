import { readDocumentJson, sameDocumentValue, type JsonValue } from "../../shared/document-json";
import { itemsRoute, normalizeDocument, type Item } from "../../shared/work-items";
import { validId, type WorkSummary } from "../../shared/work-library";
import { readMatrixFile, serializeMatrixDraft, type MatrixDraft } from "../../shared/matrix-document";
import { measurementAt, replaceMatrixCell } from "../../shared/matrix-value-edit";
import { request, workClient, WorkConflict } from "./studio/work-client";
import { nativeObservationUnitConflict } from "../../shared/charts/native-observation-unit-merge";
import { defaultChartAppearance } from "../../shared/charts/chart-document";
import { joinedHeaders, pinWorkVisit } from "./work-session-headers";

export function joinedDirectory() {
  return request<{ items: WorkSummary[] }>(itemsRoute).then(result => result.items);
}

type Field = JsonValue | undefined;
function isMap(value: Field): value is Record<string, Field> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function changed(path: string): never {
  throw new WorkConflict("其他页面也修改了 " + path + "。已保留本次输入，不会覆盖工作库。");
}

export function mergeFields(base: Field, mine: Field, theirs: Field, path = "作品", stableMatrix = false): Field {
  if (sameDocumentValue(base, mine)) return theirs;
  if (sameDocumentValue(base, theirs) || sameDocumentValue(mine, theirs)) return mine;
  if (isMap(base) && isMap(mine) && isMap(theirs)) {
    const keys = new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)]);
    const own = (o: Record<string, Field>, k: string) => Object.hasOwn(o, k) ? o[k] : undefined;
    return Object.fromEntries([...keys].flatMap(key => {
      const field = mergeFields(own(base, key), own(mine, key), own(theirs, key), path + "." + key, stableMatrix);
      return field === undefined ? [] : [[key, field]];
    }));
  }
  // The matrix reader guarantees stable, unique row/column IDs. Only merge
  // numeric cells after verifying all three documents keep the exact same axes.
  if (stableMatrix && /^作品\.(?:spec\.(?:rows(?:\.\d+\.values)?|measures)|weights)$/.test(path) &&
      Array.isArray(base) && Array.isArray(mine) && Array.isArray(theirs) &&
      base.length === mine.length && base.length === theirs.length) {
    return base.map((value, i) => mergeFields(value, mine[i], theirs[i], path + "." + i, true) as JsonValue);
  }
  // Do not reconcile arrays by position: a reordered series could silently change the selected model.
  return changed(path);
}

function comparable(kind: Item["body"]["kind"], document: string) {
  const value = readDocumentJson(normalizeDocument(kind, document));
  // The portable format omits default appearances. Materialize them for CAS so
  // changing a theme and a palette on a previously plain chart can commute.
  if (kind === "chart" && isMap(value) && !Object.hasOwn(value, "libraryAppearance")) {
    const { theme, paletteMode, labelPosition } = defaultChartAppearance;
    value.libraryAppearance = { theme, paletteMode, labelPosition };
  }
  return value;
}

// Matrix row colors are indexed in the portable file, but overrides are keyed by
// stable identity. Call only with three verified identical sets of ordered IDs.
function checkUnderlay(head: Field, next: Field, version: number) {
  if (!isMap(head) || !isMap(next) || !Array.isArray(head.rowIds) ||
      !isMap(head.presentation) || !isMap(head.presentation.figureStyle)) return;
  const locks = head.presentation.figureStyle.rowColors;
  if (!Array.isArray(locks) || !locks.length) return;
  const covered = new Set(locks.flatMap(entry => isMap(entry) && typeof entry.id === "string" ? [entry.id] : []));
  const colors = (value: Record<string, Field>): Record<string, Field> => isMap(value.appearance) &&
    isMap(value.appearance.rowColorOverrides) ? value.appearance.rowColorOverrides : {};
  const old = colors(head), requested = colors(next);
  if (head.rowIds.some((id, i) => typeof id === "string" && covered.has(id) && old[`row-${i}`] !== requested[`row-${i}`])) {
    throw new WorkConflict(`v${version} 中该行已被作品样式覆盖，原色未改动。如有待稿请先下载，再刷新矩阵核对。`);
  }
}

function matrixUnits(doc: Record<string, Field>): Field {
  const spec = doc.spec;
  return isMap(spec) && Array.isArray(spec.measures)
    ? spec.measures.map(measure => isMap(measure) ? measure.unit ?? null : null) as Field
    : undefined;
}

export interface JoinedChange { before: Item; after: Item }

export async function saveJoinedItem(base: Item, document: string): Promise<Item> {
  return (await saveJoinedChange(base, document)).after;
}

export async function saveJoinedChange(base: Item, document: string, operation?: MatrixOperation,
    attempted?: string): Promise<JoinedChange> {
  if (base.id !== base.body.id) throw new WorkConflict("作品内外 ID 不一致。");
  if (operation) return saveMatrixCell(base, document, operation, attempted);
  const check = pinWorkVisit(joinedHeaders()["X-WildBench-Library"]);
  const kind = base.body.kind;
  const mine = comparable(kind, document);
  const before = base.version ? comparable(kind, base.body.document) : null;
  for (let attempt = 0; attempt < 3; attempt++) {
    check();
    const current = base.version ? await workClient.read(base.id) : base;
    check();
    if (current.id !== base.id || current.body.id !== base.id || current.version < base.version || current.body.kind !== kind) throw new WorkConflict("作品身份不匹配。");
    const latest = current.version ? comparable(kind, current.body.document) : null;
    if (kind === "chart" && current.version !== base.version) {
      const axis = nativeObservationUnitConflict(before, mine, latest);
      if (axis) throw new WorkConflict(`${axis}的登记单位与另一版本的原值或界线同时改变，不能跨版本合并。本次未提交；请保留草稿，刷新核对后再保存。数值不会自动换算。`);
    }
    let stableMatrix = false;
    if (kind === "matrix" && isMap(before) && isMap(mine) && isMap(latest)) {
      stableMatrix = ["rowIds", "columnIds"].every(key => Array.isArray(before[key]) &&
        sameDocumentValue(before[key], mine[key]) && sameDocumentValue(before[key], latest[key]));
      if (!stableMatrix && !sameDocumentValue(before, mine) && !sameDocumentValue(before, latest) &&
          !sameDocumentValue(mine, latest)) changed("矩阵行列顺序");
      // Zero and missing values do not change in a unit conversion. A
      // concurrent edit to either could pass a positional merge and be
      // relabeled as the new unit without actually being converted.
      if (stableMatrix && current.version !== base.version && !sameDocumentValue(before, mine) &&
          (!sameDocumentValue(matrixUnits(before), matrixUnits(mine)) ||
           !sameDocumentValue(matrixUnits(before), matrixUnits(latest)))) {
        throw new WorkConflict("登记单位或工作库版本已变化，不能跨版本合并换算。请刷新并重新核对整列。");
      }
    }
    const next = current.version ? mergeFields(before, mine, latest, "作品", stableMatrix) : mine;
    if (current.version && sameDocumentValue(next, latest)) return { before: current, after: current };
    if (stableMatrix) checkUnderlay(latest, next, current.version);
    try {
      const saved = await workClient.save(current, JSON.stringify(next));
      check();
      if (saved.id !== current.id || saved.body.id !== current.id || saved.body.kind !== kind ||
          saved.version !== current.version + 1 || !sameDocumentValue(comparable(kind, saved.body.document), next)) {
        throw new Error("回执与提交不一致，请重新读取工作库核对。");
      }
      return { before: current, after: saved };
    } catch (issue) {
      if (!(issue instanceof WorkConflict) || !base.version || attempt === 2) throw issue;
    }
  }
  throw new WorkConflict("工作库持续变化，未覆盖其他修改。");
}

export interface MatrixOperation {
  operationId: string;
  library: string;
  id: string;
  baseVersion: number;
  previous?: { operationId: string; baseVersion: number };
}

// A persisted intent may refer only to an existing joined matrix and a single
// scalar cell. The attempted draft locates that cell even for A -> B -> A.
async function saveMatrixCell(base: Item, document: string, op: MatrixOperation, attempted?: string): Promise<JoinedChange> {
  const prior = op.previous;
  if (base.body.kind !== "matrix" || !validId(base.id) || !validId(op.operationId) || op.id !== base.id ||
      !op.library || !Number.isSafeInteger(op.baseVersion) || op.baseVersion < 1 ||
      !Number.isSafeInteger(base.version) || base.version < op.baseVersion ||
      Boolean(prior) !== (attempted !== undefined) || (prior && (!validId(prior.operationId) ||
        prior.operationId === op.operationId || !Number.isSafeInteger(prior.baseVersion) ||
        prior.baseVersion < 1 || prior.baseVersion > op.baseVersion))) {
    throw new WorkConflict("待保存操作与原矩阵或版本不符。");
  }
  const check = pinWorkVisit(op.library);
  check();
  const original = readMatrixFile(base.body.document);
  const first = readMatrixFile(attempted ?? document);
  const desired = attempted === undefined ? first : readMatrixFile(document);
  const row = original.spec.rows.findIndex((r, i) => !sameDocumentValue(r.values, first.spec.rows[i]?.values));
  const column = original.spec.rows[row]?.values.findIndex((v, i) => v !== first.spec.rows[row]?.values[i]) ?? -1;
  const value = (draft: MatrixDraft) => draft.spec.rows[row]?.values[column];
  const citation = (draft: MatrixDraft) => measurementAt(draft, row, column);
  const patch = (draft: MatrixDraft, target: MatrixDraft) =>
    replaceMatrixCell(draft, row, column, { value: value(target), handEdited: true });
  if (column < 0 || !original.rowIds || !original.columnIds ||
      !sameDocumentValue(patch(original, first), first) ||
      !sameDocumentValue(patch(original, desired), desired)) changed("矩阵待稿的行列或其它字段");
  const goal = value(desired);
  function cell(draft: MatrixDraft, source: MatrixDraft) {
    const next = replaceMatrixCell(draft, row, column, {
      value: value(source), handEdited: citation(source)?.handEdited ?? true,
    });
    return normalizeDocument("matrix", serializeMatrixDraft(next));
  }
  async function latest() {
    check();
    const item = await workClient.read(base.id);
    check();
    if (item.id !== base.id || item.body.id !== base.id || item.body.kind !== "matrix" ||
        !Number.isSafeInteger(item.version) || item.version < base.version) throw new WorkConflict("矩阵身份或版本不符。");
    const draft = readMatrixFile(item.body.document);
    const identity = (d: MatrixDraft) => {
      const r = d.spec.rows[row];
      return [d.presetId, d.spec.kind, d.rowIds, d.columnIds, d.spec.measures, r?.name, r?.provider, r?.group, r?.participant];
    };
    if (!sameDocumentValue(identity(original), identity(draft))) changed("矩阵行列、模型、方向或单位");
    return { item, draft };
  }
  async function accepted(head: Item, intent: Pick<MatrixOperation, "operationId" | "baseVersion">) {
    check();
    const { version, acceptedVersion } = await workClient.matrixReceipt(head, intent.operationId);
    check();
    if (version !== head.version || (acceptedVersion !== null && acceptedVersion <= intent.baseVersion)) {
      throw new WorkConflict("矩阵操作凭据与原版本不符。请保留待稿核对。");
    }
    return acceptedVersion;
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const { item, draft } = await latest();
    const previous = prior && (await accepted(item, prior)) !== null ? first : original;
    const from = value(previous);
    const recorded = item.version > op.baseVersion ? await accepted(item, op) : null;
    const current = value(draft);
    if (!sameDocumentValue(citation(draft), citation(recorded === null ? previous : desired))) changed("矩阵单元格出处");
    if (recorded !== null || current === goal) {
      if (current !== goal) changed("已保存的矩阵单元格");
      if (recorded === null && from !== goal) throw new WorkConflict("矩阵当前值相同，但未确认本次操作，请保留待稿核对。");
      // No-op after a verified cancellation or an already committed edit.
      return { before: item, after: item };
    }
    if (current !== from) changed("矩阵单元格");
    const next = cell(draft, desired);
    let uncertain = false, saved: Item | undefined;
    check();
    try {
      saved = await workClient.save(item, next, { operationId: op.operationId, verify: () => { uncertain = true; } });
    } catch (error) {
      // A rejected CAS reserves no operation. Re-read and prove this token
      // absent before rebasing the same cell; never re-send after ambiguous I/O.
      if (!uncertain && error instanceof WorkConflict && attempt < 2) continue;
      if (!uncertain) throw error;
    }
    check();
    if (saved && (saved.id !== item.id || saved.body.id !== item.id || saved.body.kind !== "matrix" ||
        saved.version !== item.version + 1 || saved.body.document !== next)) {
      throw new Error("回执与矩阵提交不一致，请保留待稿。");
    }
    // Even the first 200 may have been delayed after commit. Check the small
    // active receipt before dropping the recovery entry or enabling undo.
    let minimum = item.version;
    if (!uncertain && saved) {
      const receipt = await workClient.matrixReceipt(saved, op.operationId);
      check();
      if (receipt.acceptedVersion !== saved.version) throw new WorkConflict("未确认矩阵保存凭据，请保留待稿核对。");
      if (receipt.version === saved.version) return { before: item, after: saved };
      minimum = receipt.version;
    }
    const head = await latest();
    if (head.item.version < minimum || await accepted(head.item, op) !== item.version + 1) {
      throw new Error("未确认矩阵保存凭据，当前活动版本 v" + head.item.version + "。请保留待稿并核对。");
    }
    if (value(head.draft) !== goal || !sameDocumentValue(citation(head.draft), citation(desired))) changed("已保存的矩阵单元格");
    // An old receipt may precede a peer edit. Undo only this cell, not the
    // entire historical body preceding that receipt.
    const before = { ...item, body: { ...item.body, document: cell(head.draft, previous) } };
    return { before, after: head.item };
  }
  throw new WorkConflict("工作库持续变化，未覆盖其他修改。");
}
