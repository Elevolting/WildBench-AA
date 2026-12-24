"use client";

import { useId, useRef, useState } from "react";
import { serializeChartDocument } from "../../../shared/charts/chart-document";
import { projectPublicPairedDocument, type ProtectedPairedDocument } from "../../../shared/charts/protected-paired-document";
import { downloadJson } from "../download-json";
import { useVerifiedPrivateWork, type PrivateWorkPrepare, type PrivateWorkRead, type PrivateWorkUndoPrepare } from "../verified-private-work-session";
import { WorkspaceHeader, WorkspaceMain } from "../workspace-header";
import { pairedInputText, stagePairedInput, type PairedInputs } from "../studio/_matrix/studio-paired-panel-model";
import paint from "../studio/_matrix/studio-linked-protected-panel.module.css";
import layout from "../studio/_matrix/studio-timeline-protected-panel.module.css";
import fieldsPaint from "../studio/_matrix/studio-paired-protected-panel.module.css";
import styles from "../builder.module.css";
import { ChartPaper, chartDrawing } from "./chart-library-artwork";
import { PairedView } from "./comparison-views";
import { exportChartPng } from "./export-chart-png";
import { prepareNativePairedDraft, visiblePairedRows } from "./protected-native-paired-editor-model";
import { decodeNativePairedChart, prepareProtectedNativePairedChart, prepareProtectedNativePairedChartUndo,
  readProtectedNativePairedChart } from "./protected-paired-chart-work";

type Props = {
  library: string; id: string; read?: PrivateWorkRead; prepare?: PrivateWorkPrepare; prepareUndo?: PrivateWorkUndoPrepare;
};

function NativePairedFields({ snapshot, locked, onDraft, onSave, onClose }: {
  snapshot: ProtectedPairedDocument; locked: boolean; onDraft: (dirty: boolean) => void;
  onSave: (wire: string) => Promise<boolean>; onClose: () => void;
}) {
  const initial = new Map<string, ReadonlyMap<string, string>>();
  const [inputs, setInputs] = useState<PairedInputs>(initial), current = useRef<PairedInputs>(initial);
  const [issue, setIssue] = useState<{ message: string; row?: string; column?: string }>();
  const sending = useRef(false), help = useId(), notice = useId();
  const { rows, sides } = visiblePairedRows(snapshot);
  function change(row: string, side: string, value: string, original: number | null) {
    if (locked || sending.current) return;
    const next = stagePairedInput(current.current, row, side, value, original);
    current.current = next; setInputs(next); onDraft(next.size > 0); setIssue(undefined);
  }
  async function save() {
    if (locked || sending.current || !current.current.size) return;
    sending.current = true; setIssue(undefined);
    try {
      const next = prepareNativePairedDraft(snapshot, current.current);
      if (next.kind === "invalid") { setIssue(next); return; }
      if (next.kind === "unchanged") { onDraft(false); onClose(); return; }
      await onSave(next.document); // Retain inputs unless the shared session accepts the exact receipt.
    } catch (issue) {
      setIssue({ message: issue instanceof Error ? issue.message : String(issue) });
    } finally { sending.current = false; }
  }
  return <section className={fieldsPaint.panel} aria-label="原生配对图原值编辑" data-export-exclude="true">
    <header><h2>编辑原生配对左右端</h2>
      <p id={help}>原值不换算、不算差值。0 是原数，留空表示缺测；作者说明和来源均只读。</p>
    </header>
    <div className={fieldsPaint.sides}>{sides.map(side => <div key={side.id}>
      <strong>{side.label}：{side.axis.label}（{side.axis.unit}）</strong>
      <p>{side.axis.reversed ? "反向轴" : "正向轴"} · {side.axis.better === "lower" ? "越低越好" : "越高越好"}</p>
    </div>)}</div>
    {rows.map((row, index) => <fieldset key={row.targetRowId} className={fieldsPaint.record} disabled={locked}>
      <legend>{row.value.name} · {row.value.provider} · {row.value.group}</legend>
      <p>原图库第 {row.original.originalIndex + 1} 条{row.value.sourceObservation === undefined ? "" : ` · 来源记录 ${row.value.sourceObservation}`}</p>
      <div className={fieldsPaint.sides}>{sides.map(side => {
        const original = row.value.values[side.index], bad = issue?.row === row.targetRowId && issue.column === side.id;
        return <label key={side.id}>{side.label}（{side.axis.unit}）
          <input type="text" inputMode="decimal" placeholder="缺测" aria-label={`第 ${index + 1} 行 ${side.label}`}
            aria-invalid={bad || undefined} aria-describedby={bad ? help + " " + notice : help}
            value={inputs.get(row.targetRowId)?.get(side.id) ?? pairedInputText(original)}
            onChange={event => change(row.targetRowId, side.id, event.currentTarget.value, original)} />
        </label>;
      })}</div>
    </fieldset>)}
    {issue && <p id={notice} role="alert" className={styles.error}>{issue.message}</p>}
    <div className={fieldsPaint.actions}>
      <button type="button" className={styles.chipBtn} disabled={locked} onClick={() => {
        if (!sending.current) { onDraft(false); onClose(); }
      }}>取消修改</button>
      <button type="button" className={styles.presetApplyBtn} disabled={locked || !inputs.size} onClick={() => void save()}>保存两端原值</button>
    </div>
  </section>;
}

