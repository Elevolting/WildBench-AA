"use client";

import { useRef, useState, type MouseEvent } from "react";
import { CopyPlus } from "lucide-react";
import type { Item } from "../../../shared/work-items";
import { createEditableCopy } from "./create-editable-copy";
import { editableChartCopy, timelineSnapshotTimes } from "../../../shared/charts/editable-chart-copy";
import { readChartDocument } from "./chart-document";
import { formatValue } from "./chart-spec";
import { joinedHeaders, matrixHandoffKey } from "../work-session-headers";
import styles from "../builder.module.css";
import ui from "./library.module.css";

type Preview = {
  library: string; item: Item; count: number; excluded: number; columns: number; title: string;
  roster: { index: number; name: string; provider: string; group?: string; origin?: number; value: string }[];
  sourceKind: ReturnType<typeof readChartDocument>["spec"]["kind"];
  selection?: number[];
  at?: number;
  axes?: { axis: "X" | "Y"; label: string; unit?: string }[];
  statistics?: string[];
};

type Timeline = { library: string; item: Item; times: number[]; title: string; originalStep: boolean };

export function EditableCopyControl({ library, base, disabled, matches }: {
  library?: string; base?: Item; disabled: boolean; matches: (base: Item) => boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [timeline, setTimeline] = useState<Timeline>();
  const [instant, setInstant] = useState("");
  const [saving, setSaving] = useState(false);
  const [completed, setCompleted] = useState<{ id: string; version: number }>();
  const [issue, setIssue] = useState("");
  const [checked, setChecked] = useState<ReadonlySet<number>>(new Set());
  function prepare(item: Item, lib: string, at?: number) {
    const spec = readChartDocument(item.body.document).spec;
    const view = editableChartCopy(spec, undefined, (axis, i) => axis + "-preview-" + i, at);
    setChecked(new Set(view.sourceIndices));
    const axes = spec.kind === "scatter" || spec.kind === "frontier" ? ([
      { axis: "X" as const, label: spec.x.label, unit: spec.x.unit },
      { axis: "Y" as const, label: spec.y.label, unit: spec.y.unit },
    ]) : undefined;
    const statistics = spec.kind === "box" ? view.draft.spec.measures.map(m => m.label + (m.unit ? "（" + m.unit + "）" : "")) : undefined;
    setPreview({ axes, statistics, library: lib, item, count: view.selectionCount, excluded: view.excludedCount,
      columns: view.draft.spec.measures.length, title: spec.title, sourceKind: spec.kind, at,
      roster: view.draft.spec.rows.map((row, offset) => {
        const metric = view.draft.spec.measures[0];
        const value = row.values[0];
        const displayed = value === null ? "缺测" : metric.unit ? value + " " + metric.unit : formatValue(value, metric.format);
        return { index: view.sourceIndices[offset], name: row.name, provider: row.provider,
          ...((axes || at !== undefined || row.sourceObservation !== undefined) && { group: row.group }),
          ...(row.sourceObservation !== undefined && !axes && { origin: row.sourceObservation }),
          value: axes ? axes.map(({axis, unit}, index) =>
            axis + "：" + String(row.values[index]) + (unit ? " " + unit : "")).join(" · ") : statistics ? statistics.map((label, i) => label + "：" + formatValue(row.values[i]!, metric.format)).join(" · ") : metric.label + "：" + displayed };
      }),
    });
  }
  function changeInstant(value: string) {
    setPreview(undefined);
    setInstant(value);
    setIssue("");
    if (!timeline || value === "") return;
    try { prepare(timeline.item, timeline.library, Number(value)); }
    catch (error) { setIssue(error instanceof Error ? error.message : String(error)); }
  }
  function open(event: MouseEvent<HTMLButtonElement>) {
    if (event.detail > 1 || !library || !base || !matches(base)) return;
    setCompleted(undefined);
    setPreview(undefined);
    setTimeline(undefined);
    setInstant("");
    setIssue("");
    try {
      const spec = readChartDocument(base.body.document).spec;
      const times = timelineSnapshotTimes(spec);
      if (times?.length) setTimeline({ library, item: base, times, title: spec.title, originalStep: spec.kind === "step" });
      else prepare(base, library);
    } catch (error) { setIssue(error instanceof Error ? error.message : String(error)); }
    dialog.current?.showModal();
  }
  function close() {
    if (active.current) return;
    dialog.current?.close();
    trigger.current?.focus();
  }
  function toggle(index: number, on: boolean) {
    setChecked(before => { const next = new Set(before); if (on) next.add(index); else next.delete(index); return next; });
  }
  async function save() {
    if (!preview || !checked.size || active.current || completed || !matches(preview.item)) return;
    active.current = true;
    setSaving(true);
    setIssue("");
    try {
      const selection = checked.size === preview.roster.length
        ? undefined : preview.roster.filter(row => checked.has(row.index)).map(row => row.index);
      const result = await createEditableCopy({...preview, selection}, () => Boolean(dialog.current?.open && matches(preview.item)));
      setCompleted(result);
    } catch (error) { setIssue(error instanceof Error ? error.message : String(error)); }
    finally {
      active.current = false;
      setSaving(false);
    }
  }
  function studio() {
    if (!preview || !completed || joinedHeaders()["X-WildBench-Library"] !== preview.library) {
      setIssue("工作库已切换。请回原库打开副本。");
      return;
    }
    try {
      sessionStorage.setItem(matrixHandoffKey, JSON.stringify([preview.library, completed.id]));
      // This handoff must reload WorkSession to consume the exact same-tab ticket.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/builder/studio?open=" + encodeURIComponent(completed.id));
    } catch { setIssue("不能在此标签页切换，请在原工作库的矩阵菜单中打开副本。"); }
  }
  if (!library || !base) return null;
  return <>
    <button ref={trigger} id="library-editable-copy" type="button" className={styles.iconBtn} disabled={disabled}
      onClick={open}><CopyPlus size={14} />复制到 Studio…</button>
    <dialog ref={dialog} aria-labelledby="library-editable-copy-title" data-export-exclude="true"
      className={ui.editableCopyDialog} onCancel={event => { event.preventDefault(); close(); }}>
      <h2 id="library-editable-copy-title">复制为可编辑矩阵</h2>
      {timeline && <>
        <p>原图「{timeline.title}」 · v{timeline.item.version} · {timeline.item.id.slice(-8)}。只复制这个 UTC 时刻的原值；没有原观测的系列保留缺测，不推算也不补零。</p>
        {timeline.originalStep && <p>阶梯沿用值不作为本时刻的新测量。这里只复制原始点的快照，不还原整张阶梯图。</p>}
        <label>原始观测时刻（UTC）
          <select value={instant} disabled={saving || !!completed} onChange={event => changeInstant(event.target.value)}>
            <option value="">先选时刻</option>
            {timeline.times.map(at => <option key={at} value={at}>{new Date(at).toISOString()}</option>)}
          </select>
        </label>
      </>}
      {preview && <p>「{preview.title}」v{preview.item.version}：复制 {checked.size} 项、{preview.columns} 列。
        {preview.excluded + preview.roster.length - checked.size > 0 && ` 未选或隐藏的 ${preview.excluded + preview.roster.length - checked.size} 项不带入。`}
        {" "}原图、出处及数值不变；只复制数据，不带入图库画法和皮肤。</p>}
      {preview?.axes && <p>
        原始横轴 X（{preview.axes[0].label}{preview.axes[0].unit && " · " + preview.axes[0].unit}）→ 第 1 列；
        原始纵轴 Y（{preview.axes[1].label}{preview.axes[1].unit && " · " + preview.axes[1].unit}）→ 第 2 列。
        每个观测点单独成行；当前坐标范围外的点也可复制，同坐标不合并。
      </p>}
      {preview?.statistics && <p>五列依次为：{preview.statistics.join("、")}。保留原图尾须定义；不把中位数当均值，不还原样本或合成评分。</p>}
      {preview?.sourceKind === "frontier" && <p>只复制原始观测点，包括被支配的点；不带入帕累托前沿、优势区域或当前轴范围。</p>}
      {preview?.sourceKind === "column" && <p>副本使用原模型名称和原始数值，不带入单柱颜色或显示别名。</p>}
      {preview?.sourceKind === "radar" && <p>副本先打开原值表。若切到 Studio 雷达，所选记录会按指标和优劣方向重新归一化，不沿用原图的共同刻度。</p>}
      {preview && (preview.roster.length > 6 ? <details>
        <summary>选择要复制的项（当前 {checked.size} 项）</summary><Roster items={preview.roster} checked={checked} disabled={saving||!!completed} toggle={toggle} />
      </details> : <Roster items={preview.roster} checked={checked} disabled={saving||!!completed} toggle={toggle} />)}
      {issue && <p role="alert">{issue}</p>}
      {completed && <p role="status">副本已保存 · v{completed.version} · 记录 {completed.id.slice(-8)}</p>}
      <div className={ui.editableCopyActions}>
        <button type="button" className={styles.iconBtn} onClick={close} disabled={saving}>{completed || !preview ? "关闭" : "取消"}</button>
        {preview && !completed && <button type="button" className={styles.presetApplyBtn} onClick={() => void save()}
          disabled={saving||!checked.size}>{saving ? "正在核对副本…" : "创建独立副本"}</button>}
        {completed && <button type="button" className={styles.presetApplyBtn} onClick={studio}>到 Studio 编辑副本</button>}
      </div>
    </dialog>
  </>;
}

function Roster({ items, checked, disabled, toggle }: { items: Preview["roster"]; checked: ReadonlySet<number>; disabled: boolean; toggle: (index:number,on:boolean)=>void }) {
  return <ol className={ui.editableCopyRoster} aria-label="本次将复制的项">
    {items.map(row => <li key={row.index}>
      <label>
        <input type="checkbox" disabled={disabled} checked={checked.has(row.index)} onChange={event=>toggle(row.index,event.target.checked)}
          aria-label={`原图第 ${row.index+1} 行 · ${row.name} · ${row.provider}${row.group ? " · 系列：" + row.group : ""}`} />
        <span>{row.name} · {row.provider}{row.group && " · 系列：" + row.group}</span>
      </label><small>原图第 {row.index + 1} 行{row.origin !== undefined && ` · 最初观测第 ${row.origin} 点`} · {row.value}</small>
    </li>)}
  </ol>;
}
