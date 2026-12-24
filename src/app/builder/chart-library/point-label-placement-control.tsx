"use client";

import { useState } from "react";
import type { PlotPoint } from "../../../shared/charts/chart-spec";
import { POINT_LABEL_LIMIT, editablePointLabels, type PointLabelOffset } from "../../../shared/charts/point-label-offsets";

const zero = { dx: 0, dy: 0 };
const bound = (n: number) => Math.max(-1000, Math.min(1000, n));
const directions = [["向左", -20, 0], ["向右", 20, 0], ["向上", 0, -20], ["向下", 0, 20]] as const;

export function PointLabelPlacementControl({ points, value, disabled, commit }: {
  points: readonly PlotPoint[];
  value?: readonly PointLabelOffset[];
  disabled: boolean;
  commit: (next: PointLabelOffset[] | undefined) => void;
}) {
  const targets = editablePointLabels(points);
  const [key, setKey] = useState("");
  const [drafts, setDrafts] = useState<Record<string, {dx: number;dy: number}>>({});
  const selected = targets.find(item => item.key === key);
  const stored = value?.find(item => item.key === key);
  const draft = drafts[key] ?? stored ?? zero;
  const dirty = key in drafts;
  const atLimit = !stored && (value?.length ?? 0) >= POINT_LABEL_LIMIT;
  const clearDraft = () => setDrafts(prev => {
    const next = { ...prev }; delete next[key]; return next;
  });
  const apply = (placement?: typeof zero) => {
    if (!selected?.key) return;
    const rest = (value ?? []).filter(item => item.key !== key);
    const next = placement ? [...rest, { key, ...placement }] : rest;
    commit(next.length > 0 ? next : undefined);
    clearDraft();
  };

  return <details id="library-point-label-placements" data-export-exclude="true">
    <summary>逐个移动点标签</summary>
    <fieldset disabled={disabled}>
      <legend>不移动数据点，只调整文字</legend>
      <label>选择标签 <select value={selected?.key ?? ""} onChange={event => setKey(event.target.value)}>
        <option value="">选择观察点</option>
        {targets.map(({ point, key: id }, index) => <option key={id ?? `repeat-${index}`} value={id ?? `repeat-${index}`} disabled={!id}>
          {point.name} · {point.provider} · {point.series} · {point.x} / {point.y}{point.order === undefined ? "" : ` · 顺序 ${point.order}`}{id ? "" : " · 完全重复"}
        </option>)}
      </select></label>
      <p role="status">横向 {draft.dx / 10}% · 纵向 {draft.dy / 10}%{dirty ? " · 未保存" : stored ? " · 已应用" : " · 自动定位"}</p>
      {atLimit && <p>已固定 {POINT_LABEL_LIMIT} 个标签。恢复一个标签的自动定位后可固定其它标签。</p>}
      <div role="group" aria-label="移动当前标签">
        {directions.map(([name, dx, dy]) => <button type="button" key={name} disabled={!selected?.key}
          onClick={() => setDrafts(prev => {
            const current = prev[key] ?? stored ?? zero;
            return { ...prev, [key]: { dx: bound(current.dx + dx), dy: bound(current.dy + dy) } };
          })}>{name}</button>)}
      </div>
      <button type="button" disabled={!selected?.key || !dirty || atLimit} onClick={() => apply(draft)}>应用标签位置</button>
      <button type="button" disabled={!dirty} onClick={clearDraft}>取消调整</button>
      <button type="button" disabled={!stored} onClick={() => apply()}>恢复自动定位</button>
    </fieldset>
  </details>;
}
