"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { aaTaskSnapshot } from "../../shared/catalog/aa-task-snapshot";
import { copyChartPng, exportChartPng } from "./chart-library/export-chart-png";
import { chartSurfaceTokens } from "./chart-theme";
import { ModelAttributionMark, visibleBasePublishers } from "./model-attribution-mark";
import { providerBrand } from "./model-ranking";
import { CenteredSvgModelAttribution, svgAttributionWidth } from "./svg-model-attribution";

const metrics = {
  cost: { tab: "Cost per Task", title: "Cost per Intelligence Index Task", axis: "Cost (USD)", subtitle: "Total API cost (USD) to run one task · Lower is better" },
  time: { tab: "Time per Task", title: "Time per Intelligence Index Task", axis: "Time (min)", subtitle: "Output tokens divided by end-to-end output speed (minutes) · Lower is better" },
  tokens: { tab: "Output Tokens per Task", title: "Output Tokens per Intelligence Index Task", axis: "Output Tokens (k)", subtitle: "Weighted average output tokens per task · Answer + Reasoning" },
} as const;
const tabs = ["cost", "time", "tokens"] as const;
type Metric = typeof tabs[number];
type Model = typeof aaTaskSnapshot[number];
type Name = Model["name"];
type Observation = { row: Model; value: number };
type ChartProps = { metric: Metric; observations: Observation[]; hoveredModel: Name | null; onHover: (name: Name | null) => void };

const allNames = aaTaskSnapshot.map(row => row.name);
const topNames = [...aaTaskSnapshot].sort((a, b) => b.rawIndex - a.rawIndex).slice(0, 12).map(row => row.name);
const apiNames = aaTaskSnapshot.filter((row: { publicApi: boolean | null }) => row.publicApi === true).map(row => row.name);
const tokens = chartSurfaceTokens(false);
const button: CSSProperties = { border: `1px solid ${tokens.border}`, background: tokens.surface, color: tokens.ink, fontVariantNumeric: "tabular-nums", padding: "6px 10px", borderRadius: 6, cursor: "pointer", fontSize: 13 };
const heading: CSSProperties = { fontFamily: tokens.headingFont, fontSize: 21, fontWeight: 500, color: tokens.ink, lineHeight: 1.3, margin: "18px 0 4px", letterSpacing: "-0.015em" };
const legend: CSSProperties = { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 16, color: tokens.muted, fontSize: 12, marginBlock: 10 };

function observationsFor(metric: Metric, selected: readonly Name[]): Observation[] {
  return aaTaskSnapshot.flatMap(row => {
    const value = metric === "cost" ? row.costUsd : metric === "time" ? row.rawMinutes : row.totalTokens / 1000;
    return selected.includes(row.name) && value !== null ? [{ row, value }] : [];
  }).sort((a, b) => a.value - b.value || b.row.rawIndex - a.row.rawIndex);
}

function formatMetric(metric: Metric, value: number) {
  if (metric === "cost") return `$${value.toFixed(2)}`;
  return metric === "time" ? value.toFixed(1) : `${Math.round(value)}k`;
}

function tooltip(metric: Metric, { row, value }: Observation) {
  return `${row.name} · Intelligence Index: ${row.rawIndex} · ${metrics[metric].axis}: ${value}`;
}

function roundCoord(n: number) {
  return Math.round(n * 100) / 100;
}

