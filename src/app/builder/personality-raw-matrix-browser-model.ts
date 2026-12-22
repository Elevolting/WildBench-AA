import { readChartDocument } from "../../shared/charts/chart-document";
import type { MetricChartSpec } from "../../shared/charts/chart-spec";
import { assertPersonalityRawUpdate, makePersonalityRawMatrixWork, personalityRawPrivateView, projectPublicPersonalityRawSpec,
  readPersonalityRawMatrixWork, writePersonalityRawMatrixWork, type PersonalityCopyChoice, type PersonalityHead }
  from "../../shared/charts/personality-raw-matrix-work";
import { numericText, parseDecimalNumber } from "../../shared/ranking-number";
import type { Item } from "../../shared/work-items";
import { validId } from "../../shared/work-library";

type PersonalityKind = "personality-tree" | "personality-ranking" | "fingerprint" | "trait-elo";
type Selection = { includeFullPool: boolean; first: number | null; second: number | null };
export const emptyPersonalitySelection: Readonly<Selection> = Object.freeze({ includeFullPool: false, first: null, second: null });

function marker(library: string, item: Item): Readonly<PersonalityHead> {
  if (!validId(library) || !validId(item.id) || item.body.id !== item.id || item.body.kind !== "chart" ||
      !Number.isSafeInteger(item.version) || item.version < 1 || typeof item.body.document !== "string") {
    throw new TypeError("只能核对当前已加入库的已保存原特质作品。");
  }
  return Object.freeze({ library, id: item.id, version: item.version, raw: item.body.document });
}

function isPersonalityKind(kind: string): kind is PersonalityKind {
  return kind === "personality-tree" || kind === "personality-ranking" || kind === "fingerprint" || kind === "trait-elo";
}

function labels(spec: MetricChartSpec) {
  return {
    title: spec.title, description: spec.description, source: spec.source, referenceUrl: spec.referenceUrl,
    traits: spec.measures.map(axis => ({ ...axis })),
    rawRankingWeights: spec.weights === undefined ? undefined : [...spec.weights],
    pool: spec.rows.map((row, i) => ({ sourceOrdinal: i + 1, name: row.name, provider: row.provider,
      group: row.group, raw: [...row.values] })),
  };
}

function checkedSpec(raw: string): MetricChartSpec & { kind: PersonalityKind } {
  const { spec } = readChartDocument(raw);
  if (!isPersonalityKind(spec.kind) || !("measures" in spec)) throw new TypeError("此入口仅适用于四类人格特质图。");
  if (spec.selection !== undefined || spec.rows.some(row => row.hidden === true)) {
    throw new TypeError("原输入池含隐藏或筛选；不会公开隐藏行或擅自重算。");
  }
  return { ...spec, kind: spec.kind };
}

/** Roster preview is not the strict original-bytes authorization. */
export function inspectPersonalityCopy(library: string, item: Item) {
  const original = marker(library, item);
  const spec = checkedSpec(original.raw);
  return { original, kind: spec.kind, ...labels(spec) };
}

export function samePersonalitySource(source: Readonly<PersonalityHead>, library: string, item: Item) {
  try {
    const current = marker(library, item);
    return current.library === source.library && current.id === source.id && current.version === source.version &&
      current.raw === source.raw;
  } catch { return false; }
}

function choice(kind: PersonalityKind, size: number, selection: Readonly<Selection>): PersonalityCopyChoice {
  if (selection.includeFullPool !== true) throw new TypeError("请明确确认保留完整原输入池，不生成子集。");
  const real = (i: number | null): i is number => i !== null && Number.isInteger(i) && !Object.is(i, -0) && i >= 0 && i < size;
  const { first, second } = selection;
  if (kind === "fingerprint") {
    if (!real(first) || second !== null) throw new TypeError("指纹只选择一个独立的原始记录。");
    return { kind, originalIndex: first };
  }
  if (kind === "trait-elo") {
    if (!real(first) || !real(second) || first === second) throw new TypeError("Elo 需选择两个不同原始记录并保留左右顺序。");
    return { kind, originalFirst: first, originalSecond: second };
  }
  if (first !== null || second !== null) throw new TypeError("特质树和排名只确认完整原输入池。");
  return { kind: "pool" };
}

