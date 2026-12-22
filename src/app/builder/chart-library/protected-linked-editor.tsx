"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChartMeasure } from "../../../shared/charts/chart-spec";
import { readProtectedLinkedDocument, serializeProtectedLinkedDocument, type ProtectedLinkedDocument }
  from "../../../shared/charts/protected-linked-document";
import type { LinkedCoordinate } from "../studio/_matrix/studio-linked-edit-draft";
import { createProtectedLinkedSaveGate, linkedGalleryCoordinateIssue, protectedLinkedEditGroups, type LinkedPointInputs }
  from "./protected-linked-editor-draft";
import builderStyles from "../builder.module.css";
import styles from "./library.module.css";

function SourceAxis({ title, axis }: { title: "X" | "Y"; axis: ChartMeasure }) {
  return <p style={{ overflowWrap: "anywhere" }}>
    <strong>{title} 原轴：{axis.label}</strong> · {axis.unit ?? "单位未登记"} ·
    {axis.better === "lower" ? "越低越好" : "越高越好"} · {axis.scale === "log" ? "对数尺度" : "线性尺度"} ·
    {axis.reversed ? "轴向反转" : "标准轴向"}。
  </p>;
}

export interface ProtectedLinkedEditorProps {
  initial: ProtectedLinkedDocument;
  revision: number;
  onSave: (completePrivateWire: string) => Promise<boolean>;
  onClose: () => void;
  onDraftChange?: (dirty: boolean) => void;
  /** Set while the parent retains an unconfirmed write intent for read-only reconciliation. */
  pendingVerification?: boolean;
}

/** Standalone native editor. The future caller supplies the exact joined
 * revision and verified operation receipt; no networking or storage here. */