function MetricBars({ metric, observations, hoveredModel, onHover }: ChartProps) {
  const pattern = useId();
  const max = Math.max(...observations.map(item => item.value), 0) || 1;
  const baseline = 265;
  const slot = Math.max(38, ...observations.map(({ row }) => svgAttributionWidth(visibleBasePublishers(row).length, 16) + 4));
  const barWidth = 28;
  const leftPad = 62;
  const rightPad = 20;
  const scale = 235 / max;
  const width = Math.max(360, leftPad + observations.length * slot + rightPad);
  return <>
    {metric === "tokens" && <div style={legend}>
      <span>● Answer</span><span><b style={{ opacity: .72 }}>●</b> Reasoning</span>
      {observations.some(({ row }) => row.publicApi === false) && <span><i style={{ display: "inline-block", width: 12, height: 12, background: `repeating-linear-gradient(135deg,${tokens.muted} 0 3px,${tokens.surface} 3px 4px)` }} /> No publicly available API</span>}
    </div>}
    <div id="aa-suite-bars" role="region" tabIndex={0} aria-label={metrics[metric].title + " · 柱状图"} style={{ overflowX: "auto" }}>
      <svg fill={tokens.ink} role="img" aria-label={metrics[metric].title} width={width} height={435} style={{ display: "block", minWidth: width, width: "100%" }} viewBox={`0 0 ${width} 435`}>
        <defs><pattern id={pattern} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(40)">
          <path d="M0 0v6" stroke="#ffffff" strokeWidth="2" />
        </pattern></defs>
        {[0, 1, 2, 3, 4].map(tick => {
          const value = tick * max / 4;
          const y = roundCoord(baseline - value * scale);
          return <g key={tick}><path d={`M58 ${y}H${roundCoord(width - 14)}`} stroke={tick ? tokens.grid : tokens.baseline} strokeDasharray={tick ? tokens.gridDash : undefined} />
            <text x={50} y={roundCoord(y + 4)} fontSize={11} textAnchor="end" fill={tokens.muted}>{formatMetric(metric, value)}</text></g>;
        })}
        {observations.map(({ row, value }, i) => {
          const top = roundCoord(baseline - value * scale);
          const active = hoveredModel === row.name;
          const color = providerBrand(row.provider).color;
          const lowerHeight = roundCoord(row.reasoningK * scale);
          const upperHeight = roundCoord(baseline - top - lowerHeight);
          return <g key={row.name} transform={`translate(${roundCoord(leftPad + (i + .5) * slot)},0)`} opacity={hoveredModel && !active ? .45 : 1}
            onPointerEnter={() => onHover(row.name)} onPointerLeave={() => onHover(null)}>
            <title>{tooltip(metric, { row, value })}</title>
            <text y={roundCoord(top - 6)} textAnchor="middle" fontSize={10.5} fontWeight={600}>{formatMetric(metric, value)}</text>
            {metric === "tokens" ? <>
              <rect x={roundCoord(-barWidth / 2)} y={roundCoord(baseline - lowerHeight)} width={barWidth} height={lowerHeight} fill={color} opacity={.72} />
              <rect x={roundCoord(-barWidth / 2)} y={top} width={barWidth} height={upperHeight} fill={color} />
              {row.publicApi === false && <rect x={roundCoord(-barWidth / 2)} y={top} width={barWidth} height={roundCoord(baseline - top)} fill={`url(#${pattern})`} />}
              <g fill="#ffffff" fontWeight={600} fontSize={9.5} textAnchor="middle" dominantBaseline="central">
                {lowerHeight >= 15 && <text y={roundCoord(baseline - lowerHeight / 2)}>{Math.round(row.reasoningK)}k</text>}
                {upperHeight >= 15 && <text y={roundCoord(top + upperHeight / 2)}>{Math.round(row.answerK)}k</text>}
              </g>
            </> : <rect x={roundCoord(-barWidth / 2)} y={top} width={barWidth} height={roundCoord(baseline - top)} fill={color} />}
            {active && <rect x={roundCoord(-barWidth / 2)} y={top} width={barWidth} height={Math.min(3, Math.max(1, roundCoord(baseline - top)))} rx={1} fill="none" stroke={tokens.ink} pointerEvents="none" />}
            <CenteredSvgModelAttribution model={row} x={0} y={roundCoord(baseline + 5)} size={16} />
            <text transform={`translate(3,${roundCoord(baseline + 32)}) rotate(-60)`} textAnchor="end" fontSize={10}>{row.name}</text>
          </g>;
        })}
      </svg>
    </div>
  </>;
}

type Point = Observation & { x: number; y: number };
type Box = { x: number; y: number; w: number; h: number };

function intersects(a: Box, b: Box) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function scatterLabels(candidates: Point[], points: Point[]) {
  const occupied = points.map(({ x, y }) => ({ x: x - 8, y: y - 8, w: 16, h: 16 }));
  return candidates.map(point => {
    const w = roundCoord(point.row.name.length * 6.6 + 6);
    const slots: Box[] = [];
    for (let dy = -315; dy <= 315; dy += 15) {
      for (const x of [point.x + 10, point.x - w - 10, point.x - w / 2, 72, 950 - w]) {
        const y = point.y + dy - 7;
        if (x >= 68 && x + w <= 956 && y >= 6 && y + 15 < 346) slots.push({ x: roundCoord(x), y: roundCoord(y), w, h: 15 });
      }
    }
    const distance = (b: Box) => Math.hypot(Math.max(b.x - point.x, point.x - b.x - w, 0), b.y + 7 - point.y);
    const box = slots.sort((a, b) => distance(a) - distance(b)).find(slot => occupied.every(other => !intersects(slot, other)));
    if (!box) throw new Error(`No free scatter label position for ${point.row.name}`);
    occupied.push(box);
    return { point, box };
  });
}