/** Gallery explicit protected=paired branch; the caller provides the joined
 * library and must not mount this component for ordinary opens. */
export function ProtectedNativePairedGalleryWorkspace({ library, id, read = readProtectedNativePairedChart,
  prepare = prepareProtectedNativePairedChart, prepareUndo = prepareProtectedNativePairedChartUndo }: Props) {
  const state = useVerifiedPrivateWork({ library, id, read, prepare, prepareUndo, decode: decodeNativePairedChart, operationPrefix: "native-paired" });
  const { session, editing, dirty, busy, pending, issue, report } = state;
  const card = useRef<HTMLElement>(null);
  const visual = session && projectPublicPairedDocument(session.document);
  const blocked = busy || dirty || Boolean(pending) || !session;
  return <WorkspaceMain className={styles.workspace + " " + layout.workspace}>
    <WorkspaceHeader current="charts" guardStudioExit showWorkVersion={false} actions={null}
      hasUnsavedChangesAction={state.hasUnsaved} commandBusyAction={state.isBusy} />
    <div id="gallery-protected-paired" className={layout.page + " " + paint.page}
      aria-busy={busy} data-id={session?.item.id} data-version={session?.item.version}>
      <header className={layout.panelHead}>
        <div><h1>受保护原生配对图</h1>
          <p>已保存 {session ? "v" + session.item.version : "待核对"} · 保留原左右端及稳定来源。</p></div>
        <button type="button" className={styles.iconBtn} disabled={busy || dirty || !!pending}
          onClick={state.discardAndRead}>重新读回</button>
      </header>
      {issue && <p role="alert" className={styles.error}>{issue}</p>}
      <p role="status">{busy ? "核对中…" : report || (!session && !issue ? "正在核对原工作库…" : "")}</p>
      {pending && <section className={layout.actions} aria-label="待核对原生配对写入">
        <p>尚未确认本次写入。只读核对原操作，不再次提交。</p>
        <button type="button" id="protected-paired-gallery-verify" className={styles.presetApplyBtn} disabled={busy}
          onClick={() => void state.verify()}>核对本次保存</button>
        <button type="button" className={styles.iconBtn} disabled={busy}
          onClick={state.discardAndRead}>放弃待核草稿并重新读回</button>
      </section>}
      {session && visual && <>
        <div className={layout.actions}>
          <button type="button" id="protected-paired-gallery-edit" className={styles.presetApplyBtn}
            disabled={busy || editing || !!pending} onClick={() => state.setEditing(true)}>编辑原生配对</button>
          <button type="button" id="protected-paired-gallery-undo" className={styles.iconBtn}
            disabled={blocked || editing || !session.undo.length}
            onClick={() => void state.save(session.undo.at(-1)!.body.document, "undo")}>撤销上次保存</button>
        </div>
        {editing && <NativePairedFields key={session.item.version} snapshot={session.document} locked={busy || !!pending}
          onDraft={state.setDirty} onSave={state.save}
          onClose={() => { state.setEditing(false); state.setDirty(false); }} />}
        <section aria-label="已保存原生配对图预览和下载">
          <div className={layout.actions}>
            <button type="button" id="protected-paired-gallery-export-json" className={styles.iconBtn} disabled={blocked}
              onClick={() => void state.withSavedExport(base => downloadJson(
                serializeChartDocument(projectPublicPairedDocument(base.document)), "native-paired-visual.json"))}>下载普通图表 JSON</button>
            <button type="button" id="protected-paired-gallery-export-private" className={styles.iconBtn} disabled={blocked}
              onClick={() => void state.withSavedExport(base => downloadJson(base.item.body.document, "wildbench-protected-paired.json"))}>下载完整私有正文</button>
            <button type="button" id="protected-paired-gallery-export-png" className={styles.iconBtn} disabled={blocked}
              onClick={() => void state.withSavedExport(async (_, verify) => {
                if (!card.current) throw new Error("无法取得已保存配对图预览。");
                await exportChartPng(card.current, "native-paired.png", "#ffffff", verify);
              })}>导出 PNG</button>
          </div>
          <p>普通 JSON 与 PNG 不附私有绑定。完整私有正文只归档本作品和来源绑定，不是整库备份，也不能在异库自动恢复。</p>
          <div id="gallery-native-paired-preview">
            <ChartPaper spec={visual.spec} drawing={chartDrawing(visual.spec, visual.appearance)} frame={undefined}
              place="studio" cardRef={card}>
              <p>原比较口径：{visual.spec.measures[0].comparisonGroup}</p>
              <PairedView spec={visual.spec} />
            </ChartPaper>
          </div>
        </section>
      </>}
      <a href="/builder/charts">返回普通图表库</a>
    </div>
  </WorkspaceMain>;
}
