"use client";

import { useMemo, useRef, useState } from "react";
import { Download, ImageDown, RotateCcw, Save } from "lucide-react";
import { exportUnlinkedBenchmarkEditionChart, projectBenchmarkEditionMatrixToGallery,
  type BenchmarkEditionMatrixWork } from "../../../../shared/charts/benchmark-edition-matrix-work";
import { BenchmarkEditionView } from "../../chart-library/benchmark-edition-view";
import { ChartPaper, chartDrawing } from "../../chart-library/chart-library-artwork";
import { exportChartPng } from "../../chart-library/export-chart-png";
import { downloadJson } from "../../download-json";
import { WorkspaceHeader, WorkspaceMain } from "../../workspace-header";
import { applyBenchmarkEditionInputs, benchmarkEditionCellKey, benchmarkEditionInput, BenchmarkEditionInputError,
  benchmarkEditionPairEditor, type BenchmarkEditionCellInput, type BenchmarkEditionInput } from "./studio-benchmark-edition-panel-model";
import { useBenchmarkEditionSession } from "./studio-benchmark-edition-session";
import styles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";
import paint from "./studio-timeline-protected-panel.module.css";

type Pick = { row: number; pair: number };
type ExportKind = "private" | "native" | "png";
const text = (value: number | null) => value === null ? "—（未报告）" : String(value);
const fieldWidth = { minInlineSize: 0, maxInlineSize: "100%" } as const;
const choiceWidth = { ...fieldWidth, flex: "1 1 12rem" } as const;
const touchControl = { ...fieldWidth, minBlockSize: 44, boxSizing: "border-box" } as const;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

