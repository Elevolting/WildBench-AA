import { editBenchmarkEditionMatrixWork, type BenchmarkEditionMatrixEdit, type BenchmarkEditionMatrixWork }
  from "../../../../shared/charts/benchmark-edition-matrix-work";
import { numericText, parseDecimalNumber } from "../../../../shared/ranking-number";

export type BenchmarkEditionInput = { state: "missing" } | { state: "value"; text: string };
export type BenchmarkEditionCellInput = Omit<BenchmarkEditionMatrixEdit, "value"> & { input: BenchmarkEditionInput };

export function benchmarkEditionInput(value: number | null): BenchmarkEditionInput {
  return value === null ? { state: "missing" } : { state: "value", text: String(value) };
}
export function benchmarkEditionCellKey(rowId: string, columnId: string) { return JSON.stringify([rowId, columnId]); }

export function benchmarkEditionPairEditor(work: BenchmarkEditionMatrixWork, rowOrdinal: number, metricOrdinal: number) {
  const { pairs, rows, native: { spec } } = work;
  const rowIndex = rows.findIndex(row => row.rowOrdinal === rowOrdinal), pairIndex = pairs.findIndex(pair => pair.metricOrdinal === metricOrdinal);
  if (rowIndex < 0 || pairIndex < 0) throw new TypeError("找不到已确认的原行及完整指标对。");
  const row = rows[rowIndex], metric = spec.editionMetrics[pairIndex];
  return { row: spec.rows[rowIndex], rowId: row.rowId, metric, cells: ([0, 1] as const).map(side => {
    const i = pairIndex * 2 + side;
    return { columnId: pairs[pairIndex].columns[side].columnId, edition: spec.editions[side], definition: metric.definitions[side],
      editionOrdinal: side + 1, axis: spec.measures[i], captured: row.captured[i], current: spec.rows[rowIndex].values[i] };
  }) };
}

export class BenchmarkEditionInputError extends TypeError {
  constructor(readonly rowOrdinal: number, readonly metricOrdinal: number, message: string) { super(message); }
}

export function applyBenchmarkEditionInputs(work: BenchmarkEditionMatrixWork, requested: readonly BenchmarkEditionCellInput[]): string {
  const edits = requested.map(({ rowId, columnId, input }): BenchmarkEditionMatrixEdit => {
    const row = work.rows.find(item => item.rowId === rowId);
    const pairIndex = work.pairs.findIndex(item => item.columns.some(column => column.columnId === columnId));
    if (!row || pairIndex < 0) throw new TypeError("待编辑的原行或指标对已变化，请重新读回。");
    if (input.state === "missing") return { rowId, columnId, value: null };
    if (input.state !== "value") throw new TypeError("请选择数值或未报告。");
    const text = numericText(input.text), value = parseDecimalNumber(text);
    const maximum = work.native.spec.editionMetrics[pairIndex].maximum, metricOrdinal = work.pairs[pairIndex].metricOrdinal;
    if (value === null || value < 0 || value > maximum || (value === 0 && text.startsWith("-"))) {
      throw new BenchmarkEditionInputError(row.rowOrdinal, metricOrdinal,
        "原图第 " + row.rowOrdinal + " 条 · 指标对 " + metricOrdinal + "：填 0–" + maximum + " 的原数，或明确选择未报告。");
    }
    return { rowId, columnId, value };
  });
  return editBenchmarkEditionMatrixWork(work, edits);
}
