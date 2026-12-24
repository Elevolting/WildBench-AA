"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ImageDown, RotateCcw, Save } from "lucide-react";
import { readTimelineSnapshotCodec, type TimelineSnapshotCodec } from "../../../../shared/matrix-timeline-snapshot";
import type { Item } from "../../../../shared/work-items";
import { exportChartPng } from "../../chart-library/export-chart-png";
import { downloadJson } from "../../download-json";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { joinedHeaders } from "../../work-session-headers";
import { WorkspaceHeader, WorkspaceMain } from "../../workspace-header";
import { verifyExportHead } from "../../live-export-head";
import { readStudioTimelineItem, saveStudioTimelineItem, TimelineSaveUnconfirmed, verifyStudioTimelineSave } from "./studio-timeline-work";
import { StudioTimelineFigure } from "./studio-timeline-figure";
import { applyTimelinePanelValues, TimelineInputError, timelinePanelRows, timelinePanelValue } from "./studio-timeline-panel-model";
import styles from "../../builder.module.css";
import paint from "./studio-timeline-protected-panel.module.css";

type Session = { library: string; item: Item; snapshot: TimelineSnapshotCodec; history: TimelineSnapshotCodec[] };
type Action = "save" | "undo" | "verify" | "json" | "png";
type Attempt = { action: "save" | "undo"; base: Session; next: TimelineSnapshotCodec; operationId: string };
const message = (issue: unknown) => issue instanceof Error ? issue.message : String(issue);