export function BenchmarkEditionCells({ work, pick, setPick, disabled, onDirty, onSave }: {
  work: BenchmarkEditionMatrixWork; pick: Pick; setPick(value: Pick): void; disabled: boolean;
  onDirty(value: boolean): void; onSave(wire: string): void;
}) {
  const staged = useRef(new Map<string, BenchmarkEditionCellInput>());
  const [draft, setDraft] = useState<ReadonlyMap<string, BenchmarkEditionCellInput>>(() => new Map());
  const [error, setError] = useState("");
  const rowOrdinal = work.rows.some(item => item.rowOrdinal === pick.row) ? pick.row : work.rows[0].rowOrdinal;
  const metricOrdinal = work.pairs.some(item => item.metricOrdinal === pick.pair) ? pick.pair : work.pairs[0].metricOrdinal;
  const { rowId, metric, cells } = benchmarkEditionPairEditor(work, rowOrdinal, metricOrdinal);
  const key = (columnId: string) => benchmarkEditionCellKey(rowId, columnId);

  function update(map: Map<string, BenchmarkEditionCellInput>) {
    staged.current = map;
    setDraft(map);
    onDirty(!!map.size);
  }

  function record(columnId: string, current: number | null, input: BenchmarkEditionInput) {
    if (disabled) return;
    const next = new Map(staged.current);
    const original = benchmarkEditionInput(current);
    if ((input.state === "missing" && original.state === "missing") ||
        (input.state === "value" && original.state === "value" && original.text === input.text)) next.delete(key(columnId));
    else next.set(key(columnId), { rowId, columnId, input });
    update(next);
    setError("");
  }

  function submit() {
    try { onSave(applyBenchmarkEditionInputs(work, [...staged.current.values()])); }
    catch (problem) {
      if (problem instanceof BenchmarkEditionInputError) setPick({ row: problem.rowOrdinal, pair: problem.metricOrdinal });
      setError(message(problem));
    }
  }

  return <section className={paint.edits} aria-label="版本并排原值编辑">
    <h2>只改当前原值</h2>
    <p>按原图序号找同名行，按完整指标对显示左右版本。两边各用原单位和口径，不做差值、百分比转换或合并。
      0 是数值；未报告须单独选择。切换原行或指标会保留未保存输入。</p>
    <div className={paint.actions}>
      <label className={fieldStyles.field} style={choiceWidth}>定位原图记录
        <select id="studio-benchmark-editions-row" style={touchControl} disabled={disabled} value={rowOrdinal}
          onChange={event => setPick({ row: Number(event.currentTarget.value), pair: metricOrdinal })}>
          {work.rows.map((binding, index) => {
            const row = work.native.spec.rows[index];
            return <option key={binding.rowId} value={binding.rowOrdinal}>
              第 {binding.rowOrdinal} 条 · {row.name} · {row.provider} · {row.group}
            </option>;
          })}
        </select>
      </label>
      <label className={fieldStyles.field} style={choiceWidth}>定位完整指标对
        <select id="studio-benchmark-editions-pair" style={touchControl} disabled={disabled} value={metricOrdinal}
          onChange={event => setPick({ row: rowOrdinal, pair: Number(event.currentTarget.value) })}>
          {work.pairs.map((binding, index) => <option key={binding.metricOrdinal} value={binding.metricOrdinal}>
            指标对 {binding.metricOrdinal} · {work.native.spec.editionMetrics[index].label}
          </option>)}
        </select>
      </label>
    </div>
    <fieldset className={paint.fields} disabled={disabled} data-benchmark-edition-active-row={rowOrdinal}
      data-benchmark-edition-active-pair={metricOrdinal}>
      <legend>{metric.label} · {metric.unit} · 登记显示区间 0–{metric.maximum}</legend>
      <div className={paint.paired}>
        {cells.map(cell => {
          const input = draft.get(key(cell.columnId))?.input ?? benchmarkEditionInput(cell.current);
          const field = rowOrdinal + "-" + metricOrdinal + "-" + cell.editionOrdinal;
          return <div className={paint.record} key={cell.columnId} data-benchmark-edition-side={cell.editionOrdinal}>
            <strong>{cell.editionOrdinal === 1 ? "左版" : "右版"}：{cell.edition.label}</strong>
            <p>{cell.edition.protocol}</p><p>{cell.definition}{cell.axis.unit ? " · 原单位 " + cell.axis.unit : ""}</p>
            <p data-benchmark-original-value={cell.captured === null ? "missing" : cell.captured}>复制时原值：{text(cell.captured)}</p>
            <label className={fieldStyles.field} style={fieldWidth} htmlFor={"studio-benchmark-editions-state-" + field}>当前原值状态
              <select id={"studio-benchmark-editions-state-" + field} style={touchControl} value={input.state}
                aria-label={cell.edition.label + " · 当前原值状态"}
                onChange={event => record(cell.columnId, cell.current, event.currentTarget.value === "missing" ?
                  { state: "missing" } : { state: "value", text: cell.current === null ? "" : String(cell.current) })}>
                <option value="value">数值</option><option value="missing">未报告</option>
              </select>
            </label>
            {input.state === "value" && <label className={fieldStyles.field} style={fieldWidth} htmlFor={"studio-benchmark-editions-value-" + field}>当前原数
              <input id={"studio-benchmark-editions-value-" + field} style={touchControl} type="text" inputMode="decimal" autoComplete="off"
                aria-label={cell.edition.label + " · 当前原数"} value={input.text}
                onChange={event => record(cell.columnId, cell.current, { state: "value", text: event.currentTarget.value })}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key !== "Escape") return;
                  event.preventDefault();
                  record(cell.columnId, cell.current, benchmarkEditionInput(cell.current));
                }} />
            </label>}
          </div>;
        })}
      </div>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <div className={paint.actions}>
      <button type="button" id="studio-benchmark-editions-save" className={styles.presetApplyBtn}
        disabled={disabled || !draft.size} onClick={submit}><Save size={14} /> 保存所改原数</button>
      <button type="button" id="studio-benchmark-editions-cancel" className={styles.iconBtn} disabled={disabled || !draft.size}
        onClick={() => { update(new Map()); setError(""); }}>取消未保存修改</button>
    </div>
  </section>;
}

