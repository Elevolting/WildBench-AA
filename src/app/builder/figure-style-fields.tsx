import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { paints, type FigureLayoutKey, figureLimits, figurePresets, seriesPaint, type FigureStyle, type FigureSeries, type FigureChannel } from "../../shared/figure-style";
import { ChoiceSelect } from "./choice-select";
import { takesChannel, type FigureMode } from "./figure-scope";
import { figureRowSlots, figureRows } from "./figure-paint";
import { useUnsavedWarning } from "./use-unsaved-warning";
import ui from "./figure-style-editor.module.css";

export type { FigureMode } from "./figure-scope";
export type StyleTarget = {
  id: string;
  label: string;
  /** Keep every stable slot even when a filter or comparison excludes this row. */
  offPlot?: string;
  /** Before a style is applied, use the original row as rendered. */
  originalColor?: string;
  /** An existing manual row color or a marker independent of the series palette. */
  pinnedColor?: string | null;
  /** Legacy keys too long for a single-item override still own a palette slot. */
  paletteOnly?: boolean;
  /** A palette-only key in the renderer, not a bindable series. */
  paletteRole?: "类别" | "模型" | "基准" | "厂商" | "系列";
};
const classic = figurePresets[0].style;

function Reset({ label, reset, title = "复位" + label }: { label: string; reset: () => void; title?: string }) {
  return <button type="button" className={ui.reset} title={title} aria-label={title}
    onClick={reset}><RotateCcw aria-hidden size={14} /></button>;
}