export function StudioTimelineProtectedPanel({ library, id }: { library: string; id: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [edits, setEdits] = useState<ReadonlyMap<string, string>>(new Map());
  const [issue, setIssue] = useState("");
  const [badRow, setBadRow] = useState("");
  const [report, setReport] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<Attempt | null>(null);
  const [reload, setReload] = useState(0);
  const active = useRef<symbol | null>(null);
  const lease = useRef<symbol | null>(null);
  const live = useRef<Session | null>(null);
  const inputs = useRef<ReadonlyMap<string, string>>(new Map());
  const pending = useRef<Attempt | null>(null);
  const preview = useRef<HTMLElement>(null);
  const dirty = edits.size !== 0;
  useUnsavedWarning(dirty || !!unconfirmed || busy === "save" || busy === "undo");

  useEffect(() => {
    const key = Symbol();
    lease.current = key;
    const inScope = () => lease.current === key && joinedHeaders()["X-WildBench-Library"] === library;
    void (async () => {
      try {
        const item = await readStudioTimelineItem(library, id, inScope);
        await verifyExportHead({ library, id, version: item.version, kind: "matrix" });
        if (inScope()) {
          const next = { library, item, snapshot: readTimelineSnapshotCodec(item.body.document), history: [] };
          live.current = next;
          setSession(next);
          setReport("已核对工作库 · v" + item.version);
        }
      } catch (error) {
        if (lease.current === key) setIssue(message(error));
      }
    })();
    return () => {
      if (lease.current === key) {
        lease.current = null;
        active.current = null;
        live.current = null;
      }
    };
  }, [library, id, reload]);

  function setInput(rowId: string, text?: string, original = "") {
    const next = new Map(inputs.current);
    if (text === undefined || text === original) next.delete(rowId);
    else next.set(rowId, text);
    inputs.current = next;
    setEdits(next);
    setIssue("");
    setBadRow("");
    setReport("");
  }

  function clearEdits() {
    inputs.current = new Map();
    setEdits(inputs.current);
    setBadRow("");
  }

  function retain(attempt: Attempt | null) {
    pending.current = attempt;
    setUnconfirmed(attempt);
  }

  async function act(action: Action) {
    const base = live.current, key = lease.current, prior = pending.current;
    if (!base || !key || active.current || base.item.id !== id || joinedHeaders()["X-WildBench-Library"] !== library) return;
    const inScope = () => lease.current === key && joinedHeaders()["X-WildBench-Library"] === library;
    const stillCurrent = () => inScope() && live.current === base;
    if ((action === "verify" ? prior?.base !== base : prior !== null) ||
        ((action === "undo" || action === "json" || action === "png") && inputs.current.size) ||
        (action === "save" && !inputs.current.size) || (action === "undo" && !base.history.length)) return;
    const job = Symbol();
    active.current = job;
    setBusy(action);
    setIssue("");
    setBadRow("");
    setReport("");
    let attempt: Attempt | null = null;
    try {
      if (action === "save" || action === "undo" || action === "verify") {
        attempt = action === "verify" ? prior! : {
          action, base, next: action === "save" ? applyTimelinePanelValues(base.snapshot, inputs.current) : base.history.at(-1)!,
          operationId: "timeline-" + action + "-" + crypto.randomUUID(),
        };
        const save = action === "verify" ? verifyStudioTimelineSave : saveStudioTimelineItem;
        const result = await save(library, base.item, attempt.next, attempt.operationId, stillCurrent);
        if (!stillCurrent()) return;
        const written = result.version > base.item.version;
        const history = attempt.action === "undo" ? base.history.slice(0, -1) : written ? [...base.history, base.snapshot] : base.history;
        const accepted = { library, item: result, snapshot: readTimelineSnapshotCodec(result.body.document), history };
        live.current = accepted;
        setSession(accepted);
        retain(null);
        clearEdits();
        setReport(attempt.action === "undo" ? "已撤销上次保存，保留版本历史 · v" + result.version : written
          ? "已保存当前值 · v" + result.version : "当前值未变化，没有生成新版本。");
        return;
      }
      const verify = async () => {
        if (!stillCurrent()) throw new Error("时序预览已变化，请核对后重试。");
        const confirmed = await readStudioTimelineItem(library, id, stillCurrent);
        if (confirmed.version !== base.item.version || confirmed.body.document !== base.item.body.document) {
          throw new Error("工作库中的时序快照版本已变化，请先重新读回。");
        }
        await verifyExportHead({ library, id, version: base.item.version, kind: "matrix" });
        if (!stillCurrent()) throw new Error("时序预览已变化，请核对后重试。");
      };
      await verify();
      if (action === "json") downloadJson(base.item.body.document, "wildbench-timeline-v1.json");
      else {
        const card = preview.current;
        if (!card || !base.snapshot.draft.spec.rows.some(row => !row.hidden)) throw new Error("没有可导出的时序图卡。");
        await exportChartPng(card, "wildbench-timeline-snapshot.png", "#ffffff", verify);
      }
      if (stillCurrent()) setReport(action === "json" ? "已导出专用 JSON。" : "已导出已核对的 PNG。");
    } catch (error) {
      if (inScope()) {
        if (attempt && error instanceof TimelineSaveUnconfirmed) retain(attempt);
        setIssue(message(error));
        if (error instanceof TimelineInputError) setBadRow(error.rowId);
      }
    } finally {
      if (active.current === job) {
        active.current = null;
        if (inScope()) setBusy(null);
      }
    }
  }

  const displayed = session?.library === library && session.item.id === id ? session : null;
  const enabled = Boolean(displayed && !busy && !unconfirmed);
  const rows = displayed ? timelinePanelRows(displayed.snapshot) : [];
  const axis = displayed?.snapshot.draft.spec.measures[0];
  return <WorkspaceMain className={styles.workspace + " " + paint.workspace}>
    <WorkspaceHeader current="studio" guardStudioExit showWorkVersion={false} actions={null}
      hasUnsavedChangesAction={() => inputs.current.size > 0 || pending.current !== null || active.current !== null}
      commandBusyAction={() => active.current !== null} />
    <div className={paint.page} id="studio-timeline-protected" data-id={displayed?.item.id}
      data-version={displayed?.item.version} aria-busy={Boolean(busy)}>
      <header className={paint.panelHead}>
        <div><h1>时序原值快照</h1><p>独立工作库作品。只编辑当前数值，不改原图、原时刻和作者说明。</p>
          {displayed && <p>已核对工作库 · v{displayed.item.version}</p>}</div>
        <button type="button" id="studio-timeline-refresh" className={styles.iconBtn} disabled={(dirty && !unconfirmed) || Boolean(busy)}
          onClick={() => {
            if (active.current || (inputs.current.size && !pending.current)) return;
            if (pending.current) {
              if (!window.confirm("本次保存可能已经发生。放弃此页的待确认输入，只重新读回实际版本吗？")) return;
              retain(null);
              clearEdits();
            }
            live.current = null;
            setSession(null);
            setIssue("");
            setReport("");
            setReload(v => v + 1);
          }}>重新读回</button>
      </header>
      {issue && <p role="alert" className={styles.error} id="studio-timeline-issue">{issue}</p>}
      <p role="status" id="studio-timeline-status">{busy ? "核对中…" : report || (displayed || issue ? "" : "正在核对已加入的工作库…")}</p>
      {displayed && axis && <>
        <section className={paint.edits} aria-label="编辑当前时序数值">
          <p>原始值和缺测记录不会改写。留空表示当前值缺测；填入数值只修改当前副本。请明确点击保存。</p>
          <fieldset disabled={!enabled} className={paint.fields}>
            {rows.map(({ id: rowId, row, origin, value }) => {
              const key = "studio-timeline-cell-" + origin.firstObservation;
              const original = value === null ? "" : String(value);
              return <div key={rowId} className={paint.editRow}>
                <div><strong>{row.name}</strong> · {row.provider} · 系列 {origin.series}
                  <span className={paint.sourceMark}>系列首条第 {origin.firstObservation} 条；原始值 {timelinePanelValue(origin.originalValue, axis.format)}</span>
                </div>
                <label htmlFor={key}>当前值
                  <input id={key} type="text" inputMode="decimal" autoComplete="off" spellCheck={false} placeholder="—"
                    aria-label={"当前值 · " + row.name + " · " + row.provider + " · " + origin.series + " · 系列首条 " + origin.firstObservation}
                    aria-invalid={badRow === rowId || undefined} aria-describedby={badRow === rowId ? "studio-timeline-issue" : undefined}
                    value={edits.get(rowId) ?? original} onChange={event => setInput(rowId, event.currentTarget.value, original)}
                    onKeyDown={event => {
                      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                      if (event.key === "Escape") { event.preventDefault(); setInput(rowId); }
                    }} />
                </label>
              </div>;
            })}
          </fieldset>
          <div className={paint.actions}>
            {unconfirmed && <button type="button" id="studio-timeline-verify-write" className={styles.presetApplyBtn}
              disabled={Boolean(busy)} onClick={() => void act("verify")}>核对本次保存（不会重发）</button>}
            <button type="button" id="studio-timeline-save" className={styles.presetApplyBtn} disabled={!enabled || !dirty}
              onClick={() => void act("save")}><Save size={14} /> 保存当前值</button>
            <button type="button" id="studio-timeline-cancel" className={styles.iconBtn} disabled={!enabled || !dirty}
              onClick={() => { if (!active.current) { clearEdits(); setIssue(""); setReport("已取消，未写入。"); } }}>取消未保存修改</button>
            <button type="button" id="studio-timeline-undo" className={styles.iconBtn}
              disabled={!enabled || dirty || !displayed.history.length} onClick={() => void act("undo")}><RotateCcw size={14} /> 撤销上次保存</button>
          </div>
        </section>
        <section aria-label="已保存时序预览与导出">
          <div className={paint.actions}>
            <button type="button" id="studio-timeline-export-json" className={styles.iconBtn} disabled={!enabled || dirty}
              onClick={() => void act("json")}><Download size={14} /> 时序快照 JSON</button>
            <button type="button" id="studio-timeline-export-png" className={styles.iconBtn}
              disabled={!enabled || dirty || rows.every(({ row }) => row.hidden)} onClick={() => void act("png")}><ImageDown size={14} /> 导出 PNG</button>
          </div>
          <p>只导出已保存版本。JSON 保留完整时序结构及捕获值；PNG 是下方实际预览，不用于恢复。</p>
          <StudioTimelineFigure ref={preview} snapshot={displayed.snapshot} />
        </section>
      </>}
    </div>
  </WorkspaceMain>;
}