function BenchmarkEditionWorkspace({ library, id }: { library: string; id: string }) {
  const [pick, setPick] = useState<Pick>({ row: 0, pair: 0 });
  const state = useBenchmarkEditionSession(library, id);
  const { saved, pending, busy, error, notice, dirty, setDirty } = state;
  const work = saved?.work;
  const card = useRef<HTMLElement>(null);
  const visual = useMemo(() => work ? projectBenchmarkEditionMatrixToGallery(work) : null, [work]);
  const drawing = useMemo(() => visual ? chartDrawing(visual.spec, visual.appearance) : null, [visual]);

  function exporting(kind: ExportKind) {
    void state.exporting(async (saved, check) => {
      const stem = "wildbench-benchmark-editions-v" + saved.item.version;
      if (kind === "png") {
        const paper = card.current;
        if (!paper) throw new Error("原生并排图尚未就绪。");
        await exportChartPng(paper, stem + ".png", drawing?.dark ? "#0f172a" : "#ffffff", check);
      } else {
        const wire = kind === "private" ? saved.item.body.document : exportUnlinkedBenchmarkEditionChart(saved.work);
        await check();
        downloadJson(wire, stem + (kind === "private" ? "-private.json" : "-unlinked-chart.json"));
      }
    });
  }

  return <WorkspaceMain className={styles.workspace + " " + paint.workspace}>
    <WorkspaceHeader current="studio" guardStudioExit showWorkVersion={false} actions={null}
      hasUnsavedChangesAction={state.unsaved} commandBusyAction={state.working} />
    <div id="studio-benchmark-editions-protected" className={paint.page} aria-busy={busy}
      data-id={saved?.item.id} data-version={saved?.item.version}>
      <header className={paint.panelHead}>
        <div><h1>评测版本并排 · 私有原值</h1><p>同库活动版本：{saved ? "v" + saved.item.version : "待核对"}。固定保留两版定义及选中原行。</p></div>
        <button type="button" id="studio-benchmark-editions-refresh" className={styles.iconBtn} disabled={busy || (dirty && !pending)}
          onClick={state.refreshing}>重新读回</button>
      </header>
      {error && <p id="studio-benchmark-editions-issue" className={styles.error} role="alert">{error}</p>}
      <p id="studio-benchmark-editions-status" role="status">{busy ? "核对中…" : notice || (!saved && !error ? "正在核对原工作库…" : "")}</p>
      {pending && <div className={paint.actions}>
        <button id="studio-benchmark-editions-verify" className={styles.presetApplyBtn} type="button"
          disabled={busy} onClick={() => void state.verifyPending()}>核对本次保存（不会重发）</button>
      </div>}
      {saved && visual && drawing && <>
        <BenchmarkEditionCells key={saved.sequence} work={saved.work} pick={pick} setPick={setPick}
          disabled={busy || !!pending} onDirty={setDirty} onSave={wire => void state.save(wire)} />
        <div className={paint.actions}>
          <button type="button" id="studio-benchmark-editions-undo" className={styles.iconBtn}
            disabled={busy || dirty || !!pending || !saved.undo.length}
            onClick={() => void state.save(saved.undo.at(-1)!, true)}><RotateCcw size={14} /> 撤销上次保存</button>
        </div>
        <section aria-label="已保存原生并排图和导出">
          <div className={paint.actions}>
            <button type="button" id="studio-benchmark-editions-export-private" className={styles.iconBtn}
              disabled={busy || dirty || !!pending} onClick={() => exporting("private")}>
              <Download size={14} /> 完整保护 JSON
            </button>
            <button type="button" id="studio-benchmark-editions-export-native" className={styles.iconBtn}
              disabled={busy || dirty || !!pending} onClick={() => exporting("native")}>
              <Download size={14} /> 原生图表 JSON（无谱系）
            </button>
            <button type="button" id="studio-benchmark-editions-export-png" className={styles.iconBtn}
              disabled={busy || dirty || !!pending} onClick={() => exporting("png")}><ImageDown size={14} /> 导出原生 PNG</button>
          </div>
          <p>保护 JSON 含完整私有绑定和原值。原生 JSON/PNG 不附私有来源身份；普通图库虽可继续编辑原生 JSON，但不能用它还原此副本的谱系。</p>
          <div id="studio-benchmark-editions-preview">
            <ChartPaper spec={visual.spec} drawing={drawing} frame={undefined} place="studio" cardRef={card}>
              <BenchmarkEditionView spec={visual.spec} figureStyle={drawing.projected} paletteMode={visual.appearance.paletteMode} dark={drawing.dark} />
            </ChartPaper>
          </div>
        </section>
      </>}
    </div>
  </WorkspaceMain>;
}

export function StudioBenchmarkEditionProtectedPanel(props: { library: string; id: string }) {
  return <BenchmarkEditionWorkspace key={JSON.stringify([props.library, props.id])} {...props} />;
}
