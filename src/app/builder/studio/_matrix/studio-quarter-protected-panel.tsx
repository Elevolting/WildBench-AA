"use client";

import { useMemo, useRef, useState } from "react";
import { Download, ImageDown, RotateCcw, Save } from "lucide-react";
import { projectQuarterSnapshot, serializeQuarterProjection, type QuarterSnapshot } from "../../../../shared/charts/quarter-snapshot";
import { quarterScopeLabel } from "../../../../shared/charts/quarter-snapshot-source";
import { exportChartPng } from "../../chart-library/export-chart-png";
import { downloadJson } from "../../download-json";
import { WorkspaceHeader, WorkspaceMain } from "../../workspace-header";
import { QuarterFigureValues, StudioQuarterFigure } from "./studio-quarter-figure";
import { quarterCoordinate, quarterFigurePage, quarterNumber, quarterPageSize, quarterPanelFields,
  quarterPanelInput, quarterPanelPage, type QuarterPanelField, type QuarterPanelInputError } from "./studio-quarter-panel-model";
import { useQuarterPanelSession } from "./studio-quarter-panel-session";
import styles from "../../builder.module.css";
import paint from "./studio-quarter-protected-panel.module.css";

type State = ReturnType<typeof useQuarterPanelSession>;
type ExportKind = "private-json" | "derived-json" | "png";
const fields = Object.keys(quarterPanelFields) as QuarterPanelField[];
const groupName = { series: "完整系列", quarters: "完整 UTC 季度", "series-quarters": "完整系列 × UTC 季度" } as const;

function Pages({ prefix, label, page, pages, disabled, onChange }: {
  prefix: string; label: string; page: number; pages: number; disabled?: boolean; onChange(page: number): void;
}) {
  return <div className={paint.actions} role="group" aria-label={label}>
    <button type="button" id={prefix + "-previous-page"} className={styles.iconBtn} disabled={disabled || page === 0}
      onClick={() => onChange(page - 1)}>上一页</button>
    <select id={prefix + "-page"} value={page} disabled={disabled} aria-label={label}
      onChange={event => onChange(Number(event.currentTarget.value))}>
      {Array.from({ length: pages }, (_, index) => <option key={index} value={index}>第 {index + 1} / {pages} 页</option>)}
    </select>
    <button type="button" id={prefix + "-next-page"} className={styles.iconBtn} disabled={disabled || page + 1 >= pages}
      onClick={() => onChange(page + 1)}>下一页</button>
  </div>;
}

