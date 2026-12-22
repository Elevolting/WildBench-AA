"use client";

import { useMemo, useRef, useState } from "react";
import { Download, ImageDown, RotateCcw, Save } from "lucide-react";
import { projectCalibrationSnapshot, type CalibrationSnapshot } from "../../../../shared/charts/calibration-snapshot";
import { exportChartPng } from "../../chart-library/export-chart-png";
import { downloadJson } from "../../download-json";
import { WorkspaceHeader, WorkspaceMain } from "../../workspace-header";
import { StudioCalibrationFigure } from "./studio-calibration-figure";
import { calibrationPageSize, calibrationPanelCohorts, calibrationPanelPage, calibrationResult, calibrationResultLabels,
  exportCalibrationDerivedJson, type CalibrationPanelInputError, type CalibrationResult } from "./studio-calibration-panel-model";
import { useCalibrationPanelSession } from "./studio-calibration-panel-session";
import styles from "../../builder.module.css";
import paint from "./studio-calibration-protected-panel.module.css";

type PanelSession = ReturnType<typeof useCalibrationPanelSession>;
type ExportKind = "private-json" | "derived-json" | "png";
const resultOptions = Object.keys(calibrationResultLabels) as CalibrationResult[];

function CalibrationRawEditor({ snapshot, state, disabled }: { snapshot: CalibrationSnapshot; state: PanelSession; disabled: boolean }) {
  const [nav, setNav] = useState<{ page: number; acknowledged: CalibrationPanelInputError | null }>({ page: 0, acknowledged: null });
  const targetIndex = state.badInput && state.badInput !== nav.acknowledged
    ? snapshot.observations.findIndex(row => row.rowId === state.badInput?.rowId) : -1;
  const page = calibrationPanelPage(snapshot, targetIndex >= 0 ? Math.floor(targetIndex / calibrationPageSize) : nav.page);
  const choosePage = (next: number) => setNav({ page: next, acknowledged: state.badInput });
  const cohorts = useMemo(() => calibrationPanelCohorts(snapshot), [snapshot]);
  const [showCohorts, setShowCohorts] = useState(false);
  const [cohortPage, setCohortPage] = useState(0);
  const cohortPages = Math.max(1, Math.ceil(cohorts.length / calibrationPageSize));
  const cohortIndex = Math.min(cohortPage, cohortPages - 1);
  const firstCohort = cohortIndex * calibrationPageSize;

  return <section className={paint.editor} aria-label="原始校准观测及当前值编辑">
    <h2>原始观测与当前值</h2>
    <p>置信度是 0 到 1 的概率，0 是有效值，不能留空。拒答是结果的缺测，不算错误，也不代表置信度缺测。
      仅编辑当前值，原始捕获不会更改；跨页输入要明确保存。</p>
    <details data-calibration-cohorts="" onToggle={event => setShowCohorts(event.currentTarget.open)}>
      <summary>已保存的完整基准队列（{cohorts.length} 组）</summary>
      {showCohorts && <>
        <ul>{cohorts.slice(firstCohort, firstCohort + calibrationPageSize).map(group => <li key={group.firstObservation}>
          {group.name} · {group.provider} · 系列 {group.series} · 基准 {group.benchmark}：{group.total} 条；
          原回答 {group.answered}、原拒答 {group.refused}；当前回答 {group.currentAnswered}。
        </li>)}</ul>
        {cohortPages > 1 && <div className={paint.actions} aria-label="完整基准队列分页">
          <button type="button" className={styles.iconBtn} disabled={cohortIndex === 0}
            onClick={() => setCohortPage(cohortIndex - 1)}>上一组页</button>
          <p>队列第 {cohortIndex + 1} / {cohortPages} 页</p>
          <button type="button" className={styles.iconBtn} disabled={cohortIndex + 1 === cohortPages}
            onClick={() => setCohortPage(cohortIndex + 1)}>下一组页</button>
        </div>}
      </>}
    </details>
    <fieldset disabled={disabled} className={paint.rows} aria-label="当前页校准观测">
      {page.rows.map(row => {
        const edit = state.edits.get(row.rowId);
        const confidenceId = "studio-calibration-confidence-" + row.sourceOrdinal;
        const resultId = "studio-calibration-result-" + row.sourceOrdinal;
        const label = "原观测第 " + row.sourceOrdinal + " 条 · " + row.name + " · " + row.provider + " · " + row.series + " · " + row.benchmark;
        const badConfidence = state.badInput?.rowId === row.rowId && state.badInput.field === "confidence";
        const badResult = state.badInput?.rowId === row.rowId && state.badInput.field === "result";
        return <div key={row.rowId} className={paint.row} data-calibration-source-ordinal={row.sourceOrdinal}>
          <div className={paint.identity}>
            <strong>{row.name}</strong> · {row.provider} · 系列 {row.series} · 基准 {row.benchmark}
            <span className={paint.raw}>原观测第 {row.sourceOrdinal} 条 · 原置信度 <strong>{row.captured.confidence}</strong>
              {" · 原结果 "}{calibrationResultLabels[calibrationResult(row.captured.correct)]}</span>
          </div>
          <div className={paint.fields}>
            <label htmlFor={confidenceId}>当前置信度
              <input id={confidenceId} type="text" inputMode="decimal" autoComplete="off" spellCheck={false}
                aria-label={"当前置信度 · " + label} aria-invalid={badConfidence || undefined}
                aria-describedby={badConfidence ? "studio-calibration-issue" : undefined}
                value={edit?.confidence ?? String(row.current.confidence)}
                onChange={event => state.revise(row.rowId, { confidence: event.currentTarget.value })}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === "Escape") {
                    event.preventDefault();
                    state.revise(row.rowId, { confidence: String(row.current.confidence) });
                  }
                }} />
            </label>
            <label htmlFor={resultId}>当前结果
              <select id={resultId} aria-label={"当前结果 · " + label} aria-invalid={badResult || undefined}
                aria-describedby={badResult ? "studio-calibration-issue" : undefined}
                value={edit?.result ?? calibrationResult(row.current.correct)}
                onChange={event => state.revise(row.rowId, { result: event.currentTarget.value as CalibrationResult })}>
                {resultOptions.map(result => <option key={result} value={result}>{calibrationResultLabels[result]}</option>)}
              </select>
            </label>
          </div>
        </div>;
      })}
    </fieldset>
    <nav className={paint.pages} aria-label="原始校准观测分页">
      <p id="studio-calibration-page-range" data-total-observations={page.total}>
        副本内第 {page.start + 1}–{page.end} 条，共 {page.total} 条（每行标记原图序号）。
      </p>
      <div className={paint.actions}>
        <button type="button" id="studio-calibration-previous-page" className={styles.iconBtn} disabled={page.page === 0}
          onClick={() => choosePage(page.page - 1)}>上一页</button>
        <select id="studio-calibration-page" value={page.page} aria-label="校准观测页"
          onChange={event => choosePage(Number(event.currentTarget.value))}>
          {Array.from({ length: page.pages }, (_, index) => <option key={index} value={index}>第 {index + 1} / {page.pages} 页</option>)}
        </select>
        <button type="button" id="studio-calibration-next-page" className={styles.iconBtn} disabled={page.page + 1 >= page.pages}
          onClick={() => choosePage(page.page + 1)}>下一页</button>
      </div>
    </nav>
    <div className={paint.actions}>
      {state.pending && <button type="button" id="studio-calibration-verify-write" className={styles.presetApplyBtn}
        disabled={!!state.busy} onClick={() => void state.run("verify")}>核对本次保存（不会重发）</button>}
      <button type="button" id="studio-calibration-save" className={styles.presetApplyBtn} disabled={disabled || !state.edits.size}
        onClick={() => void state.run("save")}><Save size={14} /> 保存当前观测</button>
      <button type="button" id="studio-calibration-cancel" className={styles.iconBtn} disabled={disabled || !state.edits.size}
        onClick={state.cancel}>取消未保存修改</button>
      <button type="button" id="studio-calibration-undo" className={styles.iconBtn}
        disabled={disabled || !!state.edits.size || !state.displayed?.history.length}
        onClick={() => void state.run("undo")}><RotateCcw size={14} /> 撤销上次保存</button>
    </div>
  </section>;
}

