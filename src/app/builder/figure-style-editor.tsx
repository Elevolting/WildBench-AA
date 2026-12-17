import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ownedFigureUndo, type ConfirmedFigureUndo } from "./figure-undo";
import { heatDefaults } from "./chart-library/chart-surface";
import { figureCardStyle, figureEdge, figureInk } from "./figure-paint";
import { Palette, RotateCcw } from "lucide-react";
import { sameDocumentValue } from "../../shared/document-json";
import { activeFigure, resetFigureChannel, paints, resolveFigure, type FigureChannel, figureLimits, figurePresets, mergePreset, readFigureStyle, reusableStyle, seriesPaint, withFigureFrame, type FigureStyle } from "../../shared/figure-style";
import { downloadJson } from "./download-json";
import { channelNames, figureBrushDestination, figureBrushKey, PresetNameError, presetLabels, presetExamples, presetScope, presetUse, readShelf, updateShelf, type Shelf } from "./figure-presets";
import { FigurePresetPicker, allPresets, presetSwatches, visiblePresets } from "./figure-preset-picker";
import { FigureStyleFields, type FigureMode, type StyleTarget } from "./figure-style-fields";
import { useUnsavedWarning } from "./use-unsaved-warning";
import ui from "./figure-style-editor.module.css";
import motion from "./motion.module.css";
import { retainDialogEntrance } from "./dialog-entry-motion";
import { guardPointerContinuation } from "./board-action";

type Snapshot = FigureStyle | undefined;
// An explicit reset can produce exactly the same bytes as undo. Carry the
// gesture with the local edit; it is not part of reusable or exported style.
type FigureIntent = { undoOf?: string; reset?: true };
interface Adjustment { value: Snapshot; intent?: FigureIntent }
interface EditorProps {
  workKey: string;
  workTitle?: string;
  libraryId?: string;
  revision?: number;
  confirmedUndo?: ConfirmedFigureUndo;
  value?: FigureStyle;
  defaults?: Partial<FigureStyle>;
  mode: FigureMode;
  paletteLabels?: readonly string[];
  rows?: readonly StyleTarget[];
  series?: readonly StyleTarget[];
  disabled?: boolean;
  onOpen?: () => void;
  onApply: (next: Snapshot, intent?: FigureIntent) => boolean | void;
  renderPreview?: (next: Snapshot) => ReactNode;
}

function Sample({ style, mode, series }: { style: FigureStyle; mode: FigureMode; series?: readonly StyleTarget[] }) {
  if (mode === "ink") return <div className={ui.sample} style={figureCardStyle(style)}>
    <span>样式示意 · 强调色与网格</span>
    <svg viewBox="0 0 230 76" role="img" aria-label="强调色与网格示意">
      <path d="M0 14H230M0 38H230M0 62H230" stroke={style.grid} />
      <path d="M10 52H78V43H144V20H220" stroke={style.accent} strokeWidth={3} fill="none" />
    </svg>
  </div>;
  const gap = mode === "gap";
  const keys = series?.length ? series.map(item => item.id) : ["A", "B"];
  const colors = gap ? [style.positive, style.neutral, style.negative] : style.palette;
  return <div className={ui.sample} style={figureCardStyle(style)}>
    <span style={{ color: figureInk(style, style.accent) }}>Aa · 样式示意</span>
    {mode === "series" ? <svg viewBox="0 0 230 88" width="100%" role="img" aria-label="线型与点形示意">
      <path d="M10 22H220M10 44H220M10 66H220" stroke={style.grid} />
      {keys.slice(0, 3).map((key, i) => {
        const paint = seriesPaint(style, key, keys, { dash: "solid", symbol: i ? "square" : "circle" });
        return <g key={key} transform={`translate(0 ${21 + i * 21})`} fill={paint.color}>
          <path d="M10 6L115 -6L220 2" fill="none" stroke={paint.color} strokeWidth={2}
            strokeDasharray={paint.dash === "solid" ? undefined : paint.dash} />
          {paint.symbol === "circle" ? <circle cx={115} cy={-6} r={4} /> :
            <rect width={8} height={8} x={111} y={-10} transform={paint.symbol === "diamond" ? "rotate(45 115 -6)" : undefined} />}
        </g>;
      })}
    </svg> : mode !== "plain" && [0, 1, 2].map(i => {
      const color = mode === "distribution" ? style.distribution : colors[i % colors.length];
      return <div className={ui.sampleRow} key={i} style={{ marginTop: style.spacing }}>
        <span style={{ background: style.grid }}>
          <i style={{ display: "block", height: style.barWidth, background: color, borderRadius: style.radius,
            marginLeft: gap ? ["50%", "50%", "22%"][i] : 0, width: gap ? ["40%", "0%", "28%"][i] : ["76%", "40%", "55%"][i] }} />
        </span>
        <strong style={{ color: figureInk(style, gap ? color : style.text) }}>{(gap ? ["+3", "0", "−2"] : ["76", "40", "55"])[i]}</strong>
      </div>;
    })}
  </div>;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "无法读写此浏览器的个人预设。";
}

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

