import { readChartDocument } from "../../shared/charts/chart-document";
import type { MetricChartSpec } from "../../shared/charts/chart-spec";
import { rankCorrelationMatrixPairs } from "../../shared/charts/rank-correlation-matrix-copy";
import { editRawMetricMatrixWork, makeRawMetricMatrixWorkDocument, readRawMetricMatrixWorkDocument, writeRawMetricMatrixWorkDocument }
  from "../../shared/charts/raw-metric-matrix-work";
import { classifyTernaryMatrixRows } from "../../shared/charts/ternary-matrix-copy";
import { defaultMatrixAppearance, type MatrixDraft } from "../../shared/matrix-document";
import { numericText, parseDecimalNumber } from "../../shared/ranking-number";
import type { Item } from "../../shared/work-items";
import { validId } from "../../shared/work-library";
import { rankCorrelation } from "./sample-statistics";

type Mode = "rank-correlation" | "ternary";
type Graph = MetricChartSpec & { kind: Mode };

export interface RawMetricCopyRoster {
  library: string;
  item: Item;
  spec: Graph;
  visible: readonly number[];
  excluded: number;
}

/** Preview only. The exact native codec is re-run on confirmation; this basic
 * roster is not permission to copy fields the ordinary parser may ignore. */
export function inspectRawMetricCopy(library: string, item: Item): RawMetricCopyRoster {
  if (!validId(library) || !validId(item.id) || item.body.id !== item.id || item.body.kind !== "chart" ||
      !Number.isSafeInteger(item.version) || item.version < 1 || typeof item.body.document !== "string") {
    throw new TypeError("只可从当前库中已保存的原图核对原值。");
  }
  const { spec } = readChartDocument(item.body.document);
  if (spec.kind !== "rank-correlation" && spec.kind !== "ternary") throw new TypeError("此确认入口只适用于秩相关或三元构成。");
  const membership = spec.selection ?? spec.rows.map((_, i) => i);
  const selected = new Set(membership);
  const order = spec.kind === "rank-correlation" ? membership : spec.rows.flatMap((_, i) => selected.has(i) ? [i] : []);
  const visible = order.filter(i => !spec.rows[i].hidden);
  return { library, item: { id: item.id, version: item.version, body: { ...item.body } }, spec: { ...spec, kind: spec.kind },
    visible, excluded: spec.rows.length - visible.length };
}

function explicitRows(roster: RawMetricCopyRoster, selection: readonly number[]) {
  const check = new Set(selection);
  const accepted = roster.visible.filter(i => check.has(i));
  if (accepted.length !== check.size || check.size !== selection.length || selection.some(i => Object.is(i, -0))) {
    throw new TypeError("勾选项重复、已经隐藏或不在此原图。");
  }
  return accepted;
}

/** Pure computed annotations; never serialized as editable input or raw cells. */
function derive(draft: MatrixDraft) {
  if (draft.spec.kind === "rank-correlation") {
    return { kind: "rank-correlation" as const, pairs: rankCorrelationMatrixPairs(draft).map(pair => {
      const rho = rankCorrelation(pair.observations);
      return { ...pair, rho, reason: rho !== null ? null : pair.commonCount < 3 ? "insufficient" as const : "constant" as const };
    }) };
  }
  return { kind: "ternary" as const, rows: classifyTernaryMatrixRows(draft) };
}

export function previewRawMetricCopy(roster: RawMetricCopyRoster, selection: readonly number[]) {
  const indices = explicitRows(roster, selection);
  if (!indices.length) return null;
  const { selection: _savedRawSelection, ...spec } = roster.spec;
  void _savedRawSelection;
  const draft: MatrixDraft = { spec: { ...spec, rows: indices.map(i => spec.rows[i]) }, presetId: "preview-only",
    rowIds: indices.map(i => "observed-" + i), columnIds: spec.measures.map((_, i) => "source-column-" + i),
    weights: spec.measures.map(() => 0), sortByWeighted: false, appearance: defaultMatrixAppearance };
  return { indices, computed: derive(draft) };
}

export interface RawMetricCopyConfirmation {
  kind: Mode;
  library: string;
  item: Item;
  originalIndices: readonly number[];
  privateWire: string;
}

export async function prepareRawMetricCopyConfirmation(roster: RawMetricCopyRoster,
  selection: readonly number[]): Promise<RawMetricCopyConfirmation> {
  const originalIndices = explicitRows(roster, selection);
  if (!originalIndices.length) throw new TypeError("请至少勾选一条可见原始记录。");
  const { kind } = roster.spec;
  const { library, item } = roster;
  const document = await makeRawMetricMatrixWorkDocument(kind, { library, id: item.id, version: item.version, raw: item.body.document },
    originalIndices);
  return { kind, library, item, originalIndices, privateWire: writeRawMetricMatrixWorkDocument(document) };
}

export function readRawMetricEditorModel(wire: string) {
  const work = readRawMetricMatrixWorkDocument(wire);
  const { columnIds, rows, draft, kind } = work;
  return { kind, columns: columnIds.map((id, i) => ({ id, axis: draft.spec.measures[i] })),
    rows: rows.map(({ rowId, sourceIndex }, i) => ({ id: rowId, sourceOrdinal: sourceIndex + 1,
      name: draft.spec.rows[i].name, provider: draft.spec.rows[i].provider, group:draft.spec.rows[i].group, raw: [...draft.spec.rows[i].values] })),
    description: draft.spec.description, source: draft.spec.source, derived: derive(draft) };
}

export type RawMetricInput = { kind: "number"; text: string } | { kind: "missing" };
export interface RawMetricCellInput { rowId: string; columnId: string; input: RawMetricInput }

function registeredNumber(kind: Mode, input: RawMetricInput): number | null {
  if (input.kind === "missing") return null;
  if (input.kind !== "number" || typeof input.text !== "string") throw new TypeError("只能明确填写原数值或选择缺测。");
  const text = numericText(input.text);
  if (!text) throw new TypeError("空白不是零或缺测；请填数字或明确选缺测。");
  const value = parseDecimalNumber(text);
  if (value === null || Math.abs(value) > 1e15 || Object.is(Number(text), -0) || (kind === "ternary" && value < 0)) {
    throw new TypeError("请按原登记单位填写合法数字，不填派生百分数、单位或负零；三元组成不能为负。");
  }
  return value;
}

export type RawMetricEditResult = { kind: "ready"; wire: string } | { kind: "unchanged" } | { kind: "invalid"; message: string };

/** No ranks/shares are accepted as inputs, and only stable existing raw cells
 * can be changed. Validate every input before producing one full next draft. */
export function prepareRawMetricEditorInputs(wire: string, inputs: readonly RawMetricCellInput[]): RawMetricEditResult {
  try {
    const work = readRawMetricMatrixWorkDocument(wire);
    const old = writeRawMetricMatrixWorkDocument(work);
    const next = editRawMetricMatrixWork(old, inputs.map(({ rowId, columnId, input }) =>
      ({ rowId, columnId, value: registeredNumber(work.kind, input) })));
    return old === next ? { kind: "unchanged" } : { kind: "ready", wire: next };
  } catch (issue) {
    return { kind: "invalid", message: issue instanceof Error ? issue.message : String(issue) };
  }
}
