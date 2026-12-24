"use client";

import type { WorkAttempt } from "../../work-attempt";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Item } from "../../../../shared/work-items";
import { restoreRawMetricMatrixWork } from "../../../../shared/charts/raw-metric-matrix-work";
import { WorkspaceHeader, WorkspaceMain } from "../../workspace-header";
import { joinedHeaders } from "../../work-session-headers";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import { downloadJson } from "../../download-json";
import { exportChartPng } from "../../chart-library/export-chart-png";
import { prepareRawMetricEditorInputs, readRawMetricEditorModel, type RawMetricCellInput, type RawMetricInput }
  from "../../raw-metric-matrix-browser-model";
import { acceptRawMetricRevision, rawMetricDownload, rawMetricStudioSession, verifyRawMetricExportHead, type RawMetricStudioSession }
  from "./studio-raw-metric-session";
import { prepareStudioRawMetricSave, rawMetricEditOperation, RawMetricSaveUnconfirmed, readStudioRawMetricItem } from "./studio-raw-metric-work";
import { StudioRawMetricFigure } from "./studio-raw-metric-figure";
import paint from "./studio-timeline-protected-panel.module.css";
import narrow from "./studio-raw-metric-protected-panel.module.css";
import styles from "../../builder.module.css";
import fieldStyles from "../../editor-fields.module.css";

function message(error: unknown) { return error instanceof Error ? error.message : String(error); }
function printed(n: number | null) { return n === null ? "—（缺测）" : String(n); }

function RawMetricCellEditor({ wire, busy, onDirty, onSave, onClose }: {
  wire: string;
  busy: boolean;
  onDirty: (dirty: boolean) => void;
  onSave: (wire: string) => Promise<void>;
  onClose: () => void;
}) {
  const model = useMemo(() => readRawMetricEditorModel(wire), [wire]);
  const [pick, setPick] = useState(model.rows[0].sourceOrdinal);
  const [changes, setChanges] = useState<ReadonlyMap<string, RawMetricCellInput>>(new Map());
  const [warning, setWarning] = useState("");
  const row = model.rows.find(r => r.sourceOrdinal === pick)!;
  const dirty = changes.size !== 0;
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  const key = (columnId: string) => JSON.stringify([row.id, columnId]);

  function change(columnId: string, baseline: number | null, input: RawMetricInput) {
    setWarning("");
    setChanges(previous => {
      const next = new Map(previous), index = key(columnId);
      if ((baseline === null && input.kind === "missing") || (baseline !== null && input.kind === "number" && input.text === String(baseline))) {
        next.delete(index);
      } else next.set(index, { rowId: row.id, columnId, input });
      return next;
    });
  }
  function save() {
    if (busy || !dirty) return;
    const result = prepareRawMetricEditorInputs(wire, [...changes.values()]);
    if (result.kind === "invalid") { setWarning(result.message); return; }
    if (result.kind === "unchanged") { setChanges(new Map()); setWarning("原值没有变化，未保存。"); return; }
    void onSave(result.wire);
  }

  return <section className={fieldStyles.editorSection} aria-label="编辑原始实测量" data-export-exclude="true">
    <h2>编辑原值</h2>
    <p>填写原登记单位中的数字，或明确选择缺测；不能编辑派生秩、样本计数结果或组成占比。</p>
    <label className={fieldStyles.field}>定位原记录（同名不合并）
      <select value={pick} disabled={busy} onChange={event => setPick(Number(event.currentTarget.value))}>
        {model.rows.map(r => <option key={r.id} value={r.sourceOrdinal}>第 {r.sourceOrdinal} 条 · {r.name} · {r.provider} · {r.group}</option>)}
      </select>
    </label>
    <fieldset className={paint.fields} disabled={busy}>
      <legend>第 {row.sourceOrdinal} 条 · {row.name} · {row.provider} · {row.group}</legend>
      {model.columns.map(({ id, axis }, i) => {
        const baseline = row.raw[i];
        const input = changes.get(key(id))?.input ?? (baseline === null ? { kind: "missing" as const } :
          { kind: "number" as const, text: String(baseline) });
        return <div key={id} className={paint.record}>
          <p>{axis.label} · {axis.unit ?? "单位未登记"} · 原值 {printed(baseline)}</p>
          <label className={fieldStyles.field}>第 {row.sourceOrdinal} 条 · {axis.label}状态
            <select value={input.kind} aria-label={"第 " + row.sourceOrdinal + " 条 · " + axis.label + "状态"}
              onChange={event => change(id, baseline, event.currentTarget.value === "missing" ? { kind: "missing" } :
                { kind: "number", text: baseline === null ? "" : String(baseline) })}>
              <option value="number">数值</option><option value="missing">缺测</option>
            </select>
          </label>
          {input.kind === "number" && <label className={fieldStyles.field}>第 {row.sourceOrdinal} 条 · {axis.label}原值
            <input type="text" inputMode="decimal" aria-label={"第 " + row.sourceOrdinal + " 条 · " + axis.label + "原值"}
              value={input.text} onChange={event => change(id, baseline, { kind: "number", text: event.currentTarget.value })} />
          </label>}
        </div>;
      })}
    </fieldset>
    {!!warning && <p role="alert">{warning}</p>}
    <div className={paint.actions}>
      <button type="button" className={styles.iconBtn} disabled={busy} onClick={onClose}>取消编辑</button>
      <button type="button" id="studio-raw-metric-save" className={styles.presetApplyBtn} disabled={busy || !dirty} onClick={save}>保存原值</button>
    </div>
  </section>;
}

