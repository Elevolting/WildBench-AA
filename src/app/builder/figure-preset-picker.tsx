import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, Search, X } from "lucide-react";
import { figureDark } from "./figure-paint";
import { presetColors, presetExamples, presetScope, presetSearchText, presetUse, type PersonalPreset } from "./figure-presets";
import type { FigureMode } from "./figure-style-fields";
import ui from "./figure-preset-picker.module.css";

const tones = { all: "全部", light: "浅底", dark: "深底" };
type Filter = { query: string; tone: keyof typeof tones };
export const allPresets: Filter = { query: "", tone: "all" };

export function visiblePresets(items: readonly PersonalPreset[], filter: Filter) {
  const terms = presetSearchText(filter.query).split(/\s+/).filter(Boolean);
  return items.filter(({ name, style }) => {
    if (filter.tone !== "all" && ((style.applied && !style.applied.includes("background")) ||
      (filter.tone === "dark") !== figureDark(style))) return false;
    if (!terms.length) return true;
    const label = [presetSearchText(name), presetScope(style), ...presetColors(style)].join(" ").toLowerCase();
    return terms.every(term => label.includes(term));
  });
}

/** A style can have identical series colors but different fields for a particular chart. */
export function presetSwatches(mode: FigureMode, style: PersonalPreset["style"]) {
  if (style.applied) {
    const colors = presetColors(style);
    // A finger may cover the last visible row. Give the destination before
    // the tap so the list never has to jump to another action under that finger.
    const use = presetUse(mode, style);
    const scope = use.elsewhere ? use.label + " · 请切到" + presetExamples(style) : use.label;
    return { colors: colors.slice(0, 6), scope, description: [scope, ...colors].join("、") };
  }
  if (mode === "gap") return {
    colors: [style.positive, style.neutral, style.negative],
    description: `领先 ${style.positive}，持平 ${style.neutral}，落后 ${style.negative}`,
  };
  if (mode === "distribution") return { colors: [style.distribution], description: "分布条 " + style.distribution };
  if (mode === "heatmap") return {
    colors: [style.positive, style.neutral, style.negative],
    description: `高值 ${style.positive}，中值 ${style.neutral}，低值 ${style.negative}`,
  };
  if (mode === "correlation") return {
    colors: [style.positive, style.negative],
    description: `正相关 ${style.positive}，负相关 ${style.negative}`,
  };
  if (mode === "ink") return {
    colors: [style.accent, style.grid, style.text, style.background],
    description: `强调色 ${style.accent}，网格与分隔线 ${style.grid}，文字 ${style.text}，背景 ${style.background}`,
  };
  if (mode === "plain") return {
    colors: [style.background, style.text, style.accent],
    description: `背景 ${style.background}，文字 ${style.text}，强调色 ${style.accent}`,
  };
  const colors = style.palette.slice(0, 6);
  return { colors, description: "色板预览 " + colors.join("、") };
}

/** Search and keyboard exploration never change the work or apply the first result. */
export function FigurePresetPicker({ mode, items, labels, count, selected, busy, filter, onFilter, onPick }: {
  mode: FigureMode;
  items: readonly PersonalPreset[];
  labels: ReadonlyMap<string, string>;
  count: number;
  selected: string;
  busy: boolean;
  filter: Filter;
  onFilter: (next: Filter) => void;
  onPick: (item: PersonalPreset) => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState("");
  const tabStop = items.find(item => item.id === cursor)?.id || selected || items[0]?.id;
  useLayoutEffect(() => {
    const box = list.current;
    const active = box?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (!box) return;
    if (!active) { box.scrollTop = 0; return; }
    const top = active.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (top < 0 || top + active.offsetHeight > box.clientHeight) box.scrollTop += top - 2;
  }, [selected]);
  const filtered = !!filter.query || filter.tone !== "all";
  function update(next: Filter) {
    if (list.current) list.current.scrollTop = 0;
    setCursor("");
    onFilter(next);
  }
  function clear() {
    update(allPresets);
    search.current?.focus();
  }
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const input = event.target === search.current;
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
      event.stopPropagation();
      return;
    }
    if (event.key === "Escape" && (filtered || event.repeat)) {
      event.preventDefault();
      if (!event.repeat) clear();
      return;
    }
    if (!input && !list.current?.contains(event.target as Node)) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const rows = Array.from(list.current?.querySelectorAll("button") ?? []);
    if (!rows.length) return;
    const index = rows.indexOf(event.target as HTMLButtonElement);
    function focusRow(row: HTMLButtonElement) {
      row.focus({ preventScroll: true });
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (event.key === "ArrowDown") focusRow(rows[Math.min(rows.length - 1, index + 1)]);
      else if (index === 0) search.current?.focus();
      else focusRow(rows[index < 0 ? rows.length - 1 : index - 1]);
    } else if (!input && (event.key === "Home" || event.key === "End")) {
      event.preventDefault();
      focusRow(rows[event.key === "Home" ? 0 : rows.length - 1]);
    }
  }
  if (!count) return null;
  return <div className={ui.picker} onKeyDown={keys}>
    <div className={ui.search}>
      <Search size={15} aria-hidden />
      <input type="search" ref={search} id="figure-preset-search" aria-label="搜索我的预设"
        autoComplete="off" spellCheck={false} placeholder="搜索名称或色值" disabled={busy}
        value={filter.query} onChange={e => update({ ...filter, query: e.target.value })} />
      {filtered && <button type="button" aria-label="清除预设筛选" disabled={busy} onClick={clear}><X size={16} aria-hidden /></button>}
    </div>
    <div className={ui.toolbar}>
      <div role="group" aria-label="预设背景" className={ui.tone}>
        {(Object.keys(tones) as Array<keyof typeof tones>).map(tone =>
          <button type="button" key={tone} aria-pressed={tone === filter.tone} disabled={busy}
            onClick={() => update({ ...filter, tone })}>{tones[tone]}</button>)}
      </div>
      <span role="status">{items.length ? `${items.length} / ${count}` : "无匹配预设"}</span>
    </div>
    {!!items.length && <div ref={list} role="group" aria-label="我的预设" className={ui.list}>
      {items.map(item => {
        const { id, name, style } = item;
        const { colors, description, scope } = presetSwatches(mode, style);
        return <button type="button" key={id} data-figure-preset={id} title={description}
          aria-pressed={selected === id} disabled={busy} tabIndex={tabStop === id ? 0 : -1}
          onFocus={event => {
            setCursor(id);
            const row = event.currentTarget;
            // Native Tab can leave the last item behind the mobile preview.
            // Wait for native scrolling, avoid moving a pointer's next target.
            if (row.matches(":focus-visible")) requestAnimationFrame(() => {
              if (document.activeElement === row) row.scrollIntoView({ block: "nearest", inline: "nearest" });
            });
          }}
          onClick={() => onPick(item)}>
          {!!colors.length && <span aria-hidden className={ui.strip}
            style={{ background: style.applied && !style.applied.includes("background") ? undefined : style.background }}>
            {colors.map((color, i) => <i key={i} style={{ background: color }} />)}
          </span>}
          <span className={ui.name}>{labels.get(id) ?? name}</span>
          {selected === id && <Check size={15} aria-hidden />}
          {scope && <small className={ui.scope}>{scope}</small>}
        </button>;
      })}
    </div>}
  </div>;
}