export function ProtectedLinkedEditor({ initial, revision, onSave, onClose, onDraftChange,
  pendingVerification = false }: ProtectedLinkedEditorProps) {
  const supplied = useMemo(() => serializeProtectedLinkedDocument(initial), [initial]);
  const [before] = useState(supplied);
  const [beforeVersion] = useState(revision);
  const original = useMemo(() => readProtectedLinkedDocument(before), [before]);
  const groups = useMemo(() => protectedLinkedEditGroups(original), [original]);
  const [edits, setEdits] = useState<LinkedPointInputs>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [notice, setNotice] = useState("");
  const [gate] = useState(createProtectedLinkedSaveGate);
  const alive = useRef(false);
  const latest = useRef({ supplied, revision });
  const id = useId();
  const stale = before !== supplied || beforeVersion !== revision;
  const dirty = edits.size > 0;
  const invalid = [...edits.values()].some(row => (["x", "y"] as const).some(axis =>
    row[axis] !== undefined && !!linkedGalleryCoordinateIssue(row[axis], original.document[axis])));
  useEffect(() => { onDraftChange?.(dirty); }, [dirty, onDraftChange]);
  useLayoutEffect(() => { latest.current = { supplied, revision }; }, [supplied, revision]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  function change(targetPointId: string, axis: LinkedCoordinate, text: string, originalValue: number) {
    setIssue(""); setNotice("");
    setEdits(previous => {
      const next = new Map(previous);
      const row = { ...next.get(targetPointId) };
      if (text === String(originalValue)) delete row[axis]; else row[axis] = text;
      if (Object.keys(row).length) next.set(targetPointId, row);
      else next.delete(targetPointId);
      return next;
    });
  }

  function cancel() {
    if (gate.busy() || pendingVerification) return;
    setEdits(new Map());
    onDraftChange?.(false);
    onClose();
  }

  async function save() {
    if (gate.busy() || stale || pendingVerification || invalid || !dirty) return;
    setBusy(true);
    setIssue(""); setNotice("");
    try {
      const result = await gate.apply(before, edits, onSave);
      if (!alive.current || latest.current.supplied !== before || latest.current.revision !== beforeVersion) return;
      if (result.kind === "confirmed") {
        setEdits(new Map());
        onDraftChange?.(false);
        onClose();
      } else if (result.kind === "invalid") setIssue(result.message);
      else if (result.kind === "unchanged") {
        setEdits(new Map());
        setNotice("原值没有变化，未保存。");
      } else if (result.kind === "unconfirmed") setIssue("未能确认保存，已保留草稿。请只读核对原图版本。");
    } catch (error) {
      if (alive.current && latest.current.supplied === before && latest.current.revision === beforeVersion) {
        setIssue(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const { title, description, source, x, y } = original.document;
  return <section className={builderStyles.editorSection} data-export-exclude="true" aria-label="编辑受保护档位连线"
    aria-busy={busy || undefined}>
    <h3>编辑档位连线原值</h3>
    <p style={{ overflowWrap: "anywhere" }}><strong>{title}</strong></p>
    <SourceAxis title="X" axis={x} /><SourceAxis title="Y" axis={y} />
    <p>只改 X、Y 数值。原样本、原序和完整系列不变，不修改 Studio 原矩阵。</p>
    <label className={builderStyles.field}>原作者说明（保留）<textarea value={description} readOnly /></label>
    <p style={{ overflowWrap: "anywhere" }}>原出处：{source}</p>
    {stale && <p role="alert">图表版本已变化，保留输入，不能覆盖新版本。</p>}
    {pendingVerification && <p role="status">当前只核对保存回执，不会重新发送。</p>}
    <fieldset disabled={busy || stale || pendingVerification} className={builderStyles.editorSection} style={{ minWidth: 0 }}>
      <legend>完整原系列</legend>
      {groups.map(group => <section className={builderStyles.editorSection} aria-label={group.name} key={group.name}>
        <h4 style={{ overflowWrap: "anywhere" }}>{group.name}</h4>
        <p>{group.explicitOrder ? "明示连线顺序（按原数值）" : "未登记连线顺序（沿原图原序）"}</p>
        {group.points.map((point, i) => <fieldset key={point.targetPointId} style={{ minWidth: 0 }}>
          <legend style={{ overflowWrap: "anywhere" }}>{point.name} · {point.provider} · 来源记录第 {point.sourceObservation} 条</legend>
          <p>样本数：<strong data-linked-gallery-samples>{point.samples === null ? "—" : point.samples}</strong> ·
            {group.explicitOrder ? <>明示顺序：<strong data-linked-gallery-order>{point.order}</strong></> :
              <>原序第 <strong data-linked-gallery-position>{i + 1}</strong> 个</>}</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "0.5rem" }}>
            {(["x", "y"] as const).map(axis => {
              const input = edits.get(point.targetPointId)?.[axis];
              const error = input === undefined ? "" : linkedGalleryCoordinateIssue(input, original.document[axis]);
              const label = axis.toUpperCase(), field = id + "-" + point.sourceObservation + "-" + axis;
              return <div key={axis} style={{ minWidth: 0 }}>
                <label htmlFor={field} className={builderStyles.field} style={{ overflowWrap: "anywhere" }}>
                  {label} · {original.document[axis].unit ?? "单位未登记"}
                  <input id={field} aria-label={"来源记录 " + point.sourceObservation + " · " + label} type="text" inputMode="decimal" required
                    value={input ?? String(point[axis])} aria-invalid={!!error || undefined}
                    aria-describedby={error ? field + "-issue" : undefined}
                    onChange={event => change(point.targetPointId, axis, event.currentTarget.value, point[axis])} />
                </label>
                {!!error && <small id={field + "-issue"}>{error}</small>}
              </div>;
            })}
          </div>
        </fieldset>)}
      </section>)}
    </fieldset>
    {!!issue && <p role="alert" className={builderStyles.error}>{issue}</p>}
    {!!notice && <p role="status">{notice}</p>}
    <div className={styles.jsonEditorActions}>
      <button type="button" className={builderStyles.chipBtn} disabled={busy || pendingVerification} onClick={cancel}>取消</button>
      <button type="button" className={builderStyles.presetApplyBtn} disabled={busy || stale || pendingVerification || invalid || !dirty}
        onClick={() => void save()}>{busy ? "正在核对保存…" : "保存原值"}</button>
    </div>
  </section>;
}
