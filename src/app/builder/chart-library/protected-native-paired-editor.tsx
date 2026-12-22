"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { readProtectedPairedDocument, serializeProtectedPairedDocument } from "../../../shared/charts/protected-paired-document";
import type { Item } from "../../../shared/work-items";
import { NativePairedRefused, type NativePairedAttempt } from "../studio/_matrix/studio-paired-native-actions";
import { pairedInputText, stagePairedInput, type PairedInputs } from "../studio/_matrix/studio-paired-panel-model";
import styles from "../builder.module.css";
import paint from "../studio/_matrix/studio-paired-protected-panel.module.css";

import { prepareNativePairedDraft, visiblePairedRows, type EditResult } from "./protected-native-paired-editor-model";

type NativePairedPrepareEdit = (base: Item, next: string, current: () => boolean) => NativePairedAttempt<Item>;
type PendingEdit = { action: NativePairedAttempt<Item>; mode: "edit" | "undo"; before: Item; next: string };

function verifiedItem(library: string, item: Item) {
  const data = readProtectedPairedDocument(item.body.document);
  if (item.body.id !== item.id || item.body.kind !== "chart" || !Number.isSafeInteger(item.version) || item.version < 1 ||
      data.privateOrigin.matrix.library !== library || serializeProtectedPairedDocument(data) !== item.body.document) {
    throw new TypeError("只能编辑同一工作库的完整受保护配对版本。");
  }
  return data;
}

/** Explicit private editor only, never a generic portable reader. The holder
 * must mount per library/work and supply a scoped prepare adapter; no request
 * is made on mount and no external write route is presumed here. */
