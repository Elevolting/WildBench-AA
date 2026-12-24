"use client";

import { useRef, useState, type CSSProperties } from "react";
import { ChartDataDisclosure, ChartDataTable } from "./chart-data-table";
import { copyChartPng, exportChartPng } from "./chart-library/export-chart-png";
import { chartSurfaceTokens } from "./chart-theme";
import { ProviderMark } from "./chart-tooltip";
import { ModelAttributionMark } from "./model-attribution-mark";
import { providerBrand } from "./model-ranking";

const tokens = chartSurfaceTokens(false);
const dates = ["10-11", "10-18", "10-25", "11-01", "11-08", "11-15", "11-22", "11-29"] as const;
const brands = {
  deepseek: "DeepSeek", tencent: "Tencent", "z-ai": "Z.ai", openai: "OpenAI",
  anthropic: "Anthropic", minimax: "MiniMax", moonshotai: "Moonshot AI", nvidia: "NVIDIA",
} as const;
type Model = { name: string; provider: keyof typeof brands; volume: number; wow: number };
const models = [
  { name: "DeepSeek V4.1 Flash 1017", provider: "deepseek", volume: 100, wow: 54 },
  { name: "Hy4 flash *", provider: "tencent", volume: 26.6, wow: 47 },
  { name: "DeepSeek V4.1 Flash", provider: "deepseek", volume: 13.5, wow: -12 },
  { name: "GLM 5.3 Flash", provider: "z-ai", volume: 12, wow: -2 },
  { name: "GPT-6 Luna", provider: "openai", volume: 7.39, wow: -11 },
  { name: "Claude Opus 5.5", provider: "anthropic", volume: 6.55, wow: -6 },
  { name: "MiniMax M3.1 Flash", provider: "minimax", volume: 4.76, wow: 11 },
  { name: "Kimi K3.1 Pro", provider: "moonshotai", volume: 4.71, wow: 16 },
  { name: "GLM 5.3", provider: "z-ai", volume: 4.37, wow: 27 },
  { name: "Nemotron 3 Ultra (free)", provider: "nvidia", volume: 4.33, wow: 10 },
] as const satisfies readonly Model[];

function weeklyVolume(model: Model, index: number) {
  if (index === 7) return model.volume;
  const previous = model.volume / (1 + model.wow / 100);
  // Interpolate to W7 from an illustrative starting volume with damped growth.
  const start = previous / (1 + model.wow / 100) ** 2;
  return index === 6 ? previous : start + (previous - start) * index / 6;
}

const weeks = dates.map((date, index) => {
  const values = models.map(model => weeklyVolume(model, index));
  const total = values.reduce((sum, value) => sum + value, 0);
  const leaders = values.map((value, i) => ({ name: models[i].name, share: value / total * 100 }))
    .sort((a, b) => b.share - a.share).slice(0, 3);
  const bands = [...values.slice(0, 8), values[8] + values[9]];
  const edges = bands.reduce<number[]>((points, value) => [...points, points[points.length - 1] + value], [0]);
  return { date, total, leaders, edges, bands };
});

const modes = { share: "100% 市场份额", volume: "绝对 Token 量 (T)" } as const;
type Mode = keyof typeof modes;
const volumeLimit = Math.ceil(Math.max(...weeks.map(week => week.total)) / 40) * 40;
const left = 54, right = 932, top = 18, bottom = 302;
const step = (right - left) / (dates.length - 1);
const roundCoord = (value: number) => Math.round(value * 100) / 100;
const weekX = (i: number) => roundCoord(left + i * step);

type Point = { x: number; y: number };
function curve(points: readonly Point[]) {
  return points.map(({ x, y }, i) => {
    if (i === 0) return `${x} ${y}`;
    const prev = points[i - 1];
    const mid = roundCoord((prev.x + x) / 2);
    return `C${mid} ${prev.y} ${mid} ${y} ${x} ${y}`;
  }).join(" ");
}

function boundary(edge: number, mode: Mode) {
  return weeks.map((week, i) => ({
    x: weekX(i),
    y: roundCoord(bottom - (bottom - top) * week.edges[edge] / (mode === "share" ? week.total : volumeLimit)),
  }));
}

const button: CSSProperties = { border: `1px solid ${tokens.border}`, borderRadius: 6, padding: "6px 10px", background: tokens.surface, color: tokens.ink, fontSize: 13, cursor: "pointer" };
const wrap: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 };

