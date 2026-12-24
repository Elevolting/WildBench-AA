"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readBenchmarkEditionMatrixSource, type NativeBenchmarkEditions } from "../../../shared/charts/benchmark-edition-matrix-work";
import type { MetricRow } from "../../../shared/charts/chart-spec";
import { ProtectedMatrixSaveUnconfirmed } from "../studio/_matrix/studio-protected-matrix-transport";
import { prepareGalleryBenchmarkEditionCopy } from "./create-benchmark-edition-editable-copy";
import { GroupedGalleryCopyControl, type GroupedGalleryConfig, type GroupedGalleryProps } from "./grouped-gallery-copy-control";
import fieldStyles from "../editor-fields.module.css";

type Row = { firstObservation: number; total: 1; record: MetricRow };
type Pending = Awaited<ReturnType<typeof prepareGalleryBenchmarkEditionCopy>>;

function shown(value: number | null) { return value === null ? "—（未报告）" : String(value); }

export function BenchmarkEditionPairPicker({ native, version, picked, locked, reset, toggle }: {
  native: NativeBenchmarkEditions; version: number; picked: readonly number[]; locked: boolean;
  reset(): void; toggle(ordinal: number, value: boolean): void;
}) {
  const { spec } = native;
  useLayoutEffect(() => { reset(); }, [native, reset]);
  return <>
    <p>「{spec.title}」 · 工作库源图 v{version}。固定保留下面原定左右两版，不合并、不换分母或重算。</p>
    <fieldset className={fieldStyles.editorSection} disabled={locked} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
      <legend>固定原版与指标整对</legend>
      <ol aria-label="原定左右两版">
        {spec.editions.map((edition, side) => <li key={edition.label} data-benchmark-copy-edition={side + 1}>
          <strong>{side === 0 ? "左版" : "右版"}：{edition.label}</strong> · {edition.source}
          <p>{edition.protocol}</p><p>固定出处：{edition.referenceUrl}</p>
        </li>)}
      </ol>
      <p>每次勾选保留该指标在两版中的原定义及原单位。登记上限只用于图表，不表示样本分母相同。</p>
      {spec.editionMetrics.map((metric, i) => {
        const ordinal = i + 1, [left, right] = spec.measures.slice(i * 2, i * 2 + 2);
        return <div key={ordinal} data-benchmark-copy-pair={ordinal}>
          <label><input id={"benchmark-copy-pair-" + ordinal} type="checkbox" checked={picked.includes(ordinal)}
            onChange={event => toggle(ordinal, event.currentTarget.checked)} /> 指标整对 {ordinal} · {metric.label}（{metric.unit}）</label>
          <p>登记显示区间 0–{metric.maximum} · {left.better === "lower" ? "越低越好" : "越高越好"}</p>
          <p>{spec.editions[0].label}：{metric.definitions[0]}{left.unit ? " · 原单位 " + left.unit : ""}</p>
          <p>{spec.editions[1].label}：{metric.definitions[1]}{right.unit ? " · 原单位 " + right.unit : ""}</p>
        </div>;
      })}
    </fieldset>
    <p>请另勾选下面的可见原行。同名记录按原图序号分开。隐藏 {spec.rows.filter(row => row.hidden).length} 条，不提供复制。</p>
  </>;
}

function CopyInstance(props: GroupedGalleryProps) {
  const [pairs, setPairs] = useState<readonly number[]>([]);
  const [locked, setLocked] = useState(false);
  const lockedRef = useRef(false);
  const active = useRef<Pending | undefined>(undefined);
  const currentProbe = useRef<(() => boolean) | undefined>(undefined);
  const reset = useCallback(() => {
    if (lockedRef.current && active.current) return;
    currentProbe.current = undefined;
    active.current = undefined;
    lockedRef.current = false;
    setLocked(false);
    setPairs(previous => previous.length ? [] : previous);
  }, []);
  const toggle = useCallback((ordinal: number, value: boolean) => {
    if (lockedRef.current) return;
    setPairs(previous => value ? [...new Set([...previous, ordinal])].sort((a, b) => a - b) :
      previous.filter(i => i !== ordinal));
  }, []);
  const config = useMemo<GroupedGalleryConfig<"rows", NativeBenchmarkEditions, Row>>(() => ({
    marker: "benchmark-editions",
    title: "确认两版原值与完整指标对",
    initialMode: "rows",
    modes: [["rows", "按原图序号勾选可见记录"]],
    read: readBenchmarkEditionMatrixSource,
    describe: (native, version) => <BenchmarkEditionPairPicker native={native} version={version} picked={pairs} locked={locked} reset={reset} toggle={toggle} />,
    groups: ({ spec }) => spec.rows.flatMap((record, i) => record.hidden ? [] : [{ firstObservation: i + 1, total: 1, record }]),
    groupLabel: ({ firstObservation, record }) => <span data-benchmark-copy-row={firstObservation}>
      原图第 {firstObservation} 条 · {record.name} · {record.provider} · {record.group}
      {pairs.filter(i => i <= record.values.length / 2).map(i => <span key={i} style={{ display: "block", paddingInlineStart: ".4rem" }}>
        指标整对 {i}：左 {shown(record.values[(i - 1) * 2])} / 右 {shown(record.values[(i - 1) * 2 + 1])}
      </span>)}
    </span>,
    summary: (_, selected) => <p data-benchmark-copy-summary="">已选 {pairs.length} 个完整指标对、{selected} 条原行。0 为原值，未报告仍缺测。</p>,
    preview: ({ choice }) => {
      if (!pairs.length) throw new Error("请至少明确勾选一个完整指标对。");
      return <p>确认复制 {pairs.length} 对的原定左右版本、出处和原值，以及所选 {choice.firstObservations.length} 条原行。</p>;
    },
    async create({ library, item, choice }, stillCurrent) {
      if (!pairs.length || !choice.firstObservations.length || lockedRef.current) throw new Error("请核对本次完整指标对及原行。");
      lockedRef.current = true;
      setLocked(true);
      currentProbe.current = stillCurrent;
      try {
        active.current = await prepareGalleryBenchmarkEditionCopy({ library, item,
          selection: { editionOrdinals: [1, 2], metricOrdinals: pairs, rowOrdinals: choice.firstObservations },
        }, () => currentProbe.current?.() === true);
        const result = await active.current.commit();
        // The dialog still displays the receipt. A fresh captured native document clears this selection.
        active.current = undefined;
        return result;
      } catch (error) {
        if (!(error instanceof ProtectedMatrixSaveUnconfirmed)) {
          active.current = undefined; lockedRef.current = false; setLocked(false);
        }
        throw error;
      }
    },
    async verify(_selection, stillCurrent) {
      if (!active.current) throw new Error("没有本轮待核对操作，不会另建。");
      currentProbe.current = stillCurrent; // The exact earlier attempt, not a new source selection.
      const result = await active.current.verify();
      active.current = undefined;
      return result;
    },
    unconfirmed: error => error instanceof ProtectedMatrixSaveUnconfirmed,
  }), [locked, pairs, reset, toggle]);
  return <GroupedGalleryCopyControl {...props} config={config} />;
}

export function BenchmarkEditionGalleryCopyControl(props: GroupedGalleryProps) {
  return <CopyInstance key={JSON.stringify([props.library, props.base?.id])} {...props} />;
}
