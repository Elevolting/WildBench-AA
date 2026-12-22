import { forwardRef } from "react";
import { timelineSnapshotUtc, type TimelineSnapshotCodec } from "../../../../shared/matrix-timeline-snapshot";
import { timelinePanelRows, timelinePanelValue } from "./studio-timeline-panel-model";
import paint from "./studio-timeline-protected-panel.module.css";

/** The same saved figure is visible in Studio and rendered by the real PNG exporter. */
export const StudioTimelineFigure = forwardRef<HTMLElement, { snapshot: TimelineSnapshotCodec }>(function StudioTimelineFigure({ snapshot }, ref) {
  const { draft, capture } = snapshot;
  const axis = draft.spec.measures[0];
  const utc = timelineSnapshotUtc(capture);
  const rows = timelinePanelRows(snapshot).filter(({ row }) => !row.hidden);
  return <article ref={ref} id="studio-timeline-preview" className={paint.figure} aria-label="已保存的时序快照预览">
    <header className={paint.figureHead}>
      <h2>{draft.spec.title}</h2>
      <p data-studio-timeline-author="">{draft.spec.description}</p>
      <p>来源：{draft.spec.source}{draft.spec.referenceUrl !== "#" && <> · {draft.spec.referenceUrl}</>}</p>
      <p className={paint.utc}><strong>原始快照时刻：</strong><time dateTime={utc}>{utc}</time>（UTC）</p>
      <p>原图：{capture.sourceKind === "line" ? "日期折线" : "数值阶梯"} · 日期轴：{capture.dateAxis.label}
        {capture.dateAxis.unit ? " · " + capture.dateAxis.unit : ""}</p>
      <p>数值轴：{axis.label} · {axis.unit ?? "单位未注明"} · {axis.better === "lower" ? "越低越好" : "越高越好"}
        {" · "}{axis.scale === "log" ? "对数轴" : "线性轴"} · {axis.reversed ? "反向" : "正向"}</p>
      <p>原值不随编辑更改。只记录该时刻的实际观测，不插值、不沿用前值。</p>
    </header>
    <div className={paint.rows}>
      {rows.map(({ id, row, origin, value }) => <section key={id} className={paint.record}>
        <p className={paint.recordName}><strong>{row.name}</strong> · {row.provider} · 系列 {origin.series}</p>
        <p className={paint.sourceMark}>系列首条：第 {origin.firstObservation} 条 · {origin.sourceObservation === null
          ? "此时刻没有原观测" : "此时刻原观测第 " + origin.sourceObservation + " 条"}</p>
        <div className={paint.paired}>
          <span>原始值 <strong data-studio-timeline-original={origin.firstObservation}>
            {timelinePanelValue(origin.originalValue, axis.format)}</strong></span>
          <span>当前值 <strong data-studio-timeline-current={origin.firstObservation}>
            {timelinePanelValue(value, axis.format)}</strong></span>
        </div>
      </section>)}
      {!rows.length && <p>没有可见系列。</p>}
    </div>
  </article>;
});
