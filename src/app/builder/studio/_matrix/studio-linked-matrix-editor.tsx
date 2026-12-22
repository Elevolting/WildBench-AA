"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument, type LinkedMatrixWorkDocument } from "../../../../shared/matrix-linked-work";
import type { ChartMeasure } from "../../../../shared/charts/chart-spec";
import { applyLinkedCoordinateEdits, linkedCoordinateValue, linkedEditGroups,
  type LinkedCoordinate, type LinkedCoordinateEdit } from "./studio-linked-edit-draft";
import paint from "./studio-interval-matrix.module.css";
import buttons from "../../builder.module.css";

function AxisDescription({ axis, label }: { axis: ChartMeasure; label: "X" | "Y" }) {
  return <p><strong>{label} 原轴：</strong>{axis.label} · {axis.unit ?? "单位未登记"} ·
    {axis.better === "lower" ? "越低越好" : "越高越好"} · {axis.scale === "log" ? "对数轴" : "线性轴"} ·
    {axis.reversed ? "反向显示" : "正向显示"}</p>;
}

type Props = {
  initial: LinkedMatrixWorkDocument;
  revision: number;
  onSave: (completePrivateWire: string) => Promise<boolean>;
  onClose: () => void;
  onDraftChange?: (dirty: boolean) => void;
};

/** Standalone native linked editor. A future caller must pin the exact saved
 * revision and verify a receipt. The panel itself performs no I/O. */
export function StudioLinkedMatrixEditor({ initial, revision, onSave, onClose, onDraftChange }: Props) {
  const suppliedWire = useMemo(() => writeLinkedMatrixWorkDocument(initial), [initial]);
  const [beforeWire] = useState(suppliedWire);
  const [beforeRevision] = useState(revision);
  const original = useMemo(() => readLinkedMatrixWorkDocument(beforeWire), [beforeWire]);
  const groups = useMemo(() => linkedEditGroups(original), [original]);
  const [edits, setEdits] = useState<ReadonlyMap<string, LinkedCoordinateEdit>>(new Map());
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const alive = useRef(false);
  const latest = useRef({ wire: suppliedWire, revision });
  const id = useId();
  const stale = suppliedWire !== beforeWire || revision !== beforeRevision;
  const dirty = edits.size > 0;
  const axisFor = new Map([[original.linkage.columns.x, original.linkage.x], [original.linkage.columns.y, original.linkage.y]]);
  function inputIssue(edit: LinkedCoordinateEdit): string {
    try { linkedCoordinateValue(edit.text, axisFor.get(edit.columnId)!); return ""; }
    catch (error) { return error instanceof Error ? error.message : String(error); }
  }
  const invalid = [...edits.values()].some(edit => !!inputIssue(edit));
  useEffect(() => { onDraftChange?.(dirty); }, [dirty, onDraftChange]);
  useLayoutEffect(() => { latest.current = { wire: suppliedWire, revision }; }, [suppliedWire, revision]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  function edit(rowId: string, role: LinkedCoordinate, text: string, baseline: number) {
    const columnId = original.linkage.columns[role];
    const key = JSON.stringify([rowId, columnId]);
    setIssue("");
    setEdits(previous => {
      const next = new Map(previous);
      if (text === String(baseline)) next.delete(key);
      else next.set(key, { rowId, columnId, text });
      return next;
    });
  }

  function cancel() {
    if (active.current) return;
    setEdits(new Map());
    onDraftChange?.(false);
    onClose();
  }

  async function save() {
    if (active.current || stale || !dirty || invalid) return;
    active.current = true;
    setBusy(true);
    setIssue("");
    try {
      const data = applyLinkedCoordinateEdits(beforeWire, [...edits.values()]);
      if (data === beforeWire) { setEdits(new Map()); return; }
      const accepted = await onSave(data);
      if (!alive.current) return;
      if (accepted && latest.current.wire === beforeWire && latest.current.revision === beforeRevision) {
        onDraftChange?.(false);
        onClose();
      } else if (!accepted) setIssue("未能确认保存，保留草稿。请核对原作品后重试。");
    } catch (error) {
      if (alive.current) setIssue(error instanceof Error ? error.message : String(error));
    } finally {
      active.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return <section className={paint.panel} aria-label="档位连线原值编辑" data-export-exclude="true">
    <h2>编辑档位连线原值</h2>
    <AxisDescription label="X" axis={original.linkage.x} />
    <AxisDescription label="Y" axis={original.linkage.y} />
    <p>保留完整系列和原连线关系。只改 X、Y 数值，不增删档位，不重排连线，不换单位。样本数 0 是原值，— 表示缺测。</p>
    {stale && <p role="alert">保存版本已变化。先保留或取消本次输入，不能覆盖较新的作品。</p>}
    <fieldset disabled={busy || stale} className={paint.fields} aria-label="完整原系列">
      {groups.map(group => <article className={paint.record} key={group.name}>
        <h3>{group.name}</h3>
        <p>{group.explicitOrder ? "明示连线顺序（按原数值排列）" : "未登记连线顺序（按原图原序连接）"}</p>
        {group.points.map((point, position) => <div className={paint.record} key={point.rowId}>
          <p><strong>{point.name}</strong> · {point.provider} · 来源记录第 {point.sourceObservation} 条</p>
          <p>样本数：<strong data-linked-samples>{point.samples === null ? "—" : point.samples}</strong> ·
            {group.explicitOrder ? <>明示顺序：<strong data-linked-order>{point.order}</strong></> : <>原序第 <strong data-linked-position>{position + 1}</strong> 个</>}</p>
          <div className={paint.values} style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            {(["x", "y"] as const).map(role => {
              const key = JSON.stringify([point.rowId, original.linkage.columns[role]]);
              const edited = edits.get(key);
              const error = edited ? inputIssue(edited) : "";
              const fieldId = id + "-" + point.sourceObservation + "-" + role;
              const label = "来源记录 " + point.sourceObservation + " · " + role.toUpperCase();
              return <div className={paint.value} key={role}>
                <label htmlFor={fieldId}>{role.toUpperCase()} · {original.linkage[role].unit ?? "单位未登记"}</label>
                <input id={fieldId} type="text" inputMode="decimal" aria-label={label} required
                  value={edited?.text ?? String(point[role])} aria-invalid={!!error || undefined}
                  aria-describedby={error ? fieldId + "-error" : undefined}
                  onChange={event => edit(point.rowId, role, event.currentTarget.value, point[role])} />
                {error && <small id={fieldId + "-error"}>{error}</small>}
              </div>;
            })}
          </div>
        </div>)}
      </article>)}
    </fieldset>
    {issue && <p role="alert">{issue}</p>}
    <div>
      <button type="button" className={buttons.chipBtn} disabled={busy} onClick={cancel}>取消</button>
      <button type="button" className={buttons.presetApplyBtn} disabled={busy || stale || invalid || !dirty}
        onClick={() => void save()}>{busy ? "正在核对保存…" : "保存原值"}</button>
    </div>
  </section>;
}