export function StudioCalibrationProtectedPanel({ library, id }: { library: string; id: string }) {
  const state = useCalibrationPanelSession(library, id);
  const { displayed, busy, pending, edits, error, report } = state;
  const snapshot = displayed?.snapshot;
  const derived = useMemo(() => snapshot ? projectCalibrationSnapshot(snapshot) : null, [snapshot]);
  const preview = useRef<HTMLElement>(null);
  const disabled = !!(busy || pending), exportBlocked = disabled || edits.size > 0;

  function exportAs(kind: ExportKind) {
    void state.run("export", async (item, verify) => {
      if (!displayed || !derived || item.version !== displayed.item.version ||
          item.body.document !== displayed.item.body.document) throw new Error("校准派生预览已变化。");
      await verify();
      if (kind === "png") {
        if (!preview.current) throw new Error("当前校准派生预览尚未就绪。");
        await exportChartPng(preview.current, "wildbench-calibration-derived.png", "#ffffff", verify);
      } else {
        const text = kind === "private-json" ? item.body.document : exportCalibrationDerivedJson(derived);
        await verify();
        downloadJson(text, kind === "private-json" ? "wildbench-calibration-private-v1.json" : "wildbench-calibration-derived.json");
      }
    });
  }

  return <WorkspaceMain className={styles.workspace + " " + paint.workspace}>
    <WorkspaceHeader current="studio" guardStudioExit showWorkVersion={false} actions={null}
      hasUnsavedChangesAction={state.hasChanges} commandBusyAction={state.working} />
    <div id="studio-calibration-protected" className={paint.page} aria-busy={!!busy}
      data-id={displayed?.item.id} data-version={displayed?.item.version}>
      <header className={paint.pageHead}>
        <div><h1>校准原始观测副本</h1><p>原工作库的私有作品，完整保存所选原始队列；只修改当前观测。</p>
          {displayed && <p>已核对工作库 · v{displayed.item.version}</p>}</div>
        <button id="studio-calibration-refresh" type="button" className={styles.iconBtn}
          disabled={!!busy || (edits.size > 0 && !pending)} onClick={state.refresh}>重新读回</button>
      </header>
      {error && <p id="studio-calibration-issue" className={styles.error} role="alert">{error}</p>}
      <p id="studio-calibration-status" role="status">{busy ? "核对中…" : report || (displayed || error ? "" : "正在核对已加入的工作库…")}</p>
      {snapshot && derived && <>
        <CalibrationRawEditor key={id} snapshot={snapshot} state={state} disabled={disabled} />
        <section aria-label="校准派生预览与导出" className={paint.exports}>
          <div className={paint.actions}>
            <button id="studio-calibration-export-private-json" type="button" className={styles.iconBtn} disabled={exportBlocked}
              onClick={() => exportAs("private-json")}><Download size={14} /> 完整保护 JSON（含原答题）</button>
            <button id="studio-calibration-export-derived-json" type="button" className={styles.iconBtn}
              disabled={exportBlocked || !derived.hasDisplayBins} onClick={() => exportAs("derived-json")}>
              <Download size={14} /> 普通派生图 JSON</button>
            <button id="studio-calibration-export-png" type="button" className={styles.iconBtn} disabled={exportBlocked}
              onClick={() => exportAs("png")}><ImageDown size={14} /> 导出派生 PNG</button>
          </div>
          <p>完整保护 JSON 包含本作品全部 {snapshot.observations.length} 条原始与当前观测，不按页裁剪，只在私有范围使用。
            普通派生 JSON 和 PNG 不含原始答题或私有来源标识。{!derived.hasDisplayBins && "暂无有效分箱，不能生成普通派生图 JSON。"}</p>
          <StudioCalibrationFigure ref={preview} derived={derived} />
        </section>
      </>}
    </div>
  </WorkspaceMain>;
}