// A click on the visible edge of a clipped input does not reveal its text.
// Also reveal the inline hint once, without scrolling on every keystroke.
function revealColor(input: HTMLInputElement) {
  requestAnimationFrame(() => {
    if (document.activeElement === input) input.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}

function Paint({ id, label, value, change, reset, resetTitle, hint, locked }: {
  id: string; label: string; value: string; change: (v: string) => void; reset?: () => void; resetTitle?: string; hint?: string; locked?: boolean;
}) {
  const [partial, setPartial] = useState<string>();
  // A half-entered hex value lives only in the input, not in the validated work style.
  useUnsavedWarning(partial !== undefined);
  function update(raw: string) {
    if (!/^#[a-f\d]{6}$/i.test(raw)) { setPartial(raw); return; }
    setPartial(undefined);
    change(raw.toLowerCase());
  }
  const description = hint ? "figure-" + id + "-target" : undefined;
  const error = partial !== undefined ? "figure-" + id + "-error" : undefined;
  const help = [error, description].filter(Boolean).join(" ") || undefined;
  return <div className={ui.paint}>
    <label htmlFor={"figure-" + id}>{label}</label>
    <input type="color" value={value} disabled={locked} aria-label={label + "取色"} aria-describedby={description} onChange={e => update(e.target.value)} />
    <input type="text" id={"figure-" + id} disabled={locked} aria-describedby={help} value={partial ?? value} autoComplete="off" spellCheck={false}
      required pattern="#[a-fA-F0-9]{6}" title="请输入 # 与六位十六进制色值" aria-invalid={partial !== undefined}
      onFocus={e => revealColor(e.currentTarget)}
      onChange={e => {
        if (partial === undefined && !e.currentTarget.validity.valid) revealColor(e.currentTarget);
        update(e.currentTarget.value);
      }} />
    {reset && <Reset label={label} title={resetTitle} reset={() => { setPartial(undefined); reset(); }} />}
    {error && <small id={error}>请输入 # 与六位色值，如 #8842fd。</small>}
    {hint && <p className={ui.slot} id={description} data-palette-target={id.startsWith("palette-") ? "" : undefined}>{hint}</p>}
  </div>;
}

const colors = {
  positive: "领先", neutral: "持平", negative: "落后", distribution: "分布条",
  background: "背景", text: "文字", grid: "网格与分隔线", accent: "强调色",
};
const lines = [["auto", "自动"], ["solid", "实线"], ["dashed", "虚线"], ["dotted", "点线"]] as const;
const points = [["auto", "自动"], ["circle", "圆点"], ["square", "方块"], ["diamond", "菱形"]] as const;

function Pick<T extends string>({ id, label, value, options, change, reset }: {
  id: string; label: string; value: T; options: readonly (readonly [T, string])[];
  change: (v: T) => void; reset?: () => void;
}) {
  return <div className={ui.pick}><span>{label}</span>
    <ChoiceSelect id={"figure-" + id} aria-label={label} value={value}
      options={options.map(([key, text]) => ({ value: key, label: text }))} onChange={key => change(key as T)} />
    {reset && <Reset label={label} reset={reset} />}
  </div>;
}

interface FieldsProps {
  draft?: FigureStyle;
  resetField: (key: FigureChannel) => void;
  mode: FigureMode;
  paletteLabels?: readonly string[];
  rows?: readonly StyleTarget[];
  series?: readonly StyleTarget[];
  style: FigureStyle;
  valid: () => boolean;
  patch: (diff: Partial<FigureStyle>) => void;
}
// The same stable roster used by the artwork, not the current visible subset.
// Reserve a series' slot even when an explicit color currently takes priority.
function paletteTargets(series: readonly StyleTarget[], style: FigureStyle) {
  const targets = style.palette.map(() => ({ assigned: [] as string[], pinned: [] as string[] }));
  const pinned = new Set(series[0]?.paletteRole ? [] : style.series?.filter(item => item.color).map(item => item.id));
  const labels = new Map(series.map(item => [item.id, item.label]));
  [...labels.keys()].sort().forEach((id, i) => {
    const slot = targets[i % targets.length];
    (pinned.has(id) ? slot.pinned : slot.assigned).push(labels.get(id) || "未命名系列");
  });
  const names = (list: string[]) => list.length > 2 ? list[0] + " 等 " + list.length + " 项" : list.join("、");
  return targets.map(({ assigned, pinned }) => [
    assigned.length ? names(assigned) : "",
    pinned.length ? names(pinned) + "（已单独设色）" : "",
  ].filter(Boolean).join("；") || "本图未分配，可留给其他作品");
}

export function FigureStyleFields({ draft, resetField, mode, paletteLabels, rows = [], series = [], style, valid, patch }: FieldsProps) {
  const active = paints(draft, "palette");
  // For a status/position palette, let the author address one role at a
  // time. Expand a short repeating palette without losing any unused colors.
  const visiblePalette = paletteLabels?.map((_, i) => style.palette[i % style.palette.length]) ?? style.palette;
  const [rowKey, chooseRow] = useState("");
  const [seriesKey, chooseSeries] = useState("");
  const row = rows.find(item => item.id === rowKey) ?? rows.find(item => !item.offPlot) ?? rows[0];
  const role = series[0]?.paletteRole;
  const choices = series.filter(item => !item.paletteOnly);
  const group = choices.find(item => item.id === seriesKey) ?? choices[0];
  const rowSlots = !paletteLabels && !series.length && rows.length > 0 && takesChannel(mode, "palette");
  const targets = rowSlots ? figureRowSlots(style, rows)
    : !paletteLabels && series.length ? paletteTargets(series, style) : undefined;
  const overrides = style.series?.find(item => item.id === group?.id);
  const paint = group && seriesPaint(style, group.id, series.map(item => item.id), { dash: "solid", symbol: "circle" });
  const ink = style.rowColors?.find(item => item.id === row?.id)?.color;
  const inherited = row && (active ? row.pinnedColor : row.originalColor);
  const swatch = row && (ink ?? inherited ?? figureRows(style, rows.map(item => item.id)).colors.get(row.id));
  function recolor(color?: string) {
    if (!color && !ink) return;
    const others = style.rowColors?.filter(item => item.id !== row.id) ?? [];
    patch({ rowColors: color ? [...others, { id: row.id, color }] : others.length ? others : undefined });
  }
  function editSeries(edit: Partial<FigureSeries>) {
    if (!overrides && !Object.values(edit).some(Boolean)) return;
    const others = style.series?.filter(item => item.id !== group.id) ?? [];
    const next = { id: group.id, ...overrides, ...edit };
    if (next.color || next.lineStyle || next.pointShape) others.push(next);
    patch({ series: others.length ? others : undefined });
  }
  function colorField(key: keyof typeof colors, label: string = colors[key]) {
    return <Paint id={key} label={label} value={style[key]} change={v => patch({ [key]: v })}
      reset={() => resetField(key)} />;
  }
  function slider(key: FigureLayoutKey, label: string) {
    const [min, max] = figureLimits[key];
    const automatic = !paints(draft, key);
    const value = automatic ? "自动" : style[key] + " px";
    const status = automatic ? "自动，随当前图。调整起点 " + style[key] + " px" : value;
    return <div className={ui.slider}>
      <label htmlFor={"figure-" + key}>{label}</label>
      <input id={"figure-" + key} type="range" min={min} max={max} value={style[key]} aria-valuetext={status}
        aria-describedby="figure-layout-note"
        onChange={e => patch({ [key]: Number(e.target.value) })} />
      <output htmlFor={"figure-" + key} title={status}>{value}</output>
      <Reset label={label} reset={() => resetField(key)} />
    </div>;
  }
  const bars = takesChannel(mode, "barWidth");
  return <>
    <section className={ui.section}>
      <h3>图表配色</h3>
      {mode === "gap" && <>{colorField("positive")}{colorField("neutral")}{colorField("negative")}</>}
      {takesChannel(mode, "distribution") && colorField("distribution")}
      {mode === "heatmap" && <>
        {colorField("positive", "高值")}{colorField("neutral", "中间值")}{colorField("negative", "低值")}
        <p>色阶按每列归一化值渐变，不改变原值或指标方向。</p>
      </>}
      {mode === "correlation" && <>{colorField("positive", "正相关")}{colorField("negative", "负相关")}</>}
      {colorField("background")}{colorField("text")}{colorField("accent")}
      {takesChannel(mode, "grid") && colorField("grid")}
    </section>
    {takesChannel(mode, "palette") && <details className={ui.section}>
      <summary>整图色板 · {paletteLabels ? visiblePalette.length + " 个色位" : style.palette.length + " 色"}</summary>
      {paletteLabels && <p>本图按下列含义取色，不按模型行取色。修改整图色板也会影响本作品的其他视图，单行覆盖保留。</p>}
      {targets && role && <p>按{role}分配色位，暂未显示的项目也保留位置。{!active && "修改任一色位会启用整图色板。"}</p>}
      {rowSlots && <p>按作品中的全部行分配色位，未显示或已单独设色的行保留位置。{!active && "改动色位后启用整图色板。"}</p>}
      {targets && !rowSlots && !role && <p>{!active && "整图色板尚未启用。修改色板启用后，所有未单独设色的系列都会跟随色板。"}
        色位按全部系列分配，含暂未显示的系列。{choices.length > 0 && "只改一条请用「单系列覆盖」。"}
        {choices.length < series.length && "部分旧系列标识不支持单独设色。"}</p>}
      {active && <p>单个色位可恢复 AA 对应色。「复位色板」改回作品原配色，保留单行和单系列覆盖。</p>}
      {visiblePalette.map((color, i) => {
        const overwrite = (v: string) => {
          const complete = visiblePalette.length > style.palette.length ? visiblePalette : style.palette;
          patch({ palette: complete.map((c, j) => i === j ? v : c) });
        };
        return <Paint key={i} id={"palette-" + i} label={paletteLabels?.[i] ?? "色位 " + (i + 1)} hint={targets?.[i]} value={color} change={overwrite}
          resetTitle={active ? "恢复 AA 第 " + (i % classic.palette.length + 1) + " 色" : undefined}
          reset={() => { if (active) overwrite(classic.palette[i % classic.palette.length]); }} />;
      })}
      <div className={ui.actions}>
        <button type="button" onClick={() => { if (valid()) resetField("palette"); }}>复位色板</button>
        {!paletteLabels && <button type="button" disabled={style.palette.length >= figureLimits.palette[1]}
          onClick={() => patch({ palette: [...style.palette, style.accent] })}>添加颜色</button>}
        {!paletteLabels && <button type="button" disabled={style.palette.length <= 1}
          onClick={() => { if (valid()) patch({ palette: style.palette.slice(0, -1) }); }}>移除末色</button>}
      </div>
    </details>}
    {row && <section className={ui.section}>
      <h3>单行覆盖</h3>
      <Pick id="row" label="目标行" value={row.id} options={rows.map(item => [item.id, item.offPlot ? "未显示 · " + item.label : item.label])} change={id => { if (valid()) chooseRow(id); }} />
      <Paint key={row.id} id="row-color" label="行色" value={swatch ?? style.accent}
        locked={Boolean(row.offPlot)} hint={row.offPlot ? "当前图未显示此行的色标。" + row.offPlot : undefined}
        change={recolor} reset={row.offPlot && !ink ? undefined : () => recolor()} />
      {(!row.offPlot || ink) && <p>{ink ? "已单独改色，复位后使用原行色或色板。" : "显示当前行色，修改后仅覆盖这一行。"}
        {mode === "gap" && "此处只改名称旁的标记，条形按领先、持平和落后配色。"}</p>}
    </section>}
    {takesChannel(mode, "pointShape") && <section className={ui.section}>
      <h3>系列样式</h3>
      {active && (series.length > style.palette.length || new Set(style.palette).size < style.palette.length) &&
        <p>色位重复时，自动选项会用不同{mode === "series" ? "线型和" : ""}点形辅助区分。手动设置优先。</p>}
      {takesChannel(mode, "lineStyle") && <Pick id="lineStyle" label="线型" value={style.lineStyle} options={lines}
        change={lineStyle => patch({ lineStyle })} reset={() => resetField("lineStyle")} />}
      <Pick id="pointShape" label="点形" value={style.pointShape} options={points}
        change={pointShape => patch({ pointShape })} reset={() => resetField("pointShape")} />
      <Pick id="legend" label="图例" value={style.legend} options={[["top", "顶部"], ["bottom", "底部"], ["hidden", "隐藏"]]}
        change={legend => patch({ legend })} reset={() => resetField("legend")} />
      {group && paint && <>
        <h3>单系列覆盖</h3>
        <Pick id="series" label="目标系列" value={group.id} options={choices.map(item => [item.id, item.label])} change={id => { if (valid()) chooseSeries(id); }} />
        <Paint key={group.id} id="series-color" label="系列色" value={active ? paint.color : overrides?.color ?? group.originalColor ?? paint.color} change={color => editSeries({ color })}
          reset={() => editSeries({ color: undefined })} />
        {takesChannel(mode, "lineStyle") && <Pick id="series-line" label="系列线型" value={overrides?.lineStyle ?? "inherit"} options={[["inherit", "跟随整图"], ...lines]}
          change={next => editSeries({ lineStyle: next === "inherit" ? undefined : next })} reset={() => editSeries({ lineStyle: undefined })} />}
        <Pick id="series-point" label="系列点形" value={overrides?.pointShape ?? "inherit"} options={[["inherit", "跟随整图"], ...points]}
          change={next => editSeries({ pointShape: next === "inherit" ? undefined : next })} reset={() => editSeries({ pointShape: undefined })} />
      </>}
    </section>}
    <section className={ui.section}>
      <h3>文字与布局</h3>
      <p id="figure-layout-note">标题随字号缩放，轴标和数值按图型适配。复位尺寸后跟随当前图。</p>
      <Pick id="font" label="字体" value={style.font} options={[["aa", "AA 榜单"], ["editorial", "编辑衬线"], ["sans", "现代无衬线"]]}
        change={font => patch({ font })} reset={() => resetField("font")} />
      {slider("fontSize", "字号")}
      <Pick id="fontWeight" label="字重" value={String(style.fontWeight)}
        options={["400", "500", "600", "700"].map(n => [n, n])} change={n => patch({ fontWeight: Number(n) as FigureStyle["fontWeight"] })}
        reset={() => resetField("fontWeight")} />
      {bars && <>{slider("barWidth", "条宽")}{slider("radius", "圆角")}{slider("spacing", "间距")}</>}
      {takesChannel(mode, "labelPosition") && <Pick id="labelPosition" label="标签位置" value={style.labelPosition}
        options={[["auto", "自动"], ["top", "顶部"], ["inside", "内部"]]}
        change={labelPosition => patch({ labelPosition })} reset={() => resetField("labelPosition")} />}
    </section>
  </>;
}
