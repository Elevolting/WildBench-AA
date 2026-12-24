import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { sameDocumentValue } from "../../shared/document-json";
import { figurePresets, mergePreset, type FigureStyle } from "../../shared/figure-style";
import { figureShelfError as shelfError, PresetNameError, presetLabels, presetExamples, presetScope, presetUse, readShelf, updateShelf, type Shelf } from "./figure-presets";
import { FigurePresetPicker, allPresets, presetSwatches, visiblePresets } from "./figure-preset-picker";
import type { FigureMode } from "./figure-scope";
import ui from "./figure-style-editor.module.css";

function copyName(name: string) {
  const base = name.trim().normalize("NFC") || "样式";
  const suffix = " 副本";
  // The shelf and input both use UTF-16 length. Only shorten the proposed copy,
  // at a character boundary, and let the shelf's normal collision check run.
  const characters = typeof Intl.Segmenter === "function"
    ? Array.from(new Intl.Segmenter().segment(base), part => part.segment)
    : Array.from(base);
  let prefix = "";
  for (const part of characters) {
    if (prefix.length + part.length + suffix.length > 48) break;
    prefix += part;
  }
  return (prefix.trimEnd() || "样式") + suffix;
}

export function FigurePresetPanel({ mode, libraryId, draft, apply, valid }: {
  mode: FigureMode;
  libraryId?: string; draft?: FigureStyle; apply: (style: FigureStyle) => void; valid: () => boolean;
}) {
  const style = draft ?? figurePresets[0].style;
  const messageBox = useRef<HTMLParagraphElement>(null);
  const [shelf, setShelf] = useState<Shelf>();
  const [notice, setNotice] = useState<string | PresetNameError | { action: "add" | "rename" }>("");
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState(allPresets);
  const section = useRef<HTMLElement>(null);
  const lastCopy = useRef<{ x: number; y: number; at: number; style: FigureStyle } | null>(null);
  const invokingButton = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const trigger = invokingButton.current;
    if (!trigger || busy) return;
    invokingButton.current = null;
    // A temporarily disabled button loses focus in Chromium. A new row can also push
    // the still-focused action behind the preview on small screens. Never steal a new focus.
    if (document.activeElement !== document.body && document.activeElement !== trigger) return;
    const target = trigger.isConnected ? trigger :
      section.current?.querySelector<HTMLInputElement>("#figure-preset-search, #figure-preset-name");
    target?.focus({ preventScroll: true });
    // A failed save must show its explanation above the mobile preview too.
    if (trigger.isConnected && (notice instanceof PresetNameError || (typeof notice === "string" && notice))) {
      messageBox.current?.scrollIntoView({ block: "nearest" });
    }
    target?.scrollIntoView({ block: "nearest" });
  }, [shelf, busy, notice]);
  const labels = presetLabels(shelf?.items ?? []);
  const visible = visiblePresets(shelf?.items ?? [], filter);
  const current = visible.find(item => item.id === selected);
  const elsewhere = current && presetUse(mode, current.style).elsewhere;
  // Rename changes the shelf label only. Do not imply that edited colors were saved too.
  const globalStyle = { ...style, frame: undefined, rowColors: undefined, series: undefined };
  // Single-object overrides do not define a reusable chart theme.
  const frameOnly = style.applied?.length === 0;
  const onlyLocal = style.localOnly === true || frameOnly;
  const copyOriginal = onlyLocal || !!current?.style.applied;
  const copyStyle = copyOriginal ? current?.style : style;
  const modified = current && !elsewhere && !onlyLocal && (current.style.applied
    ? !draft || current.style.applied.some(key => (style.applied && !style.applied.includes(key)) ||
      !sameDocumentValue(current.style[key], style[key]))
    : !sameDocumentValue(current.style, globalStyle));
  function pick(next: FigureStyle, id = "", label = "") {
    if (!valid()) return;
    lastCopy.current = null;
    setSelected(id);
    setName(label);
    setNotice("");
    // An off-view selection is for shelf management only. Keep the live draft and its undo history.
    if (!presetUse(mode, next).elsewhere) {
      apply(mergePreset(draft, next));
      return;
    }
    // End + Enter can leave the explanation under the fixed preview. Reveal it
    // once without overriding a later selection or taking away keyboard focus.
    requestAnimationFrame(() => {
      const row = section.current?.querySelector<HTMLButtonElement>('[data-figure-preset][aria-pressed="true"]');
      if (!row || row.dataset.figurePreset !== id || !row.matches(":focus-visible")) return;
      section.current?.querySelector("#figure-preset-other")?.scrollIntoView({ block: "nearest" });
      row.scrollIntoView({ block: "nearest" });
    });
  }
  const feedback = notice instanceof PresetNameError ? notice.message
    : typeof notice === "string" && notice ? notice
    : !current ? ""
    : modified ? "当前样式与预设不同。要保留修改，请另存为新预设。"
    : typeof notice === "string" ? ""
    : notice.action === "rename" ? "预设已重命名，样式未改动。" : "预设已保存在此浏览器。";
  const refresh = useCallback(() => {
    setSelected("");
    try { setShelf(readShelf(libraryId)); setNotice(""); }
    catch (error) { setShelf(undefined); setNotice(shelfError(error)); }
  }, [libraryId]);
  useLayoutEffect(() => {
    const load = requestAnimationFrame(refresh);
    return () => cancelAnimationFrame(load);
  }, [refresh]);
  async function manage(action: Parameters<typeof updateShelf>[1]) {
    if (!shelf || busy) return;
    const active = document.activeElement;
    invokingButton.current = active instanceof HTMLButtonElement && section.current?.contains(active) ? active : null;
    setBusy(true);
    try {
      const next = await updateShelf(shelf, action);
      setShelf(next.shelf);
      if (action.type !== "delete" || !next.shelf.items.length) setFilter(allPresets);
      setSelected(action.type === "delete" ? "" : next.id);
      setName(next.shelf.items.find(item => item.id === next.id)?.name ?? "");
      setNotice(action.type === "delete" ? "预设已删除，作品未改动。" : { action: action.type });
    } catch (error) { setNotice(error instanceof PresetNameError ? error : shelfError(error)); }
    finally { setBusy(false); }
  }
  return <section className={ui.section} ref={section}>
    <h3>内置预设</h3>
    <div className={ui.swatches}>
      {figurePresets.map(item => <button key={item.id} type="button" id={"figure-preset-" + item.id}
        title={presetSwatches(mode, item.style).description}
        aria-pressed={!!draft && !onlyLocal && !style.applied && sameDocumentValue(item.style, globalStyle)}
        onClick={() => pick(item.style)}>
        <span aria-hidden>{presetSwatches(mode, item.style).colors.slice(0, 4).map((color, i) => <i key={i} style={{ background: color }} />)}</span>
        {item.name}
      </button>)}
    </div>
    <h3>我的预设</h3>
    <p>此浏览器 · {libraryId ? "当前工作库" : "本地模式"}。套用预设保留本作品的单行和单系列覆盖；覆盖不随预设复制。恢复默认将清除覆盖。</p>
    <FigurePresetPicker mode={mode} items={visible} labels={labels} count={shelf?.items.length ?? 0} selected={selected} busy={busy}
      filter={filter} onFilter={next => {
        setFilter(next);
        if (current && !visiblePresets([current], next).length) {
          setSelected("");
          if (name === current.name) setName("");
        }
      }}
      onPick={item => pick(item.style, item.id, item.name)} />
    {elsewhere && <p role="status" id="figure-preset-other">
      仅管理预设，当前稿未改动。请切到{presetExamples(current.style)}后再选。
    </p>}
    <input type="text" aria-label="预设名称" id="figure-preset-name" placeholder="给预设起个名字" maxLength={48}
      autoComplete="off" value={name} onChange={e => {
        lastCopy.current = null;
        setName(e.target.value);
        // A receipt or validation error belongs to the previous name, unlike a storage failure.
        if (typeof notice !== "string") setNotice("");
      }} />
    {!draft && <p>未调整图表样式。直接另存以 AA 经典为起点，不会提取原图主题。</p>}
    {frameOnly && <p role="status">当前只调整了外框。请在「外框与画布」另存外框，或先调整图表样式再另存配色。</p>}
    {style.applied && !frameOnly && <p role="status">另存时{presetScope(style)}。</p>}
    {current?.style.applied && !onlyLocal && <p>复制所选预设只复制已保存的原版，不包含本作品的其他设置。</p>}
    {style.localOnly && <p role="status">仅覆盖本作品行或系列，不能作为整套预设另存。先选择预设或调整整图设置，再单独保存。
      {current && "复制所选预设只复制已保存的原版。"}
    </p>}
    <div className={ui.actions}>
      <button id="figure-preset-save" type="button" disabled={busy || !shelf || onlyLocal}
        onClick={() => { if (valid()) void manage({ type: "add", name, style }); }}>{draft ? "另存为我的预设" : "另存 AA 经典"}</button>
      <button id="figure-preset-copy" type="button" disabled={busy || !shelf || !copyStyle}
        onClick={event => {
            if (!copyStyle || !valid()) return;
            // Touch can synthesize two separate clicks with detail=1. A copy changes
            // its own suggested name, so a duplicate-name check alone cannot help.
            const { detail, clientX: x, clientY: y, timeStamp: at } = event;
            const previous = lastCopy.current;
            lastCopy.current = detail ? { x, y, at, style } : null;
            if (detail && previous?.style === style && at - previous.at < 400 &&
              Math.hypot(x - previous.x, y - previous.y) < 16) return;
            void manage({ type: "add", name: copyName(name), style: copyStyle });
          }}>{copyOriginal && current ? "复制所选预设" : draft ? "复制" : "复制 AA 经典"}</button>
      {current && <>
        <button type="button" id="figure-preset-rename" disabled={busy}
          onClick={() => void manage({ type: "rename", name, id: current.id })}>重命名</button>
        <button type="button" id="figure-preset-delete" disabled={busy} onClick={() => {
          if (window.confirm("删除预设「" + (labels.get(current.id) ?? current.name) + "」？已应用的作品不会改变。")) void manage({ type: "delete", id: current.id });
        }}>删除</button>
      </>}
      <button type="button" id="figure-preset-refresh" disabled={busy} onClick={refresh}>刷新预设</button>
    </div>
    {feedback && <p ref={messageBox} role="status">{feedback}</p>}
  </section>;
}