export async function preparePersonalityCopyConfirmation(roster: ReturnType<typeof inspectPersonalityCopy>, selection: Readonly<Selection>) {
  // Reopen captured exact bytes and do not trust mutable preview rows/axis/weights.
  const original = Object.freeze({ ...roster.original });
  const spec = checkedSpec(original.raw);
  const selected = choice(spec.kind, spec.rows.length, selection);
  const work = await makePersonalityRawMatrixWork(original, selected);
  return { original, choice: selected, kind: spec.kind, privateWire: writePersonalityRawMatrixWork(work) };
}

export function readPersonalityRawEditorModel(wire: string) {
  const work = readPersonalityRawMatrixWork(wire);
  const native = projectPublicPersonalityRawSpec(work);
  const model = labels(native);
  const checked = personalityRawPrivateView(work);
  return {...model, kind: native.kind, locallyEdited: work.locallyEdited,
    traits: model.traits.map((axis, i) => ({ id: work.draft.columnIds![i], axis })),
    pool: model.pool.map((row, i) => ({ ...row, id: work.draft.rowIds![i],
      viewRole: checked.kind === "fingerprint" && checked.originalIndex === i ? "fingerprint" as const :
        checked.kind === "trait-elo" && checked.originalFirst === i ? "first" as const :
        checked.kind === "trait-elo" && checked.originalSecond === i ? "second" as const : null })) };
}

export type PersonalityRawCell = { rowId: string; columnId: string;
  input: { kind: "number"; text: string } | { kind: "missing" } };

function rawValue(input: PersonalityRawCell["input"]): number | null {
  if (input.kind === "missing") return null;
  if (input.kind !== "number" || typeof input.text !== "string") throw new TypeError("只能明确修改原始数字或选择缺测。");
  const text = numericText(input.text);
  const n = parseDecimalNumber(text);
  if (!text || n === null || Math.abs(n) > 1e15 || Object.is(Number(text), -0)) {
    throw new TypeError("请输入有限原值，或明确选择缺测；不能填单位、派生概率或负零。");
  }
  return n;
}

/** A caller gets one validated full private body, never partially changed cells. */
export function preparePersonalityEditorInputs(wire: string, inputs: readonly PersonalityRawCell[]):
  { kind: "ready"; wire: string } | { kind: "unchanged" } | { kind: "invalid"; message: string } {
  try {
    const before = readPersonalityRawMatrixWork(wire), { draft } = before;
    const rows = new Map(draft.rowIds!.map((id, i) => [id, i]));
    const columns = new Map(draft.columnIds!.map((id, i) => [id, i]));
    const grouped = new Map<number, Map<number, number | null>>();
    for (const { rowId, columnId, input } of inputs) {
      const row = rows.get(rowId), col = columns.get(columnId);
      if (row === undefined || col === undefined) throw new TypeError("只可编辑已有稳定原始行列。");
      const edits = grouped.get(row) ?? new Map();
      if (edits.has(col)) throw new TypeError("同一原始格不能在一次保存中填写两次。");
      edits.set(col, rawValue(input));
      grouped.set(row, edits);
    }
    let changed = false;
    const nextRows = draft.spec.rows.map((row, i) => {
      const edits = grouped.get(i);
      if (!edits) return row;
      return { ...row, values: row.values.map((previous, j) => {
        if (!edits.has(j)) return previous;
        const next = edits.get(j)!;
        if (previous !== next) changed = true;
        return next;
      }) };
    });
    if (!changed) return { kind: "unchanged" };
    const after = { ...before, locallyEdited: true, draft: { ...draft, spec: { ...draft.spec, rows: nextRows } } };
    assertPersonalityRawUpdate(before, after);
    return { kind: "ready", wire: writePersonalityRawMatrixWork(after) };
  } catch (issue) { return { kind: "invalid", message: issue instanceof Error ? issue.message : String(issue) }; }
}