export function OpenRouterShareCard() {
  const card = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<Mode>("share");
  const [weekIndex, setWeekIndex] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const week = weeks[weekIndex ?? 7];
  const active = hover ?? pinned;
  const bands = [...models.slice(0, 8).map((model, i) => ({
    name: model.name, color: providerBrand(brands[model.provider]).color,
    opacity: models.findIndex(row => row.provider === model.provider) === i ? 1 : 0.62,
  })), { name: "Other Top-10", color: tokens.muted, opacity: 1 }];

  async function save(action: (node: HTMLElement) => Promise<void>, success: string) {
    if (!card.current) throw new Error("OpenRouter chart is unavailable for export.");
    setBusy(true);
    setMessage("");
    try {
      await action(card.current);
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return <><section id="openrouter-share-card" ref={card} aria-labelledby="openrouter-title" style={{ minWidth: 0, border: `1px solid ${tokens.border}`, borderRadius: 12, background: tokens.surface, padding: "20px 24px", fontVariantNumeric: "tabular-nums", color: tokens.ink }}>
    <header style={{ ...wrap, alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
      <div>
        <h2 id="openrouter-title" style={{ margin: 0, fontFamily: tokens.headingFont, fontSize: 21, fontWeight: 500 }}>OpenRouter 周调用量与份额趋势</h2>
        <p style={{ margin: "4px 0 0", color: tokens.muted, fontSize: 13 }}>截至 2026-11-29 周实测（前 6 周为趋势插值参考）</p>
      </div>
      <div style={wrap} data-export-exclude="true">
        {(["share", "volume"] as const).map(key => <button type="button" key={key} id={`openrouter-mode-${key}`} aria-pressed={key === mode}
          style={{ ...button, background: key === mode ? tokens.ink : tokens.surface, color: key === mode ? tokens.surface : tokens.muted }}
          onClick={() => setMode(key)}>{modes[key]}</button>)}
        <button type="button" id="openrouter-export-png" style={button} disabled={busy} onClick={() => save(node => exportChartPng(node, `openrouter-${mode}-2026-11-29.png`, tokens.surface), "已导出 PNG")}>导出 PNG</button>
        <button type="button" id="openrouter-copy-png" style={button} disabled={busy} onClick={() => save(node => copyChartPng(node, tokens.surface), "已复制图片")}>复制图片</button>
      </div>
    </header>
    {message && <p role="status" data-export-exclude="true">{message}</p>}
    <div style={{ overflowX: "auto", marginTop: 12 }}>
      <svg viewBox="0 0 960 340" role="group" aria-label={modes[mode]} style={{ width: "100%", minWidth: 580, display: "block" }}>
        {bands.map((band, i) => <path key={band.name} id={`openrouter-band-${i}`}
          d={`M${curve(boundary(i + 1, mode))} L${curve(boundary(i, mode).reverse())} Z`}
          fill={band.color} fillOpacity={band.opacity} opacity={active === null || active === i ? 1 : 0.28} />)}
        {[0, 1, 2, 3, 4].map(tick => {
          const y = roundCoord(bottom - tick / 4 * (bottom - top));
          return <g key={tick}>
            <line x1={left} x2={right} y1={y} y2={y} stroke={tick ? tokens.grid : tokens.baseline} strokeDasharray={tick ? tokens.gridDash : undefined} />
            <text x={left - 8} y={roundCoord(y + 4)} fill={tokens.muted} fontSize={12} textAnchor="end">{tick / 4 * (mode === "share" ? 100 : volumeLimit)}{mode === "share" ? "%" : "T"}</text>
          </g>;
        })}
        {weekIndex !== null && <line x1={weekX(weekIndex)} x2={weekX(weekIndex)} y1={top} y2={bottom} stroke={tokens.ink} />}
        <g onPointerLeave={() => setWeekIndex(null)} onBlur={() => setWeekIndex(null)}>
          {weeks.map(({ date }, i) => {
            const start = roundCoord(Math.max(left, weekX(i) - step / 2));
            const end = roundCoord(Math.min(right, weekX(i) + step / 2));
            return <g key={date}>
              <text x={weekX(i)} y={327} textAnchor="middle" fontSize={12} fill={tokens.muted}>{date}</text>
              <rect id={`openrouter-week-${i + 1}`} x={start} y={top} width={roundCoord(end - start)} height={bottom - top}
                fill="transparent" role="img" tabIndex={0} aria-label={`W${i + 1} · ${date} · 合计 ${weeks[i].total.toFixed(2)}T`} onFocus={() => setWeekIndex(i)} onPointerEnter={() => setWeekIndex(i)} onPointerDown={() => setWeekIndex(i)} />
            </g>;
          })}
        </g>
      </svg>
    </div>
    <div id="openrouter-inspector" role="region" aria-label="当前周调用量与模型份额" tabIndex={0} aria-live="polite" style={{ display: "flex", alignItems: "center", gap: 12, height: 36, paddingInline: 10, whiteSpace: "nowrap", overflowX: "auto", overflowY: "hidden", background: tokens.subtleSurface, borderRadius: 6, fontSize: 12 }}>
      <strong>W{(weekIndex ?? 7) + 1} · {week.date}</strong><span>合计 {week.total.toFixed(2)}T</span>
      {week.leaders.map(({ name, share }, i) => <span key={name}>#{i + 1} {name} · {share.toFixed(1)}%</span>)}
    </div>
    <div role="group" aria-label="模型图例" style={{ ...wrap, gap: "3px 12px", marginBlock: 10 }}>
      {bands.map((band, i) => <button key={band.name} id={`openrouter-legend-${i}`} type="button" aria-pressed={pinned === i}
        style={{ ...button, ...wrap, border: 0, padding: "4px 2px", fontSize: 12, background: active === i ? tokens.subtleSurface : tokens.surface }}
        onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onClick={() => setPinned(current => current === i ? null : i)}>
        <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: band.color, opacity: band.opacity }} />{band.name}
      </button>)}
    </div>
    <h3 style={{ margin: "15px 0 5px", fontSize: 14 }}>11-29 周调用量 Top 10</h3>
    <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", columnGap: 20 }}>
      {models.map((model, i) => <li key={model.name} style={{ display: "grid", gridTemplateColumns: "26px 16px 1fr auto auto", alignItems: "center", gap: 6, paddingBlock: 7, borderTop: `1px solid ${tokens.border}`, fontSize: 12 }}>
        <span style={{ color: tokens.muted }}>#{i + 1}</span>
        <ModelAttributionMark model={{ name: model.name, provider: brands[model.provider] }} size={16}>
          <ProviderMark provider={brands[model.provider]} size={16} />
        </ModelAttributionMark>
        <span>{model.name}</span>
        <strong>{model.volume}T</strong><span aria-label={`周环比 ${model.wow}%`} style={{ textAlign: "center", minWidth: 42, padding: "2px 5px", borderRadius: 999, color: model.wow > 0 ? tokens.positive : tokens.negative, background: model.wow > 0 ? tokens.positiveBg : tokens.negativeBg }}>{model.wow > 0 ? "+" : ""}{model.wow}%</span>
      </li>)}
    </ol>
    <footer className="aaCardFoot" style={{ ...wrap, justifyContent: "space-between", gap: "4px 16px", marginTop: 16, paddingTop: 10, borderTop: `1px solid ${tokens.border}`, color: tokens.muted, fontSize: 12 }}>
      <a href="https://openrouter.ai/rankings?view=week">来源：OpenRouter 周榜 · 2026-11-29</a>
      <span>份额按当期榜单十个模型的各周总量计算 · 11-22 按公布环比反推</span>
    </footer>
  </section>
  <ChartDataDisclosure id="openrouter-data" title="OpenRouter 周调用量与份额趋势" source="OpenRouter 周榜 · 2026-11-29">
    <p>前六周为趋势插值，11 月 22 日按公布环比反推，11 月 29 日为榜单实测。最后两项合并为 Other Top-10。</p>
    <ChartDataTable caption={modes[mode] + " · 8 周 · 每周 10 个模型"}
      columns={["日期", "总量（T）", ...bands.map(band => band.name)]}
      rows={weeks.map(w => [w.date, w.total.toFixed(2), ...w.bands.map(value =>
        mode === "share" ? (value / w.total * 100).toFixed(2) + "%" : value.toFixed(2) + "T")])} />
  </ChartDataDisclosure></>;
}