function EfficiencyScatter({ metric, observations, hoveredModel, onHover }: ChartProps) {
  const hasZero = observations[0].value === 0;
  const logs = observations.filter(p => p.value > 0).map(p => Math.log10(p.value));
  const low = logs.length ? Math.min(...logs) - .08 : 0;
  const high = Math.max(low + .6, ...logs.map(log => log + .09));
  const left = hasZero ? 130 : 72;
  const logX = (log: number) => roundCoord(left + (log - low) / (high - low) * (938 - left));
  const x = (value: number) => value === 0 ? 72 : logX(Math.log10(value));
  const y = (index: number) => roundCoord(340 - index / 70 * 320);
  const points = observations.map(item => ({ ...item, x: x(item.value), y: y(item.row.rawIndex) }));
  const middle = Math.floor(points.length / 2);
  const median = (points[middle].value + points[Math.floor((points.length - 1) / 2)].value) / 2;
  const frontier = points.filter((point, i) => points.slice(0, i).every(previous => previous.row.rawIndex < point.row.rawIndex));
  const keyPoints = [...points].sort((a, b) => b.row.rawIndex - a.row.rawIndex).slice(0, 4);
  const activePoint = points.find(point => point.row.name === hoveredModel);
  const candidates = [...new Set([...frontier, ...keyPoints])];
  if (activePoint && !candidates.includes(activePoint)) candidates.push(activePoint);
  const labels = scatterLabels(candidates, points);
  const metricTicks = { cost: [.2, .5, 1, 2, 5, 10, 20], time: [2, 5, 10, 20, 50], tokens: [50, 100, 200] };
  const ticks = metricTicks[metric].filter(tick => logs.length && Math.log10(tick) >= low && Math.log10(tick) <= high);
  const title = `Intelligence Index vs. ${metrics[metric].tab}`;
  return <>
    <h3 style={heading}>{title}</h3>
    <div style={legend}><span><b style={{ color: tokens.focusArea }}>■</b> Most attractive quadrant</span>
      <span><span style={{ display: "inline-block", width: 20, verticalAlign: "middle", borderTop: `2px dotted ${tokens.frontier}` }} /> Pareto line</span></div>
    <div id="aa-suite-scatter" role="region" tabIndex={0} aria-label={title + " · 散点图"} style={{ overflowX: "auto" }}>
      <svg fill={tokens.ink} role="img" aria-label={title} viewBox="0 0 970 400" style={{ display: "block", width: "100%", minWidth: 720 }}>
      <rect x={62} y={20} width={roundCoord(x(median) - 62)} height={roundCoord(y(35) - 20)} fill={tokens.focusArea} />
      {[0, 10, 20, 30, 40, 50, 60, 70].map(tick => <g key={tick}>
        <line x1={62} x2={946} y1={y(tick)} y2={y(tick)} stroke={tick ? tokens.grid : tokens.baseline} strokeDasharray={tick ? tokens.gridDash : undefined} />
        <text x={51} y={roundCoord(y(tick) + 4)} fontSize={11} textAnchor="end" fill={tokens.muted}>{tick}</text>
      </g>)}
      {hasZero && <g><path d="M100 20V340" stroke={tokens.grid} strokeDasharray={tokens.gridDash} /><text x={72} y={361} textAnchor="middle" fontSize={11}>$0</text></g>}
      {ticks.map(tick => <g key={tick}><line x1={x(tick)} x2={x(tick)} y1={20} y2={345} stroke={tokens.grid} />
        <text x={x(tick)} y={361} textAnchor="middle" fontSize={11} fill={tokens.muted}>{metric === "cost" ? `$${tick}` : `${tick}${metric === "time" ? "m" : "k"}`}</text></g>)}
      <text x={505} y={388} fontSize={13} textAnchor="middle">{metrics[metric].axis} · log scale</text>
      <text transform="translate(19,180) rotate(-90)" fontSize={13} textAnchor="middle">Intelligence Index</text>
      <polyline points={frontier.map(p => `${p.x},${p.y}`).join(" ")} stroke={tokens.frontier} strokeWidth={2} strokeDasharray="2 5" fill="none" />
      {labels.map(({ point, box }) => <g key={point.row.name} pointerEvents="none">
        <line x1={point.x} y1={point.y} x2={roundCoord(Math.max(box.x, Math.min(point.x, box.x + box.w)))} y2={roundCoord(box.y + 7)} stroke={tokens.baseline} />
        <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={point === activePoint ? 7 : 3} stroke={point === activePoint ? tokens.ink : "none"} fill={tokens.surface} fillOpacity={.94} />
        <text x={roundCoord(box.x + 3)} y={roundCoord(box.y + 11)} textLength={roundCoord(box.w - 6)} lengthAdjust="spacingAndGlyphs" fontSize={11}>{point.row.name}</text>
      </g>)}
      {points.map(p => <circle key={p.row.name} cx={p.x} cy={p.y} r={p === activePoint ? 8 : 5.5} stroke={p === activePoint ? tokens.ink : tokens.surface}
        onPointerEnter={() => onHover(p.row.name)} onPointerLeave={() => onHover(null)} strokeWidth={1.5} fill={providerBrand(p.row.provider).color}>
        <title>{tooltip(metric, p)}</title></circle>)}
    </svg></div>
  </>;
}