export function ProtectedNativePairedEditor({ library, initial, current, prepare, onConfirmed }: {
  library: string; initial: Item; current: () => boolean; prepare: NativePairedPrepareEdit;
  onConfirmed?: (item: Item) => void;
}) {
  const [boundLibrary] = useState(library);
  const [base, setBase] = useState(() => ({ ...initial, body: { ...initial.body } }));
  const [inputs, setInputs] = useState<PairedInputs>(new Map());
  const staged = useRef<PairedInputs>(inputs);
  const previous = useRef<string[]>([]);
  const [previousCount,setPreviousCount]=useState(0);
  const lease = useRef<symbol | null>(null), lock = useRef<symbol | null>(null);
  const latest = useRef({ library, initial, current });
  const pending = useRef<PendingEdit | undefined>(undefined);
  const [busy, setBusy] = useState(false), [unconfirmed, setUnconfirmed] = useState(false);
  const [issue, setIssue] = useState<Extract<EditResult, { kind: "invalid" }>>(), [status, setStatus] = useState("");
  const help = useId(), notice = useId();
  useLayoutEffect(() => {
    latest.current = { library, initial, current };
  }, [current, initial, library]);
  useLayoutEffect(() => {
    const lifetime = Symbol();
    lease.current = lifetime;
    return () => { if (lease.current === lifetime) lease.current = null; };
  }, []);
  const validSelection = library === boundLibrary && initial.id === base.id;
  const canEdit = validSelection && (initial.version < base.version ||
    (initial.version === base.version && initial.body.document === base.body.document));
  const snapshot = verifiedItem(boundLibrary, base);
  const { sides, rows } = visiblePairedRows(snapshot);

  function stash(next: PairedInputs) {
    staged.current = next; setInputs(next);
  }
  function change(row: string, side: string, text: string, original: number | null) {
    if (!canEdit || lock.current || pending.current) return;
    stash(stagePairedInput(staged.current, row, side, text, original));
    setIssue(undefined); setStatus("");
  }
  function cancel() {
    if (lock.current || pending.current) return;
    stash(new Map()); setIssue(undefined); setStatus("已取消，未写入新版本。");
  }
  async function commit(mode: "edit" | "undo" | "verify") {
    if (!validSelection || (mode !== "verify" && !canEdit) || !lease.current || lock.current || !current()) return;
    const lifetime = lease.current;
    const owns = () => lease.current === lifetime && latest.current.library === library && latest.current.initial.id === base.id;
    const stillCurrent = () => owns() && latest.current.current();
    const token = Symbol();
    lock.current = token; setBusy(true); setStatus(""); setIssue(undefined);
    let task = pending.current;
    try {
      if (mode !== "verify") {
        if (task || (mode === "undo" && staged.current.size)) return;
        let next: string;
        if (mode === "undo") {
          const previousBytes = previous.current.at(-1);
          if (previousBytes === undefined) return;
          next = previousBytes;
        } else {
          const draft = prepareNativePairedDraft(snapshot, staged.current);
          if (draft.kind === "invalid") { setIssue(draft); return; }
          if (draft.kind === "unchanged") { stash(new Map()); setStatus("没有原值变化，未写入。"); return; }
          next = draft.document;
        }
        const action = prepare(base, next, stillCurrent);
        task = { action, mode, before: base, next };
        pending.current = task; // after this point only this receipt can complete the action
      }
      if (!task) return;
      if (!stillCurrent()) throw new Error("同库选择暂不可核对，本次操作不会重送。");
      const committed = await (mode === "verify" ? task.action.verify() : task.action.commit());
      if (!owns()) return;
      if (!stillCurrent()) throw new Error("切换了当前操作，本次只保留只读核对。");
      verifiedItem(library, committed);
      if (committed.id !== task.before.id || committed.version !== task.before.version + 1 || committed.body.document !== task.next) {
        throw new Error("目标版本或正文与本次修改不一致。");
      }
      if (task.mode === "undo") previous.current.pop();
      else previous.current.push(task.before.body.document);
      setPreviousCount(previous.current.length);
      pending.current = undefined;
      setBase(committed); stash(new Map()); setUnconfirmed(false);
      setStatus(task.mode === "undo" ? "已撤销，旧原值作为新版本保存。" : "已核实新版本，原左右端与来源未变。");
      try { onConfirmed?.(committed); } catch { /* The independent receipt already confirmed the edit. */ }
    } catch (error) {
      if (owns()) {
        const uncertain = !!task && (mode === "verify" || !(error instanceof NativePairedRefused));
        if (!uncertain) pending.current = undefined;
        setUnconfirmed(uncertain);
        setIssue({ kind: "invalid", message: error instanceof Error ? error.message : String(error) });
      }
    } finally {
      if (lock.current === token) {
        lock.current = null;
        if (lease.current === lifetime) setBusy(false);
      }
    }
  }

  return <section className={paint.panel} aria-label="编辑原生受保护配对图" aria-busy={busy} data-export-exclude="true">
    <header>
      <h3>编辑配对原值 · v{base.version}</h3>
      <p id={help}>仅编辑两端原数。填 0 表示真实零，留空表示缺测，不换算单位或生成差值。</p>
      <p>同一比较口径：{sides[0].axis.comparisonGroup}</p>
      <p>原作者说明（只读）：<span className={paint.author}>{snapshot.document.spec.description}</span></p>
    </header>
    <div className={paint.sides}>
      {sides.map(side => <div key={side.id}><strong>{side.label}：{side.axis.label}（{side.axis.unit}）</strong>
        <p>{side.axis.reversed ? "反向轴" : "正向轴"} · {side.axis.better === "lower" ? "越低越好" : "越高越好"}</p></div>)}
    </div>
    {rows.map((row, index) => <fieldset key={row.targetRowId} className={paint.record} disabled={busy || unconfirmed || !canEdit}>
      <legend>{row.value.name} · {row.value.provider} · {row.value.group}</legend>
      <p>原图库第 {row.original.originalIndex + 1} 条{row.value.sourceObservation === undefined ? "" : ` · 来源记录 ${row.value.sourceObservation}`}</p>
      <div className={paint.sides}>
        {sides.map(side => {
          const first = row.value.values[side.index], invalid = issue?.row === row.targetRowId && issue.column === side.id;
          return <label key={side.id}>{side.label}（{side.axis.unit}）<input type="text" inputMode="decimal"
            aria-label={`第 ${index + 1} 行 ${side.label}`} aria-invalid={invalid || undefined}
            aria-describedby={invalid ? help + " " + notice : help} placeholder="缺测"
            value={inputs.get(row.targetRowId)?.get(side.id) ?? pairedInputText(first)}
            onChange={event => change(row.targetRowId, side.id, event.currentTarget.value, first)} /></label>;
        })}
      </div>
    </fieldset>)}
    {!canEdit && !unconfirmed && <p role="status">当前作品版本已变化，请关闭此编辑面板后重新打开。</p>}
    {issue && <p role="alert" id={notice} className={styles.error}>{issue.message}</p>}
    {status && <p role="status">{status}</p>}
    <div className={paint.actions}>
      <button type="button" className={styles.chipBtn} disabled={busy || unconfirmed || !inputs.size} onClick={cancel}>取消修改</button>
      <button type="button" className={styles.chipBtn} disabled={busy || unconfirmed || !!inputs.size || !previousCount || !canEdit}
        onClick={() => void commit("undo")}>撤销上次编辑</button>
      {unconfirmed
        ? <button type="button" className={styles.presetApplyBtn} disabled={busy || !validSelection}
          onClick={() => void commit("verify")}>只读核对上次保存</button>
        : <button type="button" className={styles.presetApplyBtn} disabled={busy || !inputs.size || !canEdit}
          onClick={() => void commit("edit")}>{busy ? "正在核对…" : "保存两端原值"}</button>}
    </div>
  </section>;
}