function shelfError(error: unknown) {
  if (error instanceof DOMException && error.name === "QuotaExceededError") {
    return "此浏览器存储空间不足，预设未保存。作品未改动，请整理预设后重试。";
  }
  if (error instanceof DOMException || error instanceof TypeError) {
    return "此浏览器无法使用本地存储，个人预设未更新。仍可把样式应用到作品。";
  }
  if (error instanceof SyntaxError) return "个人预设格式无法读取，原记录未改动。";
  return message(error);
}

function Presets({ mode, libraryId, draft, apply, valid }: {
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

function StyleBrush({ source, draft, disabled, onPreview, valid }: {
  source: EditorProps; draft: Snapshot; disabled: boolean;
  onPreview: (next: FigureStyle) => void; valid: () => boolean;
}) {
  const key = figureBrushKey(source.libraryId);
  const [stored, setStored] = useState<FigureStyle | undefined>(() => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? reusableStyle(readFigureStyle(JSON.parse(raw))) : undefined;
    } catch { return undefined; }
  });
  const [status, setStatus] = useState("");
  const candidate = stored && figureBrushDestination(source.mode, stored, draft);
  const canCapture = Boolean(activeFigure(source.value));
  const targetKey = source.workKey.split(":").at(-1) ?? source.workKey;
  return <details className={ui.section} id="figure-brush">
    <summary>格式刷</summary>
    <p id="figure-brush-destination" style={{ overflowWrap: "anywhere" }}>
      <strong>目标作品：{source.workTitle || "未命名作品"}</strong>
      <br />{source.revision != null ? `v${source.revision} · ` : ""}记录 {targetKey.slice(-8)}
    </p>
    <p>吸取已确认的整图样式，在此标签页的同一工作库可复用。只复制外观，不复制行、系列、外框或数据。</p>
    <div className={ui.actions}>
      <button type="button" id="figure-brush-pick" disabled={disabled || !canCapture} onClick={() => {
        if (!source.value || !valid()) return;
        try {
          const copy = reusableStyle(source.value);
          sessionStorage.setItem(key, JSON.stringify(copy));
          setStored(copy);
          setStatus("已吸取已确认的样式。切换到目标作品再预览。");
        } catch (error) { setStatus(shelfError(error)); }
      }}>吸取本作品样式</button>
      <button type="button" id="figure-brush-preview" aria-describedby="figure-brush-destination" disabled={disabled || !candidate?.next} onClick={() => {
        if (!candidate?.next || !valid()) return;
        onPreview(mergePreset(draft, candidate.next));
        setStatus("已刷入预览，确认应用前不修改作品。");
      }}>预览刷入</button>
      <button type="button" disabled={!stored} onClick={() => {
        try {
          sessionStorage.removeItem(key);
          setStored(undefined);
          setStatus("已清空格式刷。");
        } catch (error) { setStatus(shelfError(error)); }
      }}>清空格式刷</button>
    </div>
    {candidate && <p>本图可刷：{candidate.available.map(key => channelNames[key]).join("、") || "无"}。
      {candidate.skipped.length > 0 && `保持原样（不适用或由外框指定）：${candidate.skipped.map(key => channelNames[key]).join("、")}。`}
    </p>}
    <p role="status">{status}</p>
  </details>;
}

interface Edit { before: Snapshot; after: Snapshot; workKey: string; libraryId?: string }