function RawQuarterEditor({ snapshot, state, disabled }: { snapshot: QuarterSnapshot; state: State; disabled: boolean }) {
  const [nav, setNav] = useState<{ page: number; acknowledged: QuarterPanelInputError | null }>({ page: 0, acknowledged: null });
  const [groupPage, setGroupPage] = useState(0), [groupsOpen, setGroupsOpen] = useState(false);
  const targetIndex = state.badInput && state.badInput !== nav.acknowledged
    ? snapshot.observations.findIndex(row => row.rowId === state.badInput?.rowId) : -1;
  const page = quarterPanelPage(snapshot.observations, targetIndex >= 0 ? Math.floor(targetIndex / quarterPageSize) : nav.page);
  const groups = quarterPanelPage(snapshot.origin.groups, groupPage);
  const unit = snapshot.chart.y.unit ? " " + snapshot.chart.y.unit : "";
  return <section className={paint.editor} aria-label="季度原始记录与当前值编辑">
    <h2>原始记录与当前值</h2>
    <p>保留原 UTC 坐标和原采集值；只改本副本当前数值。样本数、序号可留空表示未登记，0 是有效值。
      跨页输入不会丢失，明确保存后才更新下方派生图。</p>
    <details data-quarter-groups="" onToggle={event => setGroupsOpen(event.currentTarget.open)}>
      <summary>{groupName[snapshot.origin.choice.mode]}（{groups.total} 组，{snapshot.observations.length} 条）</summary>
      {groupsOpen && <>
        <ul>{groups.rows.map(group => <li key={group.firstObservation}>
          {quarterScopeLabel(group)} · {group.total} 条，原图第 {group.firstObservation} 条起
        </li>)}</ul>
        {groups.pages > 1 && <Pages prefix="studio-quarter-groups" label="所选组分页"
          page={groups.page} pages={groups.pages} onChange={setGroupPage} />}
      </>}
    </details>
    <fieldset className={paint.rows} disabled={disabled} aria-label="当前页季度原始记录">
      {page.rows.map(row => {
        const detail = "原图第 " + row.sourceOrdinal + " 条 · " + row.name + " · " + row.provider + " · 系列 " + row.series;
        return <div className={paint.row} key={row.rowId} data-quarter-source-ordinal={row.sourceOrdinal}
          data-quarter-utc-ms={row.utcEpochMs} data-quarter-original-value={row.captured.value}
          data-quarter-original-samples={row.captured.samples === null ? "missing" : row.captured.samples}
          data-quarter-original-order={row.captured.order === null ? "missing" : row.captured.order}>
          <div className={paint.identity}><strong>{row.name}</strong> · {row.provider} · 系列 {row.series}
            <span>原图第 {row.sourceOrdinal} 条 · {quarterCoordinate(row.utcEpochMs)}</span>
            <span>原值 <strong>{quarterNumber(row.captured.value)}{unit}</strong> · 原样本数 {quarterNumber(row.captured.samples)} ·
              原序号 {quarterNumber(row.captured.order)}</span>
          </div>
          <div className={paint.fields}>{fields.map(field => {
            const inputId = "studio-quarter-" + field + "-" + row.sourceOrdinal;
            const original = quarterPanelInput(row.current[field]);
            const bad = state.badInput?.rowId === row.rowId && state.badInput.field === field;
            return <label key={field} htmlFor={inputId}>{quarterPanelFields[field]}{field === "value" ? unit : ""}
              <input id={inputId} type="text" inputMode={field === "samples" ? "numeric" : "decimal"} autoComplete="off"
                spellCheck={false} aria-label={quarterPanelFields[field] + " · " + detail}
                aria-invalid={bad || undefined} aria-describedby={bad ? "studio-quarter-issue" : undefined}
                placeholder={field === "value" ? undefined : "未登记"}
                value={state.edits.get(row.rowId)?.[field] ?? original}
                onChange={event => state.revise(row.rowId, { [field]: event.currentTarget.value })}
                onKeyDown={event => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key !== "Escape") return;
                  event.preventDefault();
                  state.revise(row.rowId, { [field]: original });
                }} />
            </label>;
          })}</div>
        </div>;
      })}
    </fieldset>
    <nav className={paint.editor} aria-label="原始记录分页">
      <p id="studio-quarter-page-range" data-total-observations={page.total}>
        副本内第 {page.start + 1}–{page.end} 条，共 {page.total} 条（按原图序号）。
      </p>
      <Pages prefix="studio-quarter" label="原始记录分页" page={page.page} pages={page.pages}
        onChange={next => setNav({ page: next, acknowledged: state.badInput })} />
    </nav>
    <div className={paint.actions}>
      {state.pending && <button type="button" id="studio-quarter-verify-write" className={styles.presetApplyBtn}
        disabled={!!state.busy} onClick={() => void state.run("verify")}>核对本次保存（不会重发）</button>}
      <button type="button" id="studio-quarter-save" className={styles.presetApplyBtn} disabled={disabled || !state.edits.size}
        onClick={() => void state.run("save")}><Save size={14} /> 保存当前记录</button>
      <button type="button" id="studio-quarter-cancel" className={styles.iconBtn} disabled={disabled || !state.edits.size}
        onClick={state.cancel}>取消未保存修改</button>
      <button type="button" id="studio-quarter-undo" className={styles.iconBtn}
        disabled={disabled || !!state.edits.size || !state.displayed?.history.length}
        onClick={() => void state.run("undo")}><RotateCcw size={14} /> 撤销上次保存</button>
    </div>
  </section>;
}

