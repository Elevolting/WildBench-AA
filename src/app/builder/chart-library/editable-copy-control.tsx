"use client";

import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { CopyPlus } from "lucide-react";
import type { Item } from "../../../shared/work-items";
import { createEditableCopy, LegacyEditableCopy, type LegacyEditableCopyConfirmation } from "./create-editable-copy";
import { copyGalleryTableAsUnscored } from "./gallery-raw-table-copy-policy";
import { createGalleryTimelineCopy, GalleryTimelineUnconfirmed, verifyGalleryTimelineCopy, type TimelineSelection } from "./create-timeline-editable-copy";
import { planTimelineSnapshotCodec } from "../../../shared/matrix-timeline-snapshot";
import { createGalleryIntervalMatrixCopy } from "./create-interval-editable-copy";
import { createRelationshipEditableCopy, readRelationshipEditableCopySource } from "./create-relationship-editable-copy";
import { editableRelationshipRoster } from "../../../shared/charts/relationship-matrix-copy";
import { readStrictIntervalGallerySource } from "../../../shared/charts/interval-gallery-copy-proof";
import { planEditableIntervalMatrixCopy } from "../../../shared/charts/interval-matrix-copy";
import type { ChartMeasure } from "../../../shared/charts/chart-spec";
import { editableChartCopy, readEditableCopySource, timelineSnapshotTimes } from "../../../shared/charts/editable-chart-copy";
import { boxStatisticColumns } from "../../../shared/charts/box-columns";
import { formatExactValue, formatValue } from "./chart-spec";
import { joinedHeaders, matrixHandoffKey } from "../work-session-headers";
import styles from "../builder.module.css";
import ui from "./library.module.css";

type Preview = {
  library: string; item: Item; count: number; excluded: number; columns: number; title: string;
  roster: { index: number; name: string; provider: string; group?: string; origin?: number; value: string; measured: boolean; unavailable?: string[] }[];
  sourceKind: ReturnType<typeof readEditableCopySource>["kind"];
  selection?: number[];
  at?: number;
  axes?: { axis: "X" | "Y"; label: string; unit?: string }[];
  box?: { label: string; unit?: string; better: "higher" | "lower"; statistics: string[] };
  baseline?: { label: string; value: string };
  cumulative?: true;
  rawTableAxes?: ChartMeasure[];
  interval?: { frozen: Item; measure: ChartMeasure };
  relationship?: { frozen: Item };
  protectedTimeline?: { frozen: Item; utcEpochMs: number };
};

const relationshipSelectionLimit = 200;

type Timeline = { library: string; item: Item; times: number[]; title: string; originalStep: boolean };
type TimelineHold = { selection: TimelineSelection; preview: Preview; indices: readonly number[] };
const timelineOwner = (library: string, id: string) => JSON.stringify([library, id]);