function overflowingFigurePlot(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-figure-pan], [data-frame-plot-min-width]"))
    .find(plot => plot.clientWidth > 0 && plot.scrollWidth - plot.clientWidth > 2 &&
      /^(auto|scroll)$/.test(getComputedStyle(plot).overflowX));
}

function StyleDialog({ source, live, previous, close }: {
  source: EditorProps; live: EditorProps; previous?: Edit; close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [current, setDraft] = useState<Adjustment>({ value: source.value });
  const draft = current.value;
  const [history, setHistory] = useState<Adjustment[]>([]);
  const [wide, setWide] = useState(false);
  const [brushPreview, setBrushPreview] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  const [panEdges, setPanEdges] = useState<{ left: boolean; right: boolean }>();
  useLayoutEffect(() => {
    const pane = preview.current;
    if (!wide || !pane) return;
    const measure = () => {
      const plot = overflowingFigurePlot(pane);
      const next = plot ? { left: plot.scrollLeft > 1, right: plot.scrollLeft < plot.scrollWidth - plot.clientWidth - 1 } : undefined;
      setPanEdges(previous => previous?.left === next?.left && previous?.right === next?.right ? previous : next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    pane.querySelectorAll<HTMLElement>("[data-figure-pan], [data-frame-plot-min-width]").forEach(plot => {
      observer.observe(plot);
      if (plot.firstElementChild) observer.observe(plot.firstElementChild);
    });
    pane.addEventListener("scroll", measure, true);
    measure();
    return () => { observer.disconnect(); pane.removeEventListener("scroll", measure, true); };
  }, [wide, draft]);
  function panPreview(direction: number, large = false) {
    const plot = preview.current && overflowingFigurePlot(preview.current);
    if (!plot) return false;
    plot.scrollBy({ left: direction * Math.max(44, Math.round(plot.clientWidth * (large ? .78 : .20))), behavior: "instant" });
    return true;
  }
  const offsets = useRef({ compact: 0, wide: 0 });
  // Capture before the class changes. By layout-effect cleanup the new,
  // taller pane may already have clamped its previous scrollTop to zero.
  function showWide(next: boolean) {
    if (wide === next) return;
    const pane = preview.current;
    if (pane) offsets.current[wide ? "wide" : "compact"] = pane.scrollTop;
    setWide(next);
  }
  useLayoutEffect(() => {
    const pane = preview.current;
    // The native dialog has not opened on the initial zero-offset mount.
    if (pane && ref.current?.open) pane.scrollTop = offsets.current[wide ? "wide" : "compact"];
  }, [wide]);
  const [error, setError] = useState("");
  const style = draft ?? figurePresets[0].style;
  const whole = activeFigure(draft);
  // Defaults describe the artwork currently on screen. They are display
  // values only: a one-field edit must never bake them into the work.
  const defaults = source.mode === "heatmap" && paints(draft, "background") ?
    { ...source.defaults, ...heatDefaults(style.background) } : source.defaults;
  const fields = resolveFigure(draft, defaults ?? {}) ?? { ...style, ...defaults };
  const outline = whole && (
    (source.mode === "gap" && (figureEdge(fields, fields.positive) || figureEdge(fields, fields.negative))) ||
    (source.mode === "distribution" && figureEdge(fields, fields.distribution, fields.grid))
  );
  const stale = source.workKey !== live.workKey || source.workTitle !== live.workTitle || source.libraryId !== live.libraryId ||
    source.revision !== live.revision || source.confirmedUndo?.operationId !== live.confirmedUndo?.operationId ||
    source.mode !== live.mode || !sameDocumentValue(source.value, live.value) || !sameDocumentValue(source.defaults, live.defaults) ||
    !sameDocumentValue(source.paletteLabels, live.paletteLabels) || !sameDocumentValue(source.rows, live.rows) || !sameDocumentValue(source.series, live.series);
  const dirty = !sameDocumentValue(source.value, draft);
  const applied = source.libraryId ? ownedFigureUndo(source) : previous;
  const undoable = !stale && applied && applied.workKey === source.workKey && applied.libraryId === source.libraryId &&
    sameDocumentValue(applied.after, source.value);
  useUnsavedWarning(dirty);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const releaseEntrance = retainDialogEntrance(dialog);
    dialog.showModal();
    return () => {
      releaseEntrance();
      dialog.close();
    };
  }, []);

  // A phone's short preview can show only the title when text is enlarged.
  // Position the viewport, not the plot: same rows, baseline and scale. Once
  // the reader pans, their own compact scroll position takes precedence.
  const autoPosition = useRef<number | null>(0);
  useLayoutEffect(() => {
    const pane = preview.current;
    if (!pane || wide || autoPosition.current === null ||
      !window.matchMedia("(max-width: 680px) and (min-height: 461px)").matches) return;
    const mark = pane.querySelector<HTMLElement>("[data-figure-ink-mark]");
    if (!mark) return;
    if (Math.abs(pane.scrollTop - autoPosition.current) > 1) {
      autoPosition.current = null;
      return;
    }
    const bottom = pane.getBoundingClientRect().top + pane.clientHeight;
    pane.scrollTop = Math.max(0, pane.scrollTop + mark.getBoundingClientRect().bottom - bottom + 12);
    autoPosition.current = pane.scrollTop;
  }, [draft, wide]);

  function valid() {
    const invalid = ref.current?.querySelector<HTMLInputElement>("input:invalid");
    if (!invalid) return true;
    invalid.closest("details")?.setAttribute("open", "");
    if (wide) showWide(false);
    requestAnimationFrame(() => {
      if (!invalid.isConnected || invalid.validity.valid) return;
      invalid.focus();
      invalid.reportValidity();
      // Keep the text hint above the mobile preview, not just the first invalid input.
      invalid.parentElement?.scrollIntoView({ block: "nearest" });
    });
    return false;
  }
  // Keep Fields mounted: it owns the selected row/series, not the global style.
  // Each replacement path checks incomplete color input before changing the draft.
  function change(next: Snapshot, intent?: FigureIntent) {
    // Color controls cannot silently discard an independently authored sheet.
    // Confirmed undo still replays the complete versioned before-image.
    if (!intent?.undoOf && !next?.frame && draft?.frame) {
      next = withFigureFrame(next, draft.frame);
      if (intent?.reset) intent = undefined;
    }
    for (const key of ["rowColors", "series"] as const) {
      const limit = figureLimits[key][1];
      if ((next?.[key]?.length ?? 0) > limit) {
        const scope = key === "rowColors" ? "单行" : "单系列";
        setError(`${scope}覆盖已达 ${limit} 项，未添加本项。已移除对象的保留样式也计入上限，请先复位不再需要的覆盖。`);
        return;
      }
    }
    try { if (next) readFigureStyle(next); }
    catch (issue) { setError(message(issue)); return; }
    setError("");
    if (sameDocumentValue(draft, next)) return;
    setHistory(items => [...items.slice(-29), current]);
    setDraft({ value: next, intent });
  }
  function patch(diff: Partial<FigureStyle>) {
    const next = { ...style, ...diff };
    if (!whole || whole.applied) {
      const keys = new Set<FigureChannel>(whole?.applied ?? []);
      for (const key of Object.keys(diff)) {
        if (key !== "rowColors" && key !== "series") keys.add(key as FigureChannel);
      }
      delete next.localOnly;
      delete next.applied;
      if (keys.size) next.applied = [...keys].sort();
      else if (next.series?.length || next.rowColors?.length) next.localOnly = true;
      else return change(undefined);
    }
    change(next);
  }
  function apply(event: ReactMouseEvent<HTMLButtonElement>) {
    if (live.disabled || stale || !dirty || !valid()) return;
    try {
      if (live.onApply(draft ? readFigureStyle(draft) : undefined, current.intent) === false) {
        setError("当前作品已变化，样式未提交。请先下载或另存预设。");
        return;
      }
    } catch (issue) { setError(message(issue)); return; }
    guardPointerContinuation(event.nativeEvent, event.currentTarget.ownerDocument.defaultView);
    close();
  }
  function escape() {
    const partial = ref.current?.querySelector("input:invalid");
    if ((!dirty && !partial) || window.confirm("放弃这次未应用的样式调整？")) close();
    else if (partial) valid();
  }
  return <dialog className={`${ui.dialog} ${motion.dialogEnter}`} id="figure-style-dialog" data-export-exclude="true" ref={ref} aria-labelledby="figure-style-title"
    onCancel={event => { event.preventDefault(); escape(); }}
    onKeyDown={event => {
      event.stopPropagation();
      // Firefox can leave reverse tabbing stuck on the dialog itself. Wrap
      // only the first boundary, leaving native field and preview order intact.
      if (event.key === "Tab" && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey &&
        !event.nativeEvent.isComposing && (event.target === event.currentTarget ||
          (event.target instanceof HTMLButtonElement && event.target.id === "figure-enlarge"))) {
        const tail = event.currentTarget.querySelector<HTMLButtonElement>("#figure-apply:enabled") ??
          event.currentTarget.querySelector<HTMLButtonElement>("#figure-cancel");
        if (tail) { event.preventDefault(); tail.focus(); }
      }
      if (event.key === "Enter" && (event.target instanceof HTMLInputElement || event.repeat || event.nativeEvent.isComposing)) event.preventDefault();
    }}>
    <header>
      <h2 id="figure-style-title">图表样式</h2>
      {(source.workTitle || source.revision != null) && <span className={ui.styleTarget} id="figure-style-target">
        <strong title={source.workTitle}>目标作品：{source.workTitle || "未命名作品"}</strong>
        {source.revision != null && <span>v{source.revision} · {source.workKey.split(":").at(-1)?.slice(-8)}</span>}
      </span>}
      {!(source.workTitle || source.revision != null) && <span className={ui.notice}>只改本作品的外观</span>}
      <span className={ui.previewHint}>局部预览 · 可滑动</span>
      <button id="figure-enlarge" type="button" aria-controls="figure-style-preview" aria-pressed={wide}
        onClick={() => showWide(!wide)}>{wide ? "返回调整" : "放大预览"}</button>
    </header>
    <div className={ui.body} data-full-preview={wide}>
      <div className={ui.editor} hidden={wide}>
        <StyleBrush source={source} draft={draft} disabled={Boolean(live.disabled || stale)} onPreview={next => { change(next); setBrushPreview(true); }} valid={valid} />
        <Presets mode={source.mode} libraryId={source.libraryId} draft={draft} apply={change} valid={valid} />
        <FigureStyleFields draft={draft} resetField={key => change(resetFigureChannel(draft, key))} valid={valid} mode={source.mode} paletteLabels={source.paletteLabels} rows={source.rows} series={source.series} style={fields}
          patch={patch} />
      </div>
      <div ref={preview} className={ui.preview} id="figure-style-preview" tabIndex={0} role="region" aria-label="样式预览"
        onKeyDown={event => {
          if (event.target !== event.currentTarget || event.nativeEvent.isComposing ||
            event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
            (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
          // Native Up/Down and paging stay on the preview. Left/Right pan
          // only the overflowing plot, never a hidden form or the canvas behind it.
          if (panPreview(event.key === "ArrowRight" ? 1 : -1)) event.preventDefault();
        }}>
        {wide && panEdges && <div className={ui.plotPan} aria-label="横移图表" role="group">
          <span>图表可左右滑动</span>
          <button type="button" id="figure-pan-left" aria-label="向左看图表" aria-disabled={!panEdges.left}
            onClick={() => panEdges.left && panPreview(-1, true)}>←</button>
          <button type="button" id="figure-pan-right" aria-label="向右看图表" aria-disabled={!panEdges.right}
            onClick={() => panEdges.right && panPreview(1, true)}>→</button>
        </div>}
        {source.renderPreview ? source.renderPreview(draft) : <Sample mode={source.mode} style={fields} series={source.series} />}
        {draft?.frame && <p>外框独立保存。恢复图表默认样式不会重置外框。{draft.frame.background !== "auto" && "当前底色由外框指定。"}{draft.frame.legend !== "auto" && "当前图例由外框指定。"}</p>}
        <p>{draft?.localOnly || draft?.applied ? "仅覆盖已调整的项目，其余沿用原图。单项覆盖优先。" :
          whole ? "应用整图样式，单项覆盖优先。确认应用后才更新作品。" :
          source.renderPreview ? "沿用原图，手动调整只会覆盖选定的项目。" : "跟随作品原有外观，示意图使用 AA 经典。"}</p>
        {outline && <p role="status">条形与底色对比度低于 3:1。将加上内描边，保留你选的填充色。</p>}
        {figureInk(fields, fields.text) !== fields.text && <p role="alert">文字与背景对比度低于 4.5:1。将自动使用可读的文字颜色，保留你的原色值。</p>}
      </div>
    </div>
    <footer>
      {error && <p role="alert">{error}</p>}
      {stale && <p role="alert">作品或样式已更新，不能覆盖。请先下载修改，再重新打开。</p>}
      {brushPreview && <p id="figure-brush-apply-target" style={{ overflowWrap: "anywhere" }}>
        应用到：<strong>{source.workTitle || "未命名作品"}</strong>
        {source.revision != null ? ` · v${source.revision}` : ""} · 记录 {(source.workKey.split(":").at(-1) ?? source.workKey).slice(-8)}
      </p>}
      <div className={ui.actions}>
        <button type="button" id="figure-default" onClick={() => { if (valid()) change(undefined, { reset: true }); }}>恢复默认</button>
        <button type="button" id="figure-undo" disabled={!history.length && !undoable} onClick={() => {
          if (!valid()) return;
          const step = history.at(-1);
          if (step) { setDraft(step); setHistory(history.slice(0, -1)); }
          else if (undoable) change(applied.before, source.confirmedUndo ? { undoOf: source.confirmedUndo.operationId } : undefined);
        }}><RotateCcw size={14} aria-hidden />{history.length || !undoable ? "撤销" : "撤销上次应用"}</button>
        {dirty && draft && <button type="button" id="figure-download" onClick={() => {
          if (draft && valid()) downloadJson(JSON.stringify(readFigureStyle(draft), null, 2), "figure-style.json");
        }}>下载样式</button>}
        <button type="button" id="figure-cancel" onClick={close}>取消</button>
        <button type="button" id="figure-apply" aria-describedby={[
          source.workTitle || source.revision != null ? "figure-style-target" : "",
          brushPreview ? "figure-brush-apply-target" : "",
        ].filter(Boolean).join(" ") || undefined} className={ui.primary} disabled={live.disabled || stale || !dirty}
          onClick={apply}>应用到作品</button>
      </div>
    </footer>
  </dialog>;
}

export function FigureStyleEditor(props: EditorProps) {
  const [source, setSource] = useState<EditorProps>();
  const [host, setHost] = useState<HTMLElement>();
  const [previous, setPrevious] = useState<Edit>();
  const button = useRef<HTMLButtonElement>(null);
  // Native disabled drops focus to BODY between closing and the receipt.
  // Keep just the returning opener focusable but inert while its work saves.
  // Never focus from a network callback: Tab or an intentional click wins.
  const [returnTo, retain] = useState<Pick<EditorProps, "workKey" | "libraryId">>();
  const returning = returnTo && props.workKey === returnTo.workKey && props.libraryId === returnTo.libraryId;
  useLayoutEffect(() => {
    const opener = button.current;
    if (!source && returning && opener && document.activeElement === document.body) {
      opener.focus({ preventScroll: true });
    }
  }, [source, returning]);
  function close() {
    if (source) retain({ workKey: source.workKey, libraryId: source.libraryId });
    setSource(undefined);
  }
  return <>
    <button type="button" id="figure-style-open" ref={button} className={ui.trigger} aria-haspopup="dialog"
      disabled={props.disabled && !returning} aria-disabled={props.disabled || undefined} data-export-exclude="true"
      onBlur={() => retain(undefined)}
      onKeyDown={event => {
        if ((event.key === "Enter" || event.key === " ") &&
            (event.repeat || event.nativeEvent.isComposing || props.disabled)) event.preventDefault();
      }}
      onClick={event => {
        if (props.disabled || event.detail > 1) return;
        // An intentional open keeps the owning Studio inspector mounted across breakpoints.
        props.onOpen?.();
        setHost(event.currentTarget.closest("main") ?? document.body);
        setSource(props);
      }}>
      <Palette size={16} aria-hidden />图表样式
    </button>
    {source && host && createPortal(<StyleDialog source={source} previous={previous} close={close} live={{ ...props, onApply: (next, intent) => {
      const result = props.onApply(next, intent);
      if (result !== false && !props.libraryId) setPrevious({ before: props.value, after: next, workKey: props.workKey, libraryId: props.libraryId });
      return result;
    } }} />, host)}
  </>;
}