function QuarterProtectedInstance({ library, id }: { library: string; id: string }) {
  const state = useQuarterPanelSession(library, id);
  const { displayed, busy, pending, edits, error, report } = state;
  const snapshot = displayed?.snapshot;
  const derived = useMemo(() => snapshot ? projectQuarterSnapshot(snapshot) : null, [snapshot]);
  const [quarterPage, setQuarterPage] = useState(0), [seriesPage, setSeriesPage] = useState(0);
  const page = useMemo(() => derived ? quarterFigurePage(derived, quarterPage, seriesPage) : null, [derived, quarterPage, seriesPage]);
  const preview = useRef<HTMLElement>(null);
  const disabled = !!(busy || pending), exportBlocked = disabled || edits.size > 0;

  function exportAs(kind: ExportKind) {
    void state.run("export", async (item, verify) => {
      if (!displayed || !snapshot || !page || item.version !== displayed.item.version ||
          item.body.document !== displayed.item.body.document) throw new Error("季度预览已变化。");
      if (kind === "png") {
        const figure = preview.current;
        if (!figure) throw new Error("当前季度派生图尚未就绪。");
        const verifyFigure = async () => {
          await verify();
          if (preview.current !== figure || figure.dataset.quarterPage !== page.key) {
            throw new Error("季度图的可见导出范围已变化，请重新核对。");
          }
        };
        await verifyFigure();
        await exportChartPng(figure, "wildbench-quarter-derived.png", "#ffffff", verifyFigure);
      } else {
        await verify();
        const text = kind === "private-json" ? item.body.document : serializeQuarterProjection(snapshot);
        await verify();
        downloadJson(text, kind === "private-json" ? "wildbench-quarter-private-v1.json" : "wildbench-quarter-derived.json");
      }
    });
  }

  return <WorkspaceMain className={styles.workspace + " " + paint.workspace}>
    <WorkspaceHeader current="studio" guardStudioExit showWorkVersion={false} actions={null}
      hasUnsavedChangesAction={state.hasChanges} commandBusyAction={state.working} />
    <div id="studio-quarter-protected" className={paint.page} aria-busy={!!busy}
      data-id={displayed?.item.id} data-version={displayed?.item.version}>
      <header className={paint.pageHead}>
        <div><h1>季度原始观测副本</h1><p>原工作库的私有作品，完整保存已选原始记录；只修改当前数值。</p>
          {displayed && <p>已核对工作库 · v{displayed.item.version}</p>}</div>
        <button id="studio-quarter-refresh" type="button" className={styles.iconBtn}
          disabled={!!busy || (edits.size > 0 && !pending)} onClick={state.refresh}>重新读回</button>
      </header>
      {error && <p id="studio-quarter-issue" className={styles.error} role="alert">{error}</p>}
      <p id="studio-quarter-status" role="status">{busy ? "核对中…" : report || (displayed || error ? "" : "正在核对已加入的工作库…")}</p>
      {snapshot && derived && page && <>
        <RawQuarterEditor snapshot={snapshot} state={state} disabled={disabled} />
        <section aria-label="已保存季度派生图、精确数值与导出" className={paint.editor}>
          <div className={paint.actions}>
            <button id="studio-quarter-export-private-json" type="button" className={styles.iconBtn} disabled={exportBlocked}
              onClick={() => exportAs("private-json")}><Download size={14} /> 完整保护 JSON</button>
            <button id="studio-quarter-export-derived-json" type="button" className={styles.iconBtn} disabled={exportBlocked}
              onClick={() => exportAs("derived-json")}><Download size={14} /> 全部派生季度 JSON</button>
            <button id="studio-quarter-export-png" type="button" className={styles.iconBtn} disabled={exportBlocked}
              onClick={() => exportAs("png")}><ImageDown size={14} /> 导出当前图 PNG</button>
          </div>
          <p>保护 JSON 含全部 {snapshot.observations.length} 条原始和当前记录，只供私有使用。
            派生 JSON 含全部季度及系列；PNG 与当前所见图范围一致。两者不附逐条观测或工作库标识。</p>
          {page.quarters.pages > 1 && <Pages prefix="studio-quarter-figure-quarter" label="派生图季度分页"
            page={page.quarters.page} pages={page.quarters.pages} disabled={disabled} onChange={setQuarterPage} />}
          {page.series.pages > 1 && <Pages prefix="studio-quarter-figure-series" label="派生图系列分页"
            page={page.series.page} pages={page.series.pages} disabled={disabled} onChange={setSeriesPage} />}
          <StudioQuarterFigure chart={derived.chart} page={page} totalObservations={snapshot.observations.length} ref={preview} />
          <QuarterFigureValues page={page} />
        </section>
      </>}
    </div>
  </WorkspaceMain>;
}

export function StudioQuarterProtectedPanel(props: { library: string; id: string }) {
  return <QuarterProtectedInstance key={JSON.stringify([props.library, props.id])} {...props} />;
}