type Pending = { attempt: WorkAttempt<Item>; base: RawMetricStudioSession; wire: string; mode: "edit" | "undo" };

export interface StudioRawMetricProtectedPanelProps { library: string; id: string }

function Work({ library, id }: StudioRawMetricProtectedPanelProps) {
  const [session, setSession] = useState<RawMetricStudioSession>();
  const live = useRef<RawMetricStudioSession | undefined>(undefined);
  const lease = useRef(false), active = useRef(false);
  const [hold, setHold] = useState<Pending>(), held = useRef<Pending | undefined>(undefined);
  const [reload, setReload] = useState(0), [editing, setEditing] = useState(false), [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false), [issue, setIssue] = useState(""), [notice, setNotice] = useState("");
  const card = useRef<HTMLElement>(null);
  const here = () => lease.current && joinedHeaders()["X-WildBench-Library"] === library;
  useUnsavedWarning(dirty || busy || Boolean(hold));

  useEffect(() => {
    let running = true;
    lease.current = true;
    const current = () => running && joinedHeaders()["X-WildBench-Library"] === library;
    void readStudioRawMetricItem(library, id, current).then(item => {
      if (current()) { const next = rawMetricStudioSession(item, library, id); live.current = next; setSession(next); }
    }).catch(error => { if (running) setIssue(message(error)); });
    return () => { running = false; lease.current = false; live.current = undefined; };
  }, [id, library, reload]);

  function release() {
    held.current = undefined; setHold(undefined);
  }
  function accept(base: RawMetricStudioSession, result: Item, wire: string, mode: Pending["mode"]) {
    if (!here() || live.current !== base) return;
    const next = acceptRawMetricRevision(base, result, wire, mode);
    live.current = next; setSession(next);
    release(); setEditing(false); setDirty(false);
    setNotice((mode === "undo" ? "已撤销" : "已保存原值") + " · v" + result.version);
  }
  async function save(wire: string, mode: Pending["mode"]) {
    const base = live.current;
    if (!base || active.current || held.current || !here()) return;
    const current = () => here() && live.current === base;
    active.current = true; setBusy(true); setIssue(""); setNotice("");
    let data: Pending | undefined;
    try {
      const requested = mode === "undo" ? restoreRawMetricMatrixWork(base.item.body.document, wire) : wire;
      const operationId = await rawMetricEditOperation(library, base.item, requested, current);
      if (!current()) return;
      data = { base, wire: requested, mode, attempt: prepareStudioRawMetricSave(library, base.item, requested, operationId, current) };
      const verified = await data.attempt.commit();
      accept(base, verified, data.wire, data.mode);
    } catch (error) {
      if (current()) {
        setIssue(message(error));
        if (data && error instanceof RawMetricSaveUnconfirmed) { held.current = data; setHold(data); }
      }
    } finally { active.current = false; if (here()) setBusy(false); }
  }

  async function checkPending() {
    const pending = held.current;
    if (!pending || active.current || live.current !== pending.base || !here()) return;
    active.current = true; setBusy(true); setIssue("");
    try { accept(pending.base, await pending.attempt.verify(), pending.wire, pending.mode); }
    catch (error) { if (here()) setIssue(message(error)); }
    finally { active.current = false; if (here()) setBusy(false); }
  }
  function readAgain() {
    if (active.current || !here()) return;
    release(); live.current = undefined; setSession(undefined); setEditing(false); setDirty(false);
    setIssue(""); setNotice(""); setReload(v => v + 1);
  }

  async function download(kind: "private" | "public" | "png") {
    const base = live.current;
    if (!base || active.current || dirty || held.current || !here()) return;
    const current = () => here() && live.current === base;
    const check = async () => {
      const head = await readStudioRawMetricItem(library, id, current);
      if (!current()) throw new Error("原库或作品已切换。");
      verifyRawMetricExportHead(base, head);
    };
    active.current = true; setBusy(true); setIssue("");
    try {
      await check();
      if (kind === "png") {
        if (!card.current) throw new Error("已保存原生图尚未显示，无法导出。");
        await exportChartPng(card.current, "wildbench-" + base.document.kind + "-v" + base.item.version + ".png", "#ffffff", check);
      } else {
        const file = rawMetricDownload(base, kind);
        downloadJson(file.document, file.fileName);
      }
      if (current()) setNotice("已导出核实的 v" + base.item.version);
    } catch (error) { if (current()) setIssue(message(error)); }
    finally { active.current = false; if (here()) setBusy(false); }
  }

  const title = session?.document.kind === "ternary" ? "三元构成原值" : session ? "秩相关原值" : "受保护原值作品";
  return <WorkspaceMain className={styles.workspace + " " + paint.workspace}>
    <WorkspaceHeader current="studio" guardStudioExit actions={null} showWorkVersion={false}
      hasUnsavedChangesAction={() => dirty || active.current || Boolean(held.current)} commandBusyAction={() => active.current}/>
    <div className={paint.page+" "+narrow.page} id="studio-raw-metric-protected" data-id={session?.item.id} data-version={session?.item.version} aria-busy={busy}>
      <header className={paint.panelHead}>
        <div><h1>{title}</h1><p>活动版本：{session ? "v" + session.item.version : "待核对"}；只保存原值，派生图表只读。</p></div>
        <button type="button" className={styles.iconBtn} disabled={busy || dirty || Boolean(hold)} onClick={readAgain}>重新读回</button>
      </header>
      {!!issue && <p role="alert">{issue}</p>}
      <p role="status">{busy ? "核对中…" : notice || (!session && !issue ? "正在核对原工作库…" : "")}</p>
      {hold && <div className={paint.actions} aria-label="未确认的原值操作">
        <p>只读取本次回执和活动版本，不再次写入。</p>
        <button type="button" id="studio-raw-metric-verify" className={styles.presetApplyBtn} disabled={busy} onClick={() => void checkPending()}>核对本次保存</button>
        <button type="button" className={styles.iconBtn} disabled={busy} onClick={readAgain}>放弃待核草稿并重新读回</button>
      </div>}
      {session && <>
        <div className={paint.actions}>
          <button type="button" id="studio-raw-metric-edit" className={styles.presetApplyBtn} disabled={busy || editing || Boolean(hold)}
            onClick={() => setEditing(true)}>编辑原值</button>
          <button type="button" id="studio-raw-metric-undo" className={styles.iconBtn} disabled={busy || dirty || editing || Boolean(hold) || !session.undo.length}
            onClick={() => void save(session.undo.at(-1)!, "undo")}>撤销本会话上次保存</button>
        </div>
        {editing && <div inert={Boolean(hold)}><RawMetricCellEditor key={session.item.version} wire={session.item.body.document} busy={busy}
          onDirty={setDirty} onSave={wire => save(wire, "edit")} onClose={() => { setEditing(false); setDirty(false); }} /></div>}
        <section aria-label="已保存图表和导出">
          <div className={paint.actions}>
            <button type="button" id="studio-raw-metric-export-private" className={styles.iconBtn} disabled={busy || dirty || Boolean(hold)}
              onClick={() => void download("private")}>完整私有原值 JSON</button>
            <button type="button" id="studio-raw-metric-export-public" className={styles.iconBtn} disabled={busy || dirty || Boolean(hold)}
              onClick={() => void download("public")}>公开原生图表 JSON</button>
            <button type="button" id="studio-raw-metric-export-png" className={styles.iconBtn} disabled={busy || dirty || Boolean(hold)}
              onClick={() => void download("png")}>导出成品 PNG</button>
          </div>
          <p>普通图表与 PNG 不含私有绑定，不能用来恢复原值作品。</p>
          <StudioRawMetricFigure ref={card} document={session.document} />
        </section>
      </>}
    </div>
  </WorkspaceMain>;
}

/** The root route may mount this only for an explicit protected=raw-metric
 * joined open. Changing the exact target clears old state and pending edits. */
export function StudioRawMetricProtectedPanel(props: StudioRawMetricProtectedPanelProps) {
  return <Work key={JSON.stringify([props.library, props.id])} {...props} />;
}