export function EditableCopyControl({ library, base, disabled, matches }: {
  library?: string; base?: Item; disabled: boolean; matches: (base: Item) => boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const latest = useRef({ library, base, matches });
  const heldTimelines = useRef(new Map<string, TimelineHold>());
  const [timelineHolds, showTimelineHolds] = useState<ReadonlyMap<string, TimelineHold>>(() => new Map());
  useLayoutEffect(() => { latest.current = { library, base, matches }; }, [library, base, matches]);
  const pendingTimeline = library && base ? timelineHolds.get(timelineOwner(library, base.id)) : undefined;
  const [preview, setPreview] = useState<Preview>();
  const [timeline, setTimeline] = useState<Timeline>();
  const [instant, setInstant] = useState("");
  const [saving, setSaving] = useState(false);
  const [completed, setCompleted] = useState<{ id: string; version: number }>();
  const [issue, setIssue] = useState("");
  const [legacyCopy,setLegacyCopy]=useState<LegacyEditableCopyConfirmation>();
  const [checked, setChecked] = useState<ReadonlySet<number>>(new Set());
  function prepare(item: Item, lib: string, at?: number) {
    const read = readEditableCopySource(item.body.document);
    const spec = read.kind==="scatter"||read.kind==="frontier"?readRelationshipEditableCopySource(item.body.document):read;
    if (spec.kind === "interval") {
      const phase = intervalCopyPreview(item, lib);
      setChecked(new Set(phase.roster.map(row => row.index)));
      setPreview(phase);
      return;
    }
    if ((spec.kind === "scatter" || spec.kind === "frontier") && at === undefined &&
        (spec.points.length > relationshipSelectionLimit || spec.points.some(point =>
          point.samples !== undefined || point.order !== undefined || point.series.length > 70 ||
          Object.is(point.x, -0) || Object.is(point.y, -0)))) {
      setPreview(relationshipCopyPreview(item, lib));
      setChecked(new Set());
      return;
    }
    if (at !== undefined && (spec.kind === "line" || spec.kind === "step")) {
      const captured = planTimelineSnapshotCodec(item.body.document, at, (axis, i) => axis + "-timeline-preview-" + i);
      const measure = captured.draft.spec.measures[0];
      const roster = captured.capture.rows.map(row => ({ index: row.firstObservation - 1, name: row.name,
        provider: row.provider, group: row.series, measured: row.originalValue !== null,
        ...(row.sourceObservation !== null && { origin: row.sourceObservation }),
        value: row.originalValue === null ? "本 UTC 时刻无原观测 · 缺测" :
          measure.label + "：" + formatExactValue(row.originalValue, measure.format) + (measure.unit ? " " + measure.unit : ""),
      }));
      setChecked(new Set());
      setPreview({ library: lib, item, count: 0, excluded: 0, columns: 1, title: spec.title, sourceKind: spec.kind,
        at, roster, protectedTimeline: { frozen: { ...item, body: { ...item.body } }, utcEpochMs: at } });
      return;
    }
    const rawTable = copyGalleryTableAsUnscored(spec,item.body.document);
    const view = editableChartCopy(spec, undefined, (axis, i) => axis + "-preview-" + i, at);
    setChecked(new Set(view.sourceIndices));
    const axes = spec.kind === "scatter" || spec.kind === "frontier" ? ([
      { axis: "X" as const, label: spec.x.label, unit: spec.x.unit },
      { axis: "Y" as const, label: spec.y.label, unit: spec.y.unit },
    ]) : undefined;
    const box = spec.kind === "box" ? {
      label: spec.measure.label, unit: spec.measure.unit, better: spec.measure.better,
      statistics: boxStatisticColumns(spec.whiskerPercentiles).map(column => column.label),
    } : undefined;
    const baseline = "reference" in spec && spec.kind === "baseline" && spec.reference ? {
      label: spec.reference.label,
      value: formatExactValue(spec.reference.value, spec.measures[0].format) +
        (spec.measures[0].unit ? " " + spec.measures[0].unit : ""),
    } : undefined;
    setPreview({ axes, box, baseline, cumulative: spec.kind === "cumulative" ? true : undefined, library: lib, item, count: view.selectionCount, excluded: view.excludedCount,
      ...(rawTable&&{rawTableAxes:view.draft.spec.measures}),
      columns: view.draft.spec.measures.length, title: spec.title, sourceKind: spec.kind, at,
      roster: view.draft.spec.rows.map((row, offset) => {
        const metric = view.draft.spec.measures[0];
        const value = row.values[0];
        const displayed = value === null ? "缺测" : metric.unit ? value + " " + metric.unit : formatValue(value, metric.format);
        return { index: view.sourceIndices[offset], name: row.name, provider: row.provider, measured: rawTable?row.values.some(raw=>raw!==null):value!==null,
          ...((axes || rawTable || at !== undefined || row.sourceObservation !== undefined) && { group: row.group }),
          ...(row.sourceObservation !== undefined && !axes && { origin: row.sourceObservation }),
          value: rawTable ? view.draft.spec.measures.map((axis,i)=>axis.label+"："+(row.values[i]===null?"缺测":
            axis.unit?String(row.values[i])+" "+axis.unit:formatExactValue(row.values[i]!,axis.format))).join(" · ")
            : axes ? axes.map(({axis, unit}, index) =>
            axis + "：" + String(row.values[index]) + (unit ? " " + unit : "")).join(" · ")
            : box ? box.statistics.map((label, i) => {
              const raw = row.values[i];
              return label + "：" + (raw == null ? "缺测" : formatExactValue(raw, metric.format));
            }).join(" · ") : metric.label + "：" + displayed };
      }),
    });
  }
  function changeInstant(value: string) {
    if (pendingTimeline) return;
    setPreview(undefined);
    setLegacyCopy(undefined);
    setInstant(value);
    setIssue("");
    if (!timeline || value === "") return;
    try { prepare(timeline.item, timeline.library, Number(value)); }
    catch (error) { setIssue(error instanceof Error ? error.message : String(error)); }
  }
  function open(event: MouseEvent<HTMLButtonElement>) {
    if (event.detail > 1 || !library || !base || active.current) return;
    const hold = heldTimelines.current.get(timelineOwner(library, base.id));
    if (hold && joinedHeaders()["X-WildBench-Library"] === library) {
      setTimeline(undefined); setInstant(""); setLegacyCopy(undefined); setCompleted(undefined); setIssue("");
      setPreview(hold.preview); setChecked(new Set(hold.indices));
      dialog.current?.showModal();
      return;
    }
    if (!matches(base)) return;
    setCompleted(undefined);
    setLegacyCopy(undefined);
    setPreview(undefined);
    setTimeline(undefined);
    setInstant("");
    setIssue("");
    try {
      const spec = readEditableCopySource(base.body.document);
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
    if (pendingTimeline) return;
    setLegacyCopy(undefined);
    setIssue("");
    setChecked(before => {
      if (preview?.relationship && on) {
        const row = preview.roster.find(row => row.index === index);
        if (!row || row.unavailable?.length || before.size >= relationshipSelectionLimit) return before;
      }
      const next = new Set(before);
      if (on) next.add(index); else next.delete(index);
      return next;
    });
  }
  function timelineScope(selection: TimelineSelection) {
    return latest.current.library === selection.library && latest.current.base?.id === selection.item.id &&
      joinedHeaders()["X-WildBench-Library"] === selection.library;
  }
  function keepTimeline(hold: TimelineHold) {
    heldTimelines.current.set(timelineOwner(hold.selection.library, hold.selection.item.id), hold);
    showTimelineHolds(new Map(heldTimelines.current));
  }
  async function verifyTimeline() {
    const hold = pendingTimeline;
    if (!hold || active.current || !timelineScope(hold.selection)) return;
    const guard = () => !!dialog.current?.open && timelineScope(hold.selection);
    active.current = true;
    setSaving(true); setIssue("");
    try {
      const result = await verifyGalleryTimelineCopy(hold.selection, guard);
      if (!guard()) return;
      heldTimelines.current.delete(timelineOwner(hold.selection.library, hold.selection.item.id));
      showTimelineHolds(new Map(heldTimelines.current));
      setCompleted(result);
    } catch (error) {
      if (guard()) setIssue(error instanceof Error ? error.message : String(error));
    } finally { active.current = false; setSaving(false); }
  }
  async function save() {
    if (!preview || !checked.size || active.current || completed || !matches(preview.item) ||
        (preview.protectedTimeline && heldTimelines.current.has(timelineOwner(preview.library, preview.item.id)))) return;
    active.current = true;
    setSaving(true);
    setIssue("");
    let holdingTimeline: TimelineHold | undefined;
    try {
      const selected = preview.roster.filter(row => checked.has(row.index)).map(row => row.index);
      const current = () => Boolean(dialog.current?.open && matches(preview.item));
      let result: { id: string; version: number };
      if (preview.interval) {
        const frozen = preview.interval.frozen;
        const originalStillCurrent = () => current() && preview.item.id === frozen.id &&
          preview.item.version === frozen.version && preview.item.body.document === frozen.body.document;
        result = await createGalleryIntervalMatrixCopy({ library: preview.library, item: frozen, indices: selected }, originalStillCurrent);
      } else if (preview.relationship) {
        if (selected.length !== checked.size || selected.length > relationshipSelectionLimit ||
            preview.roster.some(row => checked.has(row.index) && row.unavailable?.length)) {
          throw new Error("本次框选含不可复制的原记录，请重新核对。");
        }
        const frozen = preview.relationship.frozen;
        const originalStillCurrent = () => current() && preview.item.id === frozen.id &&
          preview.item.body.id === frozen.body.id && preview.item.body.kind === frozen.body.kind &&
          preview.item.version === frozen.version && preview.item.body.document === frozen.body.document;
        result = await createRelationshipEditableCopy({ library: preview.library, item: frozen, originalIndices: selected }, originalStillCurrent);
      } else if (preview.protectedTimeline) {
        if (selected.length !== checked.size) throw new Error("所选系列来源已变化，请重新核对。");
        const { frozen, utcEpochMs } = preview.protectedTimeline;
        const selection = { library: preview.library, item: frozen, utcEpochMs,
          firstObservations: selected.map(index => index + 1) };
        holdingTimeline = { selection, preview, indices: selected };
        const originalStillCurrent = () => !!dialog.current?.open && timelineScope(selection) &&
          latest.current.base?.version === frozen.version && latest.current.base?.body.document === frozen.body.document &&
          latest.current.matches(preview.item);
        result = await createGalleryTimelineCopy(selection, originalStillCurrent);
        if (!timelineScope(selection)) { keepTimeline(holdingTimeline); return; }
      } else {
        const selection = checked.size === preview.roster.length ? undefined : selected;
        result = await createEditableCopy({...preview, selection, confirmLegacyCopy:legacyCopy}, current);
      }
      setCompleted(result);setLegacyCopy(undefined);
    } catch (error) {
      if (holdingTimeline && error instanceof GalleryTimelineUnconfirmed) keepTimeline(holdingTimeline);
      setLegacyCopy(error instanceof LegacyEditableCopy ? error.confirmation : undefined);
      if (!holdingTimeline || timelineScope(holdingTimeline.selection)) setIssue(error instanceof Error ? error.message : String(error));
    }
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
      if (preview.protectedTimeline) {
        // Explicit private timeline route is never handed to the ordinary matrix reader.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/builder/studio?open=" + encodeURIComponent(completed.id) + "&protected=timeline");
        return;
      }
      sessionStorage.setItem(matrixHandoffKey, JSON.stringify([preview.library, completed.id]));
      // This handoff must reload WorkSession to consume the exact same-tab ticket.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/builder/studio?open=" + encodeURIComponent(completed.id));
    } catch { setIssue("不能在此标签页切换，请在原工作库的矩阵菜单中打开副本。"); }
  }
  if (!library || !base) return null;
  const selectedMeasured = preview?.roster.filter(row => checked.has(row.index) && row.measured).length ?? 0;
  return <>
    <button ref={trigger} id="library-editable-copy" type="button" className={styles.iconBtn} disabled={disabled && !pendingTimeline}
      onClick={open}><CopyPlus size={14} />{pendingTimeline ? "核对待确认时序副本…" : "复制到 Studio…"}</button>
    <dialog ref={dialog} aria-labelledby="library-editable-copy-title" data-export-exclude="true"
      className={ui.editableCopyDialog} onCancel={event => { event.preventDefault(); close(); }}>
      <h2 id="library-editable-copy-title">复制为可编辑矩阵</h2>
      {timeline && <>
        <p>原图「{timeline.title}」 · v{timeline.item.version} · {timeline.item.id.slice(-8)}。只复制这个 UTC 时刻的原值；没有原观测的系列保留缺测，不推算也不补零。</p>
        {timeline.originalStep && <p>阶梯沿用值不作为本时刻的新测量。这里只复制原始点的快照，不还原整张阶梯图。</p>}
        <label>原始观测时刻（UTC）
          <select value={instant} disabled={saving || !!completed || !!pendingTimeline} onChange={event => changeInstant(event.target.value)}>
            <option value="">先选时刻</option>
            {timeline.times.map(at => <option key={at} value={at}>{new Date(at).toISOString()}</option>)}
          </select>
        </label>
      </>}
      {preview && <p>「{preview.title}」v{preview.item.version}：复制 {checked.size} 项、{preview.columns} 列。
        {preview.excluded + preview.roster.length - checked.size > 0 && ` ${preview.relationship ? "未选或不可复制的" : "未选或隐藏的"} ${preview.excluded + preview.roster.length - checked.size} 项不带入。`}
        {" "}原图、出处及数值不变；只复制数据，不带入图库画法和皮肤。</p>}
      {preview?.protectedTimeline && <p>UTC 时刻独立于作者说明保存。点击明确选择完整系列；没有本时刻观测的项目保留缺测。副本只能用专用原值表编辑，不复制时间线轨迹。</p>}
      {preview?.relationship && <RelationshipCopyDetails preview={preview} checked={checked} disabled={saving || !!completed} toggle={toggle} />}
      {preview?.axes && <p>
        原始横轴 X（{preview.axes[0].label}{preview.axes[0].unit && " · " + preview.axes[0].unit}）→ 第 1 列；
        原始纵轴 Y（{preview.axes[1].label}{preview.axes[1].unit && " · " + preview.axes[1].unit}）→ 第 2 列。
        每个观测点单独成行；当前坐标范围外的点也可复制，同坐标不合并，不自动生成综合分。
      </p>}
      {preview?.box && <>
        <p className={ui.editableCopySourceMetric}>原指标：<strong>{preview.box.label}</strong>
          {" · "}{preview.box.unit ?? "单位未登记"} · {preview.box.better === "lower" ? "越低越好" : "越高越好"}</p>
        <p>五列依次为：{preview.box.statistics.join("、")}。保留原图尾须定义；不把中位数当均值，不还原样本或合成评分。</p>
      </>}
      {preview?.baseline && <p>保留作者参考线「{preview.baseline.label}」：{preview.baseline.value}。它不是一条参评记录，也不参与综合分。Studio 先打开原值表；不覆盖旧副本、不在此处还原图库参考线图。</p>}
      {preview?.cumulative && <p>保留原累计分布口径：比例是“观测值小于或等于阈值的项数 ÷ 本次有值的项数”。本次已选 {checked.size} 项，{selectedMeasured} 项有值{selectedMeasured ? "，分母为 " + selectedMeasured : "，没有可计算的分母"}。缺测不补零，累计比例不写成原值，不计算综合分；Studio 先打开原值表。</p>}
      {preview?.rawTableAxes && <details><summary>原值列与优劣方向（不生成综合分）</summary><ul>
        {preview.rawTableAxes.map(axis=><li key={axis.label}>{axis.label} · {axis.unit??"单位未登记"} · {axis.better==="lower"?"越低越好":"越高越好"}</li>)}
      </ul></details>}
      {preview?.sourceKind === "share" && <p>仅复制组成原值与原总量登记，不把百分比当原值；缺成分和全零总量仍为未定义占比。</p>}
      {preview?.sourceKind === "heatmap" && <p>只带原值，不复制热图色阶或按列重算的归一化值。</p>}
      {preview?.sourceKind === "frontier" && <p>只复制原始观测点，包括被支配的点；不带入帕累托前沿、优势区域或当前轴范围。</p>}
      {preview?.sourceKind === "column" && <p>副本使用原模型名称和原始数值，不带入单柱颜色或显示别名。</p>}
      {preview?.sourceKind === "radar" && <p>副本先打开原值表。若切到 Studio 雷达，所选记录会按指标和优劣方向重新归一化，不沿用原图的共同刻度。</p>}
      {preview?.interval && <IntervalCopyDetails preview={preview} checked={checked} disabled={saving||!!completed} toggle={toggle} />}
      {preview && !preview.interval && !preview.relationship && (preview.roster.length > 6 ? <details>
        <summary>选择要复制的项（当前 {checked.size} 项）</summary><Roster items={preview.roster} checked={checked} disabled={saving||!!completed||!!pendingTimeline} toggle={toggle} timelineSource={Boolean(preview.protectedTimeline)} />
      </details> : <Roster items={preview.roster} checked={checked} disabled={saving||!!completed||!!pendingTimeline} toggle={toggle} timelineSource={Boolean(preview.protectedTimeline)} />)}
      {issue && <p role="alert">{issue}</p>}
      {pendingTimeline && <p role="status">尚未确认本次时序复制。只核对同一原时刻和框选，不再提交。</p>}
      {completed && <p role="status">副本已保存 · v{completed.version} · 记录 {completed.id.slice(-8)}</p>}
      <div className={ui.editableCopyActions}>
        <button type="button" className={styles.iconBtn} onClick={close} disabled={saving}>{pendingTimeline ? "暂不核对" : completed || !preview ? "关闭" : "取消"}</button>
        {pendingTimeline && <button type="button" className={styles.presetApplyBtn} disabled={saving}
          onClick={() => void verifyTimeline()}>只读核对本次创建</button>}
        {preview && !completed && !pendingTimeline && <button type="button" className={styles.presetApplyBtn} onClick={() => void save()}
          disabled={saving||!checked.size}>{saving ? "正在核对副本…" : legacyCopy ? "保留旧副本并另建" : "创建独立副本"}</button>}
        {completed && <button type="button" className={styles.presetApplyBtn} onClick={studio}>到 Studio 编辑副本</button>}
      </div>
    </dialog>
  </>;
}

function Roster({ items, checked, disabled, toggle, unclipped, explicit, timelineSource }: {
  items: Preview["roster"]; checked: ReadonlySet<number>; disabled: boolean;
  toggle: (index:number,on:boolean)=>void; unclipped?: true; explicit?: true; timelineSource?: boolean;
}) {
  return <ol className={ui.editableCopyRoster} aria-label={explicit ? "原图全部坐标记录" : "本次将复制的项"}
    style={unclipped ? { maxHeight: "none", overflow: "visible" } : undefined}>
    {items.map(row => {
      const selected = checked.has(row.index);
      const unavailable = row.unavailable?.length ? row.unavailable : undefined;
      const reason = unavailable ? "library-copy-xy-unavailable-" + row.index : undefined;
      return <li key={row.index}>
        <label>
          <input type="checkbox" disabled={disabled || !!unavailable || Boolean(explicit && !selected && checked.size >= relationshipSelectionLimit)}
            checked={selected} onChange={event=>toggle(row.index,event.target.checked)} aria-describedby={reason}
            aria-label={`${timelineSource?"系列首条原记录 ":"原图第 "}${row.index+1}${timelineSource?"":" 行"} · ${row.name} · ${row.provider}${row.group ? " · 系列：" + row.group : ""}`} />
          <span>{row.name} · {row.provider}{row.group && " · 系列：" + row.group}</span>
        </label><small>{timelineSource?"系列首条原记录 ":"原图第 "}{row.index + 1}{!timelineSource&&" 行"}{row.origin !== undefined && ` · 来源记录 ${row.origin}`} · {row.value}</small>
        {unavailable && <small id={reason}>不可选：含{unavailable.join("、")}，仅复制 X、Y 会丢失原信息。</small>}
      </li>;
    })}
  </ol>;
}

function relationshipCopyPreview(item: Item, library: string): Preview {
  const frozen = { ...item, body: { ...item.body } };
  const spec = readRelationshipEditableCopySource(frozen.body.document);
  const axes = ([
    { axis: "X" as const, label: spec.x.label, unit: spec.x.unit },
    { axis: "Y" as const, label: spec.y.label, unit: spec.y.unit },
  ]);
  const roster = editableRelationshipRoster(spec).map(row => {
    const point = spec.points[row.sourceIndex];
    return { index: row.sourceIndex, name: row.name, provider: row.provider, group: row.series, measured: true,
      value: axes.map(({ axis, unit }, i) => {
        const value = i === 0 ? row.x : row.y;
        return axis + "：" + (Object.is(value, -0) ? "-0" : String(value)) + (unit ? " " + unit : "");
      }).join(" · "),
      unavailable: row.unavailable.map(rule => rule.field === "samples" ? rule.label + " " + point.samples :
        rule.field === "order" ? rule.label + " " + point.order : rule.label),
    };
  });
  return { library, item, count: 0, excluded: 0, columns: 2, title: spec.title, sourceKind: spec.kind,
    axes, roster, relationship: { frozen } };
}

function RelationshipCopyDetails({ preview, checked, disabled, toggle }: {
  preview: Preview; checked: ReadonlySet<number>; disabled: boolean; toggle: (index: number, on: boolean) => void;
}) {
  const blocked = preview.roster.filter(row => row.unavailable?.length).length;
  const roster = <Roster items={preview.roster} checked={checked} disabled={disabled} toggle={toggle} unclipped explicit />;
  return <>
    <p>请勾选要复制的原始点，默认不选。共 {preview.roster.length} 项，{blocked} 项不可无损复制；原因见各原记录。一次最多选 {relationshipSelectionLimit} 项。</p>
    {preview.roster.length > 6 ? <details open>
      <summary>选择原始坐标记录（已选 {checked.size} 项）</summary>{roster}
    </details> : roster}
  </>;
}

function intervalCopyPreview(item: Item, library: string): Preview {
  const spec = readStrictIntervalGallerySource(item.body.document);
  const { payload, sourceIndices } = planEditableIntervalMatrixCopy(spec, undefined, (axis, index) => axis + "-preview-" + index);
  const frozen = { ...item, body: { ...item.body } };
  const format = spec.measure.format;
  return {
    library, item, count: sourceIndices.length, excluded: spec.rows.length - sourceIndices.length,
    title: spec.title, columns: payload.draft.spec.measures.length, sourceKind: "interval",
    interval: { frozen, measure: payload.intervalTransfer.sourceMeasure },
    roster: sourceIndices.map(index => {
      const row = spec.rows[index];
      return { index, name: row.name, provider: row.provider, measured: true,
        value: [
          "下界：" + formatExactValue(row.low, format), "主值：" + formatExactValue(row.value, format),
          "上界：" + formatExactValue(row.high, format), "样本数：" + (row.samples === null ? "—（缺测）" : row.samples),
          "原名次区间：" + row.rankRange,
        ].join(" · "),
      };
    }),
  };
}

export function IntervalEditableCopyDetails({ item, library, checked, disabled, toggle }: {
  item: Item; library: string; checked: ReadonlySet<number>; disabled: boolean; toggle: (index: number, on: boolean) => void;
}) {
  // Use the same captured-data presentation for independent rendering.
  return <IntervalCopyDetails preview={intervalCopyPreview(item, library)} checked={checked} disabled={disabled} toggle={toggle} />;
}

function IntervalCopyDetails({ preview, checked, disabled, toggle }: {
  preview: Preview; checked: ReadonlySet<number>; disabled: boolean; toggle: (index: number, on: boolean) => void;
}) {
  const measure = preview.interval?.measure;
  if (!measure) return null;
  const roster = <Roster items={preview.roster} checked={checked} disabled={disabled} toggle={toggle} unclipped />;
  return <>
    <p className={ui.editableCopySourceMetric}>原指标：<strong>{measure.label}</strong>
      {" · "}{measure.unit ?? "单位未登记"} · {measure.better === "lower" ? "越低越好" : "越高越好"}
      {" · "}{measure.scale === "log" ? "对数轴" : "线性轴"} · {measure.reversed ? "反向" : "正向"}</p>
    <p>四列保留下界、主值、上界与样本数。原名次区间随原记录保留，不重新排名；样本 0 不等于缺测。Studio 打开专用可编辑区间矩阵。</p>
    {preview.roster.length > 6 ? <details><summary>选择原区间记录（当前 {checked.size} 项）</summary>{roster}</details> : roster}
  </>;
}
