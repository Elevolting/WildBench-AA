"use client";

import { useMemo, useRef, useState } from "react";
import { Download, ImageDown } from "lucide-react";
import { projectQuarterSnapshot, serializeQuarterProjection, type QuarterSnapshot } from "../../../../shared/charts/quarter-snapshot";
import { quarterScopeLabel } from "../../../../shared/charts/quarter-snapshot-source";
import { exportChartPng } from "../../chart-library/export-chart-png";
import { downloadJson } from "../../download-json";
import { ObservationWorkspace, ObservationActions, Pages } from "./observation-panel";
import { QuarterFigureValues, StudioQuarterFigure } from "./studio-quarter-figure";
import { quarterCoordinate, quarterFigurePage, quarterNumber, quarterPanelFields,
  quarterPanelInput, quarterPanelPage, type QuarterPanelField } from "./studio-quarter-panel-model";
import { useQuarterPanelSession } from "./studio-quarter-panel-session";
import styles from "../../builder.module.css";
import paint from "./observation-panel.module.css";

type State = ReturnType<typeof useQuarterPanelSession>;
type ExportKind = "private-json" | "derived-json" | "png";
const fields = Object.keys(quarterPanelFields) as QuarterPanelField[];
const groupName = { series: "完整系列", quarters: "完整 UTC 季度", "series-quarters": "完整系列 × UTC 季度" } as const;

function RawQuarterEditor({ snapshot, state, disabled }: { snapshot: QuarterSnapshot; state: State; disabled: boolean }) {
  const [groupPage, setGroupPage] = useState(0), [groupsOpen, setGroupsOpen] = useState(false);
  const page = quarterPanelPage(snapshot.observations, state.page);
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
    <ObservationActions state={state} range={page} />
  </section>;
}

function QuarterProtectedInstance({ library, id }: { library: string; id: string }) {
  const state = useQuarterPanelSession(library, id);
  const { displayed, busy, pending, edits } = state;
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

  return <ObservationWorkspace state={state}>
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
  </ObservationWorkspace>;
}

export function StudioQuarterProtectedPanel(props: { library: string; id: string }) {
  return <QuarterProtectedInstance key={JSON.stringify([props.library, props.id])} {...props} />;
}