export function AaTaskSuiteCard() {
  const [metric, setMetric] = useState<Metric>("cost");
  const [selected, setSelected] = useState<readonly Name[]>(allNames);
  const [open, setOpen] = useState(false);
  const [hoveredModel, setHoveredModel] = useState<Name | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copying" | "copied">("idle");
  useEffect(() => {
    if (copyState !== "copied") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [copyState]);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const card = useRef<HTMLElement>(null);
  const cohortButton = useRef<HTMLButtonElement>(null);
  const observations = observationsFor(metric, selected);
  const inspected = observations.find(({ row }) => row.name === hoveredModel);

  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>) {
    const index = tabs.indexOf(metric);
    const next = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setMetric(tabs[next]);
    document.getElementById(`aa-suite-tab-${tabs[next]}`)?.focus();
  }

  async function copy() {
    if (!card.current) throw new Error("Task efficiency card is unavailable for copying.");
    setCopyState("copying");
    setError("");
    try {
      await copyChartPng(card.current, "#ffffff");
      setCopyState("copied");
    } catch (cause) {
      setCopyState("idle");
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function download() {
    if (!card.current) throw new Error("Task efficiency card is unavailable for export.");
    setExporting(true);
    setError("");
    try {
      await exportChartPng(card.current, `aa-task-${metric}-2026-11.png`, "#ffffff");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setExporting(false);
    }
  }

  return <section ref={card} aria-label="Task efficiency" style={{ minWidth: 0, border: `1px solid ${tokens.border}`, borderRadius: 12, background: tokens.surface, fontVariantNumeric: "tabular-nums", padding: "20px 24px", color: tokens.ink }}>
    <header data-export-exclude="true" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, borderBottom: `1px solid ${tokens.border}`, paddingBottom: 9 }}>
      <div role="tablist" aria-label="Task metric" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {tabs.map(key => <button key={key} id={`aa-suite-tab-${key}`} role="tab" type="button" aria-selected={metric === key} aria-controls="aa-suite-charts"
          tabIndex={metric === key ? 0 : -1} onKeyDown={navigateTabs} onClick={() => setMetric(key)}
          style={{ ...button, border: "none", padding: "7px 14px", borderRadius: 7, background: metric === key ? tokens.subtleSurface : "transparent", color: metric === key ? tokens.ink : tokens.muted, fontWeight: metric === key ? 600 : 500 }}>{metrics[key].tab}</button>)}
      </div>
      <div style={{ display: "flex", gap: 7 }}>
        <button id="aa-suite-cohort-btn" ref={cohortButton} type="button" aria-expanded={open} aria-controls="aa-suite-cohort" style={button}
          onClick={() => setOpen(value => !value)}>{selected.length} of {aaTaskSnapshot.length} models</button>
        <button id="aa-suite-export-png" data-export-exclude="true" type="button" disabled={exporting || copyState === "copying"} style={button} onClick={download}>{exporting ? "导出中…" : "导出 PNG"}</button>
        <button id="aa-suite-copy-png" data-export-exclude="true" type="button" disabled={exporting || copyState === "copying"} style={button} onClick={copy}>
          {copyState === "copied" ? "已复制" : copyState === "copying" ? "复制中…" : "复制图片"}
        </button>
      </div>
    </header>
    {error && <p role="alert" data-export-exclude="true">{error}</p>}
    <div id="aa-suite-cohort" hidden={!open} data-export-exclude="true" onKeyDown={event => {
      if (event.key === "Escape") { setOpen(false); cohortButton.current?.focus(); }
    }} style={{ marginTop: 10, padding: 12, border: `1px solid ${tokens.border}`, borderRadius: 8 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
        {([{ id: "all", label: "全部 29 模型", names: allNames }, { id: "top", label: "Top 12 前沿", names: topNames },
          { id: "api", label: "仅公开 API", names: apiNames }] as const).map(preset =>
          <button key={preset.id} type="button" id={`aa-suite-preset-${preset.id}`} style={button} onClick={() => setSelected(preset.names)}>{preset.label}{preset.id === "api" && `（${apiNames.length}）`}</button>)}
      </div>
      {apiNames.length === 0 && <p style={{ fontSize: 12, color: tokens.muted }}>该快照暂无确认提供公开 API 的模型。API 状态未知的模型可手动选择。</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,220px),1fr))", gap: 6, maxHeight: 250, overflowY: "auto" }}>
        {aaTaskSnapshot.map((row, i) => <label key={row.name} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
          <input type="checkbox" id={`aa-suite-model-${i}`} checked={selected.includes(row.name)}
            onChange={() => setSelected(current => current.includes(row.name) ? current.filter(name => name !== row.name) : [...current, row.name])} />{row.name}
        </label>)}
      </div>
    </div>
    <div role="tabpanel" tabIndex={0} id="aa-suite-charts" aria-labelledby={`aa-suite-tab-${metric}`}>
      <h2 style={heading}>{metrics[metric].title}</h2>
      <p style={{ color: tokens.muted, fontSize: 13, margin: "0 0 15px" }}>{metrics[metric].subtitle}</p>
      <div id="aa-suite-inspector" data-export-exclude="true" role="region" aria-label="模型效率明细"
        tabIndex={inspected ? 0 : undefined} style={{ display: "flex", alignItems: "center", height: 30, overflowX: "auto", overflowY: "hidden", whiteSpace: "nowrap", fontSize: 12 }}>
        {inspected ? <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 9px", borderRadius: 999, background: tokens.subtleSurface }}>
          <ModelAttributionMark model={inspected.row} size={15} />
          <strong>{inspected.row.name}</strong> · Index {inspected.row.rawIndex.toFixed(1)} · {formatMetric(metric, inspected.value)}{metric === "time" && " min"}
          {metric === "tokens" && ` (${Math.round(inspected.row.answerK)}k Answer + ${Math.round(inspected.row.reasoningK)}k Reasoning)`}
        </span> : <span style={{ color: tokens.muted }}>悬停柱条或散点可跨图联动高亮</span>}
      </div>
      {observations.length ? <>
        <MetricBars metric={metric} observations={observations} hoveredModel={hoveredModel} onHover={setHoveredModel} />
        <div style={{ borderTop: `1px solid ${tokens.border}` }}><EfficiencyScatter metric={metric} observations={observations} hoveredModel={hoveredModel} onHover={setHoveredModel} /></div>
      </> : <p role="status">{selected.length ? "No observations for this metric in the selected cohort." : "Select a model to see its task efficiency."}</p>}
    </div>
    <footer className="aaCardFoot" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "4px 16px", marginTop: 16, paddingTop: 10, borderTop: `1px solid ${tokens.border}`, color: tokens.muted, fontSize: 12 }}>
      <span>来源：Artificial Analysis 公开实测快照 · 2026-11</span>
      <span>{aaTaskSnapshot.length} 模型效率对比 · 模型排榜工作台</span>
    </footer>
  </section>;
}

export default AaTaskSuiteCard;
