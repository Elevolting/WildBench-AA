import { Frame, X } from "lucide-react";
import { useEffect, useLayoutEffect, useId, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { figureLayoutSlots, figureLayoutSnapshot, updateFigureLayouts, type FigureLayoutSlot, figureTypeRoles, figureTypeWeights, validFigureTypeSize, type FigureTypeRole, type FigureTypeStyle, unframedTable, figureColumnVisualOrder, figureTablePreset, frameLimits, framePresets, parseFigureFrame, rankColumnWidthRange, tableDensityPresets, tableNumberLimits, validRankColumnWidth, validTableNumber, type FigureFrame, type FigureRankColumn, type FigureTable, type FigureTableDecoration, type FigureRowEmphasis } from "../../shared/figure-frame";
import { ChoiceSelect } from "./choice-select";
import { FrameTableFitPreview, FrameTableFreezePreview, FrameTableResizePreview } from "./chart-library/chart-preview";
import { readFrameShelf, updateFrameShelf, type FrameShelf } from "./figure-frame-presets";
import styles from "./figure-frame-editor.module.css";
import motion from "./motion.module.css";
import { guardPointerContinuation } from "./board-action";
import type { FigureAspectGeometry } from "./figure-frame-content";
import { verifyExportHead, type ExportHead } from "./studio/live-export-head";
import { exportChartPng } from "./chart-library/export-chart-png";
import { FigurePlacementGuides } from "./figure-placement-guides";
import { FigurePlotResize, type PlotSize } from "./figure-plot-resize";
import type { MatrixFrameContextFocus } from "./studio/_matrix/matrix-preview-context";

type Props = {
  owner: string;
  libraryId?: string;
  revision?: number | null;
  value?: FigureFrame;
  disabled?: boolean;
  nativeMatrixTable?: boolean;
  shareReader?: { denseVertical: boolean };
  sourcePlacement?: boolean;
  watermarkPlacement?: boolean;
  legendPlacement?: boolean;
  plotResize?: boolean;
  readAspectInk?: () => FigureAspectGeometry | undefined;
  readAspectViewport?: () => number | undefined;
  tableRows?: readonly { key: string; label: string }[];
  rankMeasures?: readonly { key: string; label: string; unit?: string; numeric: boolean }[];
  initialMatrixFocus?: MatrixFrameContextFocus;
  slotExportHead?: ExportHead;
  readAppliedSlotCard?: () => HTMLElement | null;
  onApply: (frame: FigureFrame | undefined) => void;
  renderPreview?: (frame: FigureFrame, paperPreview?: boolean, referenceWidth?: number, savedSlotProof?: boolean, naturalPlotPreview?: boolean) => ReactNode;
};

const ratios = [{ value: "auto", label: "原始画布" }, ...["16:9", "1:1", "9:16"].map(value => ({ value, label: value }))];
const layoutName: Record<FigureLayoutSlot, string> = { "16:9": "横版", "1:1": "方版", "9:16": "竖版" };
const positions = [{ value: "top", label: "上方" }, { value: "bottom", label: "下方" }, { value: "hidden", label: "隐藏" }];
const titleSizes = [{ value: "normal", label: "常规" }, { value: "large", label: "强调" }, { value: "small", label: "紧凑" }, { value: "hidden", label: "隐藏" }];
const tableFields = [
  ["rowHeight", "数据行最小高度"], ["headerHeight", "表头最小高度"], ["fontSize", "表格字号"],
  ["lineHeight", "文字行距"], ["paddingY", "单元格上下内边距"], ["paddingX", "单元格左右内边距"],
  ["gap", "格间距"], ["rankGap", "排名与分数间距"], ["logo", "模型图标尺寸"],
] as const;
const numberFields = [
  ["padding", "纸张内边距"], ["gap", "区块间距"], ["plotHeight", "绘图区最小高度（0 自动）"],
  ["borderWidth", "边框宽度"], ["radius", "外框圆角"],
] as const;

type FrameNumber = typeof numberFields[number][0];
function validNumber(field: FrameNumber, raw: string) {
  const [min, max] = frameLimits[field];
  const value = Number(raw);
  return raw !== "" && Number.isInteger(value) && value >= min && value <= max;
}

/** Scale an inspection copy only. Preserve the author's unscaled geometry
 * so neither advice nor a narrow dialog changes actual export layout. */
function ShareWidthSample({ authorWidth, children }: { authorWidth?: number; children: ReactNode }) {
  const view = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const [shape, setShape] = useState({ scale: 1, width: 0, height: 0 });
  useLayoutEffect(() => {
    const stage = view.current;
    const body = rail.current;
    const card = body?.firstElementChild;
    if (!stage || !body || !(card instanceof HTMLElement)) return;
    const measure = () => {
      const width = card.offsetWidth;
      const height = card.offsetHeight;
      if (width <= 0 || height <= 0 || stage.clientWidth <= 0) return;
      const scale = Math.min(390, stage.clientWidth) / width;
      setShape(prior => prior.scale === scale && prior.width === width && prior.height === height ? prior : { scale, width, height });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    observer.observe(card);
    return () => observer.disconnect();
  }, []);
  return <div ref={view} className={styles.shareStage} data-share-width-preview>
    <div className={styles.shareExtent} style={{ width: shape.width ? Math.round(shape.width * shape.scale) : undefined,
      height: shape.height ? Math.round(shape.height * shape.scale) : undefined }}>
      <div ref={rail} className={styles.shareRail} data-author-canvas-scale={shape.scale}
        style={{ width: authorWidth ?? 640, transform: "scale(" + shape.scale + ")" }}>{children}</div>
    </div>
  </div>;
}

export function FigureFrameEditor(props: Props) {
  // An open inspector cannot survive a library or artwork switch. A version
  // change of the same artwork, in contrast, leaves the draft available.
  return <FrameInspector key={JSON.stringify([props.libraryId ?? null, props.owner])} {...props} />;
}

function FrameInspector({ libraryId, revision, value, disabled, nativeMatrixTable, shareReader, sourcePlacement, watermarkPlacement, legendPlacement, plotResize, rankMeasures, tableRows, onApply, slotExportHead, readAppliedSlotCard, renderPreview, readAspectInk, readAspectViewport, initialMatrixFocus }: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const previewRoot = useRef<HTMLDivElement>(null);
  const generation = useRef(0);
  const footerTouch = useRef<{ id: number; x: number; y: number; button: HTMLButtonElement } | null>(null);
  const [opened, setOpened] = useState(false);
  const [baseRevision, setBaseRevision] = useState(revision);
  const [draft, setDraft] = useState<FigureFrame>(() => figureLayoutSnapshot(value ?? startingFrame()));
  const [slot, setSlot] = useState<FigureLayoutSlot>();
  const slotBaseline = useRef("");
  const [numberText, setNumberText] = useState<Partial<Record<FrameNumber, string>>>({});
  const [tableText, setTableText] = useState<Partial<Record<keyof typeof tableNumberLimits, string>>>({});
  const [rankKey, setRankKey] = useState("");
  const [emphasisKey, setEmphasisKey] = useState("");
  const rowKeyCounts = new Map<string, number>();
  for (const row of tableRows ?? []) rowKeyCounts.set(row.key, (rowKeyCounts.get(row.key) ?? 0) + 1);
  const uniqueTableRows = (tableRows ?? []).filter(row => rowKeyCounts.get(row.key) === 1);
  const activeEmphasisKey = uniqueTableRows.some(row => row.key === emphasisKey) ? emphasisKey : "";
  const activeEmphasis = draft.rowEmphasis?.find(row => row.key === activeEmphasisKey);

  const [freezeFirst, setFreezeFirst] = useState(false);
  const [resizeColumns, setResizeColumns] = useState(false);
  const [placement, setPlacement] = useState(false);
  const [naturalPlotEdit, setNaturalPlotEdit] = useState(false);
  const naturalPlotEligible = Boolean(plotResize && draft.ratio === "auto" && !draft.trimExtraPaper && !draft.tableOnly && !slot);
  const showNaturalPlot = naturalPlotEligible && (naturalPlotEdit || Boolean(draft.naturalPlotSize));
  const [shareReading, setShareReading] = useState(false);
  const canReadShare = Boolean(shareReader && !slot && !draft.tableOnly && draft.ratio !== "auto" && !placement);
  const showShare = canReadShare && shareReading;
  const [aspectSource, setAspectSource] = useState<FigureAspectGeometry>();
  const [aspectViewport, setAspectViewport] = useState<number>();
  // Placement changes only the shared outer frame draft, not chart data.
  const canPlace = Boolean(renderPreview && !draft.tableOnly && (nativeMatrixTable || sourcePlacement));
  const aspectPreview = !!readAspectInk && !draft.tableOnly &&
    (value?.ratio !== draft.ratio || value?.aspectInkWidth !== draft.aspectInkWidth || value?.trimExtraPaper !== draft.trimExtraPaper);
  const [typeText, setTypeText] = useState<Partial<Record<FigureTypeRole, string>>>({});
  const [widthText, setWidthText] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [shelf, setShelf] = useState<FrameShelf>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const stale = revision !== baseRevision;
  const chosen = shelf?.items.find(item => item.id === selected);
  // A partial input belongs to the dialog, not to the authored frame.
  // Keep showing the last valid geometry so clearing a number does not move the controls.
  const preview = parseFigureFrame(draft);
  const selectedRank = rankMeasures?.find(item => item.key === rankKey);
  const rankKeyCounts = new Map<string, number>();
  for (const column of rankMeasures ?? []) rankKeyCounts.set(column.key, (rankKeyCounts.get(column.key) ?? 0) + 1);
  const rankKeys = rankMeasures?.map(column => column.key) ?? [];
  const unambiguousOrder = rankKeys.length > 1 && rankKeys.length <= 64 && rankKeyCounts.size === rankKeys.length;
  const authoredOrder = figureColumnVisualOrder(rankKeys, draft.rankOrder).map(i => rankKeys[i]);
  const draggedRank = useRef<string | null>(null);
  const activeRankPosition = authoredOrder.indexOf(rankKey);
  const hiddenRankKeys = new Set(draft.rankColumns?.filter(column => column.hidden).map(column => column.key));
  const canHideRank = rankKeyCounts.get(rankKey) === 1 &&
    (rankMeasures ?? []).some(column => column.key !== rankKey && !hiddenRankKeys.has(column.key));
  const chosenColumn = draft.rankColumns?.find(item => item.key === rankKey);
  const widthsValid = Object.values(widthText).every(raw => raw === "" || validRankColumnWidth(Number(raw)));
  const validType = Object.values(typeText).every(raw => raw === "" || validFigureTypeSize(Number(raw)));
  const validDraft = !widthsValid || !validType || numberFields.some(([field]) =>
    numberText[field] !== undefined && !validNumber(field, numberText[field])) || tableFields.some(([field]) =>
    tableText[field] !== undefined && (tableText[field] === "" || !validTableNumber(field, Number(tableText[field])))) ? null : preview;

  const [exporting, setExporting] = useState(false);
  const exportRunning = useRef(false);
  const savedSlot = slot ? value?.layouts?.[slot] : undefined;
  const exportKey = opened && !stale && !disabled && !placement && !freezeFirst && !resizeColumns &&
    slotExportHead && slotExportHead.library === libraryId && slotExportHead.version === revision &&
    validDraft && savedSlot && JSON.stringify(validDraft) === JSON.stringify(savedSlot)
    ? JSON.stringify([slotExportHead, slot, savedSlot]) : "";
  const activeExport = useRef("");
  useLayoutEffect(() => { activeExport.current = exportKey; }, [exportKey]);
  useEffect(() => () => { generation.current++; }, []);
  async function downloadSlot() {
    if (!slot || !exportKey || exportRunning.current || !slotExportHead) return;
    const root = previewRoot.current;
    const previewCard = root?.querySelector<HTMLElement>("[data-figure-frame]");
    // If this slot is exactly the applied sheet, use the same authored card
    // as the ordinary PNG path. Dialog geometry is not the artwork geometry.
    const applied = readAppliedSlotCard && value && savedSlot &&
      JSON.stringify(figureLayoutSnapshot(value)) === JSON.stringify(savedSlot);
    const card = applied ? readAppliedSlotCard() : previewCard;
    if (!root || !previewCard || !card || card.dataset.frameRatio !== slot) {
      setNotice("当前版式未完成预览，请稍后重试。");
      return;
    }
    const attempt = generation.current;
    const head = { ...slotExportHead };
    const verify = async () => {
      await verifyExportHead(head);
      if (generation.current !== attempt || activeExport.current !== exportKey ||
          root !== previewRoot.current || !card.isConnected || card.dataset.frameRatio !== slot ||
          (applied && readAppliedSlotCard?.() !== card)) {
        throw new Error("版式或作品已变化，未导出图片。");
      }
    };
    exportRunning.current = true;
    setExporting(true);
    setNotice("");
    try {
      await verify();
      await exportChartPng(card, `版式-${slot.replace(":", "x")}.png`, undefined, verify);
      if (generation.current === attempt) setNotice("已导出保存的版式，作品未修改。");
    } catch (error) {
      if (generation.current === attempt) setNotice(error instanceof Error ? error.message : "未能导出版式。");
    } finally {
      exportRunning.current = false;
      setExporting(false);
    }
  }
  useEffect(() => {
    if (!opened || !readAspectViewport) return;
    let ticket = 0;
    function changed() {
      cancelAnimationFrame(ticket);
      ticket = requestAnimationFrame(() => setAspectViewport(readAspectViewport?.()));
    }
    window.addEventListener("resize", changed);
    return () => {
      cancelAnimationFrame(ticket);
      window.removeEventListener("resize", changed);
    };
  }, [opened, readAspectViewport]);

  const focusField=initialMatrixFocus?.kind==="column"?"-rank-column":initialMatrixFocus?.kind==="table"?"-table-density":initialMatrixFocus?.kind==="canvas"?"-ratio":undefined;
  useLayoutEffect(()=>{
    if(!opened||!focusField)return;
    const ticket=requestAnimationFrame(()=>{
      const field=document.getElementById(id+focusField);
      if(field instanceof HTMLElement&&dialog.current?.open&&dialog.current.contains(field)){
        field.scrollIntoView({block:"nearest",inline:"nearest"});
        field.focus({preventScroll:true});
      }
    });
    return()=>cancelAnimationFrame(ticket);
  },[opened,focusField,id]);

  function startingFrame(): FigureFrame {
    return rankMeasures ? { ...framePresets[0].frame, tableOnly: true } : framePresets[0].frame;
  }

  function refresh() {
    try {
      const fresh = readFrameShelf(libraryId);
      setShelf(fresh);
      setNotice("");
      if (selected && ![...framePresets, ...fresh.items].some(item => item.id === selected)) setSelected("");
    } catch (error) {
      setShelf(undefined);
      setNotice(error instanceof Error ? error.message : "无法读取个人外框。");
    }
  }

  function open() {
    if (disabled) return;
    generation.current++;
    setBaseRevision(revision);
    const frame = figureLayoutSnapshot(value ?? startingFrame());
    setDraft(frame);
    setSlot(undefined);
    slotBaseline.current = JSON.stringify(frame);
    setNumberText({});
    setTableText({});
    setTypeText({});
    const initialColumn=initialMatrixFocus?.kind==="column"?initialMatrixFocus.rankKey:undefined;
    setRankKey(initialColumn&&rankMeasures?.filter(item=>item.key===initialColumn).length===1?initialColumn:"");
    setFreezeFirst(false);
    setResizeColumns(false);
    setPlacement(false);
    setNaturalPlotEdit(false);
    setShareReading(false);
    setAspectSource(readAspectInk?.());
    setAspectViewport(readAspectViewport?.());
    setWidthText({});
    setSelected("");
    setName("");
    setDeleting(false);
    setBusy(false);
    refresh();
    setOpened(true);
    dialog.current?.showModal();
  }

  function close() {
    generation.current++;
    footerTouch.current = null;
    setOpened(false);
    trigger.current?.focus();
  }

  function change<K extends keyof FigureFrame>(field: K, next: FigureFrame[K]) {
    setDraft(prior => {
      const changed = { ...prior, [field]: next };
      if (field !== "rankTint") delete changed.tableOnly;
      if (field === "ratio") {
        delete changed.trimExtraPaper;
        delete changed.naturalPlotSize;
        if (next === "auto") { delete changed.aspectInkWidth; delete changed.aspectPlotHeight; }
      }
      return changed;
    });
    setDeleting(false);
  }

  function changePlotSize({ width, height }: PlotSize) {
    if (stale || disabled) return;
    setDraft(prior => {
      const next = { ...prior };
      if (width === undefined) delete next.aspectInkWidth;
      else next.aspectInkWidth = width;
      if (height === undefined || width === undefined) delete next.aspectPlotHeight;
      else next.aspectPlotHeight = height;
      if (prior.ratio === "auto" && !prior.trimExtraPaper) {
        if (width !== undefined && height !== undefined) next.naturalPlotSize = true;
        else delete next.naturalPlotSize;
      }
      return next;
    });
  }

  function tightenPaper() {
    if (!aspectSource || !draft || draft.tableOnly || stale || disabled) return;
    const geometry = aspectSource;
    setNaturalPlotEdit(false);
    setDraft(prior => {
      const next: FigureFrame = { ...prior, ratio: "auto", trimExtraPaper: true, aspectInkWidth: geometry.width };
      delete next.naturalPlotSize;
      if (geometry.plotHeight !== undefined) next.aspectPlotHeight = geometry.plotHeight;
      else delete next.aspectPlotHeight;
      return next;
    });
    setDeleting(false);
  }

  function changeType(role: FigureTypeRole, patch: FigureTypeStyle) {
    setDraft(prior => {
      const next = { ...prior.tableType };
      const item = { ...next[role], ...patch };
      if (item.size === undefined && item.weight === undefined) delete next[role];
      else next[role] = { ...(item.size !== undefined ? { size: item.size } : {}),
        ...(item.weight !== undefined ? { weight: item.weight } : {}) };
      const { tableType, ...rest } = prior;
      void tableType;
      return Object.keys(next).length ? { ...rest, tableType: next } : rest;
    });
  }

  function moveRank(from: string, to: string) {
    if (!unambiguousOrder || from === to || !authoredOrder.includes(from) || !authoredOrder.includes(to)) return;
    const next = authoredOrder.filter(key => key !== from);
    next.splice(authoredOrder.indexOf(to), 0, from);
    setDraft(prior => next.every((key, index) => key === rankKeys[index])
      ? withoutRankOrder(prior) : { ...prior, rankOrder: next });
  }
  function withoutRankOrder(frame: FigureFrame): FigureFrame {
    const { rankOrder, ...kept } = frame;
    void rankOrder;
    return kept;
  }

  function changeColumn(patch: Partial<Omit<FigureRankColumn, "key">>, key = rankKey) {
    if (!key || !rankKeyCounts.has(key)) return;
    setDraft(prior => {
      const old = prior.rankColumns ?? [];
      const existing = old.find(item => item.key === key);
      const next = { ...existing, ...patch, key };
      const kept = old.filter(item => item.key !== key);
      const col = { key, ...(next.alias ? { alias: next.alias } : {}), ...(next.headerGroup ? { headerGroup: next.headerGroup } : {}), ...(next.width !== undefined ? { width: next.width } : {}),
        ...(next.digits !== undefined ? { digits: next.digits } : {}), ...(next.showUnit ? { showUnit: next.showUnit } : {}),
        ...(next.content ? { content: next.content } : {}), ...(next.align ? { align: next.align } : {}),
        ...(next.vertical ? { vertical: next.vertical } : {}), ...(next.hidden ? { hidden: next.hidden } : {}) };
      if (Object.keys(col).length > 1) kept.push(col);
      const { rankColumns: _old, ...paper } = prior;
      void _old;
      return kept.length ? { ...paper, rankColumns: kept } : paper;
    });
  }

  function updateRankWidth(raw: string, key = rankKey) {
    setWidthText(prior => ({ ...prior, [key]: raw }));
    if (raw === "" || validRankColumnWidth(Number(raw))) changeColumn({ width: raw ? Number(raw) : undefined }, key);
  }
  function canResize(key: string) {
    return !stale && !disabled && rankKeyCounts.get(key) === 1 && !hiddenRankKeys.has(key);
  }
  function changeEmphasis(flag?: Exclude<keyof FigureRowEmphasis, "key">, enabled?: boolean) {
    if (!activeEmphasisKey) return;
    setDraft(prior => {
      const entries = (prior.rowEmphasis ?? []).filter(row => row.key !== activeEmphasisKey);
      if (flag) {
        const entry = { ...prior.rowEmphasis?.find(row => row.key === activeEmphasisKey), key: activeEmphasisKey };
        if (enabled) entry[flag] = true;
        else delete entry[flag];
        if (entry.bold || entry.outline || entry.highlight) entries.push(entry);
      }
      const next = { ...prior };
      if (entries.length) next.rowEmphasis = entries;
      else delete next.rowEmphasis;
      return next;
    });
  }

  function decorateTable(patch: Partial<FigureTableDecoration>) {
    setDraft(prior => {
      const next = { ...prior.tableDecoration, ...patch };
      if (!next.rules || next.rules === "none") {
        delete next.weight;
        delete next.dash;
      }
      const tableDecoration = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)) as FigureTableDecoration;
      const updated = { ...prior };
      if (Object.keys(tableDecoration).length) updated.tableDecoration = tableDecoration;
      else delete updated.tableDecoration;
      return updated;
    });
  }

  function resizeColumn(key: string, width: number) {
    if (!canResize(key)) return;
    setRankKey(key);
    updateRankWidth(String(width), key);
  }

  function fitRankWidth(key = rankKey) {
    const root = previewRoot.current;
    if (!root || !canResize(key)) return;
    const doc = root.ownerDocument;
    const win = doc.defaultView;
    const ctx = doc.createElement("canvas").getContext("2d");
    const cells = Array.from(root.querySelectorAll<HTMLTableCellElement>("[data-rank-fit-key]"))
      .filter(cell => cell.dataset.rankFitKey === key);
    if (!win || !ctx || !cells.length) {
      setNotice("暂时无法读取数值表预览，请手动填写列宽。");
      return;
    }
    if (doc.fonts?.status === "loading") {
      setNotice("字体正在加载，请稍后再试。");
      return;
    }
    // Each value or header/unit line is measured as unwrapped text. Use
    // the actual preview fonts, not wrapped-cell width or scrollWidth.
    let target: number = rankColumnWidthRange[0];
    for (const cell of cells) {
      const css = win.getComputedStyle(cell);
      const padding = (parseFloat(css.paddingLeft) || 0) + (parseFloat(css.paddingRight) || 0);
      const parts = Array.from(cell.querySelectorAll<HTMLElement>(cell.tagName === "TH" ? "[data-rank-fit-text]" : "[data-rank-fit-value], b[data-figure-numeric-token]"));
      let width = 60;
      for (const part of parts.length ? parts : [cell]) {
        const font = win.getComputedStyle(part);
        ctx.font = `${font.fontStyle} ${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
        const text = part.textContent?.trim() ?? "";
        const spacing = parseFloat(font.letterSpacing) || 0;
        width = Math.max(width, ctx.measureText(text).width + Math.max(0, Array.from(text).length - 1) * spacing);
      }
      target = Math.max(target, Math.ceil(width + padding + 1));
    }
    const max = rankColumnWidthRange[1];
    const bounded = Math.min(max, target);
    resizeColumn(key, bounded);
    setNotice(target > max ? `已用最大列宽 ${max} 像素，过长内容会换行。` : `草稿列宽已适合内容：${bounded} 像素。`);
  }

  const canSavePreset = validDraft && (!validDraft.tableOnly || !!(validDraft.table || validDraft.tableType || validDraft.tableDecoration || validDraft.rankTint));
  async function savePreset(type: "add" | "rename" | "delete") {
    if (!shelf || busy || (type === "add" ? !canSavePreset : !chosen)) return;
    const attempt = generation.current;
    setBusy(true);
    setNotice("");
    try {
      const result = await updateFrameShelf(shelf, type === "add"
        ? { type, name, frame: validDraft! }
        : type === "delete" ? { type, id: chosen!.id } : { type, id: chosen!.id, name },
        () => generation.current === attempt ? libraryId : "\0closed");
      if (generation.current !== attempt) return;
      setShelf(result.shelf);
      setSelected(type === "delete" ? "" : result.id);
      if (type === "delete") setName("");
      setDeleting(false);
      setNotice(type === "delete" ? "已删除个人外框；已应用的作品不变。" : "已保存到个人外框；作品未修改。");
    } catch (error) {
      if (generation.current === attempt) setNotice(error instanceof Error ? error.message : "无法保存个人外框。");
    } finally {
      if (generation.current === attempt) setBusy(false);
    }
  }

  function beginFooterTouch(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "touch" && event.isPrimary && event.button === 0 && event.nativeEvent.isTrusted) {
      footerTouch.current = { id: event.pointerId, x: event.clientX, y: event.clientY, button: event.currentTarget };
    }
  }

  function moveFooterTouch(event: PointerEvent<HTMLButtonElement>) {
    const touch = footerTouch.current;
    if (touch?.id === event.pointerId && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 8) {
      footerTouch.current = null;
    }
  }

  function abortFooterTouch(event: PointerEvent<HTMLButtonElement>) {
    if (footerTouch.current?.id === event.pointerId) footerTouch.current = null;
  }

  function finishFooterTouch(event: PointerEvent<HTMLButtonElement>) {
    const touch = footerTouch.current;
    if (touch?.id !== event.pointerId) return;
    moveFooterTouch(event);
    if (!footerTouch.current) return;
    footerTouch.current = null;
    const hit = event.currentTarget.ownerDocument.elementFromPoint(event.clientX, event.clientY);
    if (touch.button !== event.currentTarget || !hit || !touch.button.contains(hit) || touch.button.disabled) return;
    // A clean tap on a footer action can be missing its compatibility click
    // just after a captured drag. Run it once and suppress a matching follow-up.
    const action = touch.button.dataset.frameFooter;
    if (action === "cancel") cancel(event);
    if (action === "apply" || action === "reset") apply(event, action === "reset");
  }

  const footerPointerHandlers = {
    onPointerDown: beginFooterTouch, onPointerMove: moveFooterTouch,
    onPointerCancel: abortFooterTouch, onPointerUp: finishFooterTouch,
  };

  function cancel(event: MouseEvent<HTMLButtonElement>) {
    guardPointerContinuation(event.nativeEvent, event.currentTarget.ownerDocument.defaultView);
    dialog.current?.close();
  }

  function previewLayout(next: string) {
    if (stale || disabled) return;
    if (!validDraft || JSON.stringify(draft) !== slotBaseline.current) {
      setNotice("这版还有未保存的调整。请先应用，或取消后重开，再切换版式。");
      return;
    }
    const pick = figureLayoutSlots.find(ratio => ratio === next);
    const saved = pick && value?.layouts?.[pick];
    const frame = saved ? { ...saved } : figureLayoutSnapshot(value ?? startingFrame());
    if (pick && !saved) {
      frame.ratio = pick;
      delete frame.tableOnly;
      delete frame.trimExtraPaper;
      delete frame.naturalPlotSize;
      delete frame.aspectInkWidth;
      delete frame.aspectPlotHeight;
    }
    setSlot(pick);
    setDraft(frame);
    slotBaseline.current = JSON.stringify(frame);
    setNumberText({}); setTableText({}); setTypeText({}); setWidthText({});
    setSelected(""); setDeleting(false);
    setNotice(saved ? `正在预览${layoutName[pick!]}，未更改作品。` : pick ? `正在准备${layoutName[pick]}，未更改作品。` : "");
  }

  function apply(event: MouseEvent<HTMLButtonElement>, reset = false) {
    if (stale || disabled || (!reset && !validDraft)) return;
    try {
      const nextDraft = reset ? (value && unframedTable(value)) :
        validDraft?.tableOnly ? unframedTable(validDraft) : validDraft!;
      const next = updateFigureLayouts(value, nextDraft, reset ? undefined : slot);
      if (JSON.stringify(next) !== JSON.stringify(value)) onApply(next);
      guardPointerContinuation(event.nativeEvent, event.currentTarget.ownerDocument.defaultView);
      dialog.current?.close();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "外框未应用。");
    }
  }

  const options = [...framePresets, ...(shelf?.items ?? [])].map(item => ({ value: item.id, label: item.name + (item.frame.tableOnly ? "（仅表格）" : "") }));
  return <>
    <button ref={trigger} type="button" className={`${styles.trigger} ${motion.interactivePill}`}
      onClick={open} aria-disabled={disabled || undefined} aria-haspopup="dialog" aria-controls={id}>
      <Frame size={16} aria-hidden="true" /> {initialMatrixFocus?.kind==="column"?"设置所选列排版":initialMatrixFocus?.kind==="table"?"设置整表密度":initialMatrixFocus?.kind==="canvas"?"设置画布比例与留白":"外框与画布"}
    </button>
    <dialog ref={dialog} id={id} className={`${styles.dialog} ${motion.dialogEnter}`} data-export-exclude="true"
      aria-labelledby={id + "-heading"} onClose={close}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "Enter" && (event.repeat || event.nativeEvent.isComposing || event.target instanceof HTMLInputElement)) event.preventDefault();
      }}>
      <header>
        <h3 id={id + "-heading"}>外框与画布</h3>
        <button type="button" aria-label="关闭外框" onClick={() => dialog.current?.close()}><X size={17} aria-hidden="true" /></button>
      </header>
      {opened && <div className={styles.fields}>
        <div className={styles.full + " " + styles.previewGroup}>
        <label>外框预设
          <ChoiceSelect id={id + "-preset"} aria-label="外框预设" value={selected}
            options={[{ value: "", label: "当前设置" }, ...options]} onChange={next => {
              const item = [...framePresets, ...(shelf?.items ?? [])].find(entry => entry.id === next);
              setSelected(next);
              setDeleting(false);
              if (item) { setDraft(prior => {
                if (item.frame.tableOnly) {
                  const next = { ...prior };
                  if (item.frame.table) next.table = item.frame.table;
                  if (item.frame.tableType) next.tableType = { ...next.tableType, ...item.frame.tableType };
                  if (item.frame.rankTint) next.rankTint = item.frame.rankTint;
                  if (item.frame.tableDecoration) next.tableDecoration = item.frame.tableDecoration;
                  return next;
                }
                const layout = figureLayoutSnapshot(item.frame);
                // A paper-only template is not an instruction to clear the
                // author's table decoration. Full presets can still supply it.
                if (!layout.tableDecoration && prior.tableDecoration) layout.tableDecoration = prior.tableDecoration;
                if (prior.rowEmphasis) layout.rowEmphasis = prior.rowEmphasis;
                if (slot) { layout.ratio = slot; delete layout.trimExtraPaper; delete layout.naturalPlotSize; delete layout.aspectInkWidth; delete layout.aspectPlotHeight; }
                return { ...layout, ...(prior.rankColumns ? { rankColumns: prior.rankColumns } : {}), ...(prior.rankOrder ? { rankOrder: prior.rankOrder } : {}) };
              }); setNumberText({}); setTableText({}); setTypeText({}); setName(shelf?.items.some(entry => entry.id === item.id) ? item.name : ""); }
            }} />
        </label>
        <label>本作品版式
          <ChoiceSelect id={id + "-layout-slot"} aria-label="本作品版式" value={slot ?? ""}
            options={[{ value: "", label: "当前画布" }, ...figureLayoutSlots.map(ratio => ({
              value: ratio, label: `${layoutName[ratio]} ${ratio}${value?.layouts?.[ratio] ? " · 已保存" : " · 新建"}`,
            }))]} onChange={previewLayout} />
        </label>
        {slot && savedSlot && slotExportHead && <button type="button"
          disabled={!exportKey || exporting} aria-busy={exporting || undefined} onClick={() => void downloadSlot()}>
          {exporting ? "正在导出版式…" : "导出已保存版式 PNG"}
        </button>}
        <div className={styles.aspectControls}>
          <label>成品比例
            <ChoiceSelect id={id + "-ratio"} aria-label="成品比例" value={draft.ratio} options={slot ? ratios.filter(option => option.value === slot) : ratios}
              onChange={next => change("ratio", next as FigureFrame["ratio"])} />
          </label>
          {readAspectInk && !draft.tableOnly && draft.ratio !== "auto" && <label>画幅切换方式
            <ChoiceSelect id={id + "-aspect-policy"} aria-label="画幅切换方式" value={draft.aspectInkWidth !== undefined ? "keep" : "flow"}
              options={[{ value: "flow", label: "自动重排" }, { value: "keep", label: "保留当前排版", disabled: aspectSource === undefined }]}
              onChange={mode => {
                setDraft(prior => {
                  const next = { ...prior };
                  if (mode === "keep" && aspectSource !== undefined) {
                    next.aspectInkWidth = aspectSource.width;
                    if (aspectSource.plotHeight !== undefined) next.aspectPlotHeight = aspectSource.plotHeight;
                    else delete next.aspectPlotHeight;
                  } else { delete next.aspectInkWidth; delete next.aspectPlotHeight; }
                  return next;
                });
                setDeleting(false);
              }} />
            <small>{draft.aspectInkWidth !== undefined ? `保留内容宽度（${draft.aspectInkWidth} px）${draft.aspectPlotHeight ? `与绘图区高度（${draft.aspectPlotHeight} px）` : ""}。长文字仍可换行；用留白适配画幅，不裁掉数据。` :
              aspectSource === undefined ? "先应用一个外框，才有可保留的排版。" : "内容按新画幅和可用空间自动排版。"}</small>
          </label>}
        </div>
        {readAspectInk && !draft.tableOnly && !slot && <div className={styles.actions}>
          <button type="button" disabled={!aspectSource || disabled || stale || draft.trimExtraPaper === true}
            onClick={tightenPaper}>裁掉多余留白</button>
          {draft.trimExtraPaper ? <small role="status">已预览紧边画布，纸张内边距仍保留 {draft.padding} px。取消可回到原比例。</small> :
            <small>保留纸张内边距与内容，把额外留白收紧为原始比例；先预览，再应用。</small>}
        </div>}
        {naturalPlotEligible && <div className={styles.actions}>
          {!showNaturalPlot ? <button type="button" disabled={Boolean(disabled || stale || placement)} onClick={() => setNaturalPlotEdit(true)}>
            调整绘图区尺寸
          </button> : <button type="button" disabled={Boolean(disabled || stale || placement)} onClick={() => {
            changePlotSize({}); setNaturalPlotEdit(false);
          }}>恢复自动绘图区尺寸</button>}
          <small>保留原始画布比例。改动只预览，应用后才保存。</small>
        </div>}
        {draft.tableOnly && <p className={styles.full} role="status">未启用外框。调整表格不会添加水印、边距或纸张比例；如需外框，请选择上方预设或调整下方纸张参数。</p>}
        {rankMeasures && renderPreview && <div className={styles.full}>
          <button type="button" aria-pressed={freezeFirst} onClick={() => { setPlacement(false); setResizeColumns(false); setFreezeFirst(prior => !prior); }}>冻结模型列</button>
          <small>仅用于编辑时对照数据，不保存到作品或图片。</small>
          <button type="button" aria-pressed={resizeColumns} onClick={() => { setPlacement(false); setFreezeFirst(false); setResizeColumns(prior => !prior); }}>拖列表头边缘</button>
          {resizeColumns && <small>拖边缘或按方向键调宽；双击适宽。先松手看草稿，再应用。表格其他区域仍可横滑。</small>}
        </div>}
        {canPlace && preview && <button type="button" className={styles.placementMode} aria-pressed={placement}
          onClick={event => {
            const opener = event.currentTarget;
            setFreezeFirst(false);
            setResizeColumns(false);
            setPlacement(!placement);
            if (!placement && window.matchMedia("(max-width: 680px)").matches) {
              // The sticky Apply bar can hide almost all of the lower drop half.
              // Bring the opener and the drop well up together; keep native focus
              // on the button that entered the mode.
              requestAnimationFrame(() => {
                if (opener.isConnected && opener.getAttribute("aria-pressed") === "true") {
                  opener.scrollIntoView({ block: "start", inline: "nearest" });
                }
              });
            }
          }}>移动画布元素</button>}
        {canReadShare && <div className={styles.shareOptions} data-export-exclude>
          <button type="button" aria-pressed={showShare} aria-controls={id + "-preview"} onClick={event => {
            const section = event.currentTarget.parentElement;
            const scroller = section?.closest<HTMLElement>("." + styles.fields);
            setShareReading(!showShare);
            if (!showShare && section && scroller) {
              // Reveal the artwork inside the dialog without stealing keyboard
              // focus or scrolling the work behind the dialog.
              scroller.scrollTop += section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
            }
          }}>
            按 390px 分享宽度预览
          </button>
          {showShare && <p>仅缩放预览，不改稿、不改变实际 PNG。窄屏按可用宽度显示。</p>}
          {showShare && shareReader?.denseVertical && <p className={styles.shareWarning}>
            这张纵向柱图的模型较多，小图里长名称可能读不清。可回到样式，把「柱图方向」改为横向，再用「裁掉多余留白」预览长图。
          </p>}
        </div>}
        {renderPreview && preview && <FigurePlacementGuides key={placement ? JSON.stringify(["position", selected, Boolean(draft.tableOnly)]) : "preview"} frame={preview} preview={previewRoot} enabled={canPlace && placement} scope={nativeMatrixTable || legendPlacement ? "all" : watermarkPlacement ? "paper" : "source"} disabled={stale || disabled || resizeColumns || freezeFirst}
          place={(role, slot) => setDraft(prior => prior[role] === slot ? prior : { ...prior, [role]: slot })}>
          <div ref={previewRoot} id={id + "-preview"} className={styles.full + " " + styles.preview + (showShare ? " " + styles.shareReading : "")} tabIndex={0} role="region" aria-label="外框预览">
          <FrameTableFreezePreview.Provider value={freezeFirst}>
            <FrameTableResizePreview.Provider value={resizeColumns && !stale && !disabled ? { enabled: canResize, width: resizeColumn, fit: fitRankWidth } : null}>
              <FrameTableFitPreview.Provider value={resizeColumns || freezeFirst || !!selectedRank || !!draft.rankTint || !!draft.rankOrder || !!draft.tableType || !!draft.tableDecoration || !!draft.rowEmphasis}>
                {showShare ? <ShareWidthSample authorWidth={aspectViewport}>
                  {renderPreview(preview, false, aspectViewport)}
                </ShareWidthSample> : renderPreview(preview, placement || (Boolean(slot) || aspectPreview) && !resizeColumns && !freezeFirst,
                  (Boolean(slot) || aspectPreview) && !resizeColumns && !freezeFirst ? aspectViewport : undefined,
                  Boolean(slot && savedSlot) && !resizeColumns && !freezeFirst, showNaturalPlot)}
              </FrameTableFitPreview.Provider>
            </FrameTableResizePreview.Provider>
          </FrameTableFreezePreview.Provider>
          </div>
        </FigurePlacementGuides>}
        {plotResize && preview && !draft.tableOnly && (draft.ratio !== "auto" || draft.trimExtraPaper || showNaturalPlot) &&
          <FigurePlotResize preview={previewRoot} value={{ width: draft.aspectInkWidth, height: draft.aspectPlotHeight }}
            disabled={Boolean(stale || disabled || placement || showShare)} change={changePlotSize} />}
        </div>
        {rankMeasures && <fieldset className={styles.full}>
          <legend>数值表排版</legend>
          <label>表格密度
            <ChoiceSelect id={id + "-table-density"} aria-label="表格密度" value={draft.table?.density ?? ""}
              options={[{ value: "", label: "沿用旧稿外观" }, ...tableDensityPresets.map(p => ({ value: p.id, label: p.label }))]}
              onChange={next => {
                setTableText({});
                setDraft(prior => {
                  if (next) return { ...prior, table: figureTablePreset(next as FigureTable["density"]) };
                  const { table: _table, ...frame } = prior;
                  void _table;
                  return frame;
                });
              }} />
          </label>
          {draft.table && tableFields.filter(([field]) => !nativeMatrixTable || !["gap", "rankGap"].includes(field)).map(([field, label]) => {
            const value = draft.table![field];
            const [min, max] = tableNumberLimits[field];
            return <label key={field}>{label}
              <input aria-label={label} type="number" min={min} max={max} step={1}
                value={tableText[field] ?? value} onChange={event => {
                  const raw = event.currentTarget.value;
                  setTableText(prior => ({ ...prior, [field]: raw }));
                  if (raw !== "" && validTableNumber(field, Number(raw))) {
                    setDraft(prior => prior.table ? { ...prior, table: { ...prior.table, [field]: Number(raw) } } : prior);
                  }
                }} />
              <button type="button" aria-label={label + "复位"} onClick={() => {
                setTableText(prior => ({ ...prior, [field]: undefined }));
                setDraft(prior => prior.table ? { ...prior, table: { ...prior.table, [field]: figureTablePreset(prior.table.density)[field] } } : prior);
              }}>复位</button>
            </label>;
          })}
        </fieldset>}
        {rankMeasures && <fieldset className={styles.full}>
          <legend>表格文字样式</legend>
          <details className={styles.full}>
            <summary>分项字号与字重</summary>
            <p>留空表示沿用当前图表。Studio 原生矩阵没有逐指标名次，只有图库显示该项。</p>
            {figureTypeRoles.filter(role => !nativeMatrixTable || role !== "rank").map(role => {
              const label = { title: "榜单标题", header: "表头", model: "模型名", rank: "名次", value: "数值" }[role];
              const text = typeText[role];
              const invalid = text !== undefined && text !== "" && !validFigureTypeSize(Number(text));
              return <div key={role} className={styles.typeRow}>
                <label>{label}字号
                  <input type="number" min={10} max={42} step={1} placeholder="沿用"
                    aria-label={label + "字号"} value={text ?? draft.tableType?.[role]?.size ?? ""}
                    aria-invalid={invalid || undefined} onChange={event => {
                      const raw = event.currentTarget.value;
                      setTypeText(prior => ({ ...prior, [role]: raw }));
                      if (raw === "" || validFigureTypeSize(Number(raw))) changeType(role, { size: raw ? Number(raw) : undefined });
                    }} />
                </label>
                <label>{label}字重
                  <ChoiceSelect id={id + "-table-weight-" + role} aria-label={label + "字重"} value={draft.tableType?.[role]?.weight?.toString() ?? ""}
                    options={[{ value: "", label: "沿用" }, ...figureTypeWeights.map(weight => ({ value: String(weight), label: String(weight) }))]}
                    onChange={next => changeType(role, { weight: figureTypeWeights.find(weight => String(weight) === next) })} />
                </label>
                {invalid && <small>字号须为 10 到 42 的整数。</small>}
              </div>;
            })}
          </details>
        </fieldset>}
        {rankMeasures && <fieldset className={styles.full}>
          <legend>表格线与底色</legend>
          <label>格线方向
            <ChoiceSelect id={id + "-table-rules"} aria-label="格线方向" value={draft.tableDecoration?.rules ?? ""}
              options={[{ value: "", label: "沿用原表" }, { value: "none", label: "无格线" }, { value: "rows", label: "仅横线" },
                { value: "columns", label: "仅纵线" }, { value: "both", label: "横线和纵线" }]}
              onChange={value => decorateTable({ rules: value ? value as FigureTableDecoration["rules"] : undefined })} />
          </label>
          {draft.tableDecoration?.rules && draft.tableDecoration.rules !== "none" && <>
            <label>格线粗细
              <ChoiceSelect id={id + "-table-rule-weight"} aria-label="格线粗细" value={String(draft.tableDecoration.weight ?? 1)}
                options={[1, 2, 3, 4].map(n => ({ value: String(n), label: n + " 像素" }))}
                onChange={value => decorateTable({ weight: Number(value) })} />
            </label>
            <label>格线线型
              <ChoiceSelect id={id + "-table-rule-dash"} aria-label="格线线型" value={draft.tableDecoration.dash ?? "solid"}
                options={[{ value: "solid", label: "实线" }, { value: "dashed", label: "虚线" }]}
                onChange={value => decorateTable({ dash: value as FigureTableDecoration["dash"] })} />
            </label>
          </>}
          <label>单元格圆角
            <ChoiceSelect id={id + "-table-cell-radius"} aria-label="单元格圆角" value={String(draft.tableDecoration?.radius ?? "")}
              options={[{ value: "", label: "沿用原表" }, ...[0, 4, 8, 12, 16].map(n => ({ value: String(n), label: n + " 像素" }))]}
              onChange={value => decorateTable({ radius: value === "" ? undefined : Number(value) })} />
          </label>
          <label><input type="checkbox" checked={draft.tableDecoration?.striped === true}
            onChange={event => decorateTable({ striped: event.currentTarget.checked ? true : undefined })} />隔行底色</label>
          <label><input type="checkbox" checked={draft.tableDecoration?.groupFill !== undefined}
            onChange={event => decorateTable({ groupFill: event.currentTarget.checked ? "#694795" : undefined })} />自定分组底色</label>
          {draft.tableDecoration?.groupFill && <label>分组底色
            <input type="color" aria-label="分组底色" value={draft.tableDecoration.groupFill}
              onChange={event => decorateTable({ groupFill: event.currentTarget.value })} />
          </label>}
          <button type="button" onClick={() => decorateTable({ rules: undefined, radius: undefined, striped: undefined, groupFill: undefined })}>复位表格线与底色</button>
          <small>只更改表格外观。隔行底色不会取代指标色阶；分组底色只用于已命名的分组表头。</small>
        </fieldset>}
        {tableRows && <fieldset className={styles.full}>
          <legend>指定模型行强调</legend>
          <label>强调哪一行
            <ChoiceSelect id={id + "-table-emphasis-row"} aria-label="强调哪一行" value={activeEmphasisKey}
              options={[{ value: "", label: "请选择模型行" }, ...uniqueTableRows.map(row => ({ value: row.key, label: row.label }))]}
              onChange={setEmphasisKey} />
          </label>
          {uniqueTableRows.length < tableRows.length && <small>未列出身份不唯一的模型，避免把样式绑到错误的行。</small>}
          {!tableRows.length && <small>此表还没有可用的稳定行身份。</small>}
          {activeEmphasisKey && <>
            {([["bold", "加粗本行"], ["outline", "描边本行"], ["highlight", "高亮本行"]] as const).map(([flag, label]) =>
              <label key={flag}><input type="checkbox" checked={activeEmphasis?.[flag] === true}
                onChange={event => changeEmphasis(flag, event.currentTarget.checked)} />{label}</label>)}
            {activeEmphasis && <button type="button" onClick={() => changeEmphasis()}>复位此行样式</button>}
          </>}
          <small>只改这件作品的外观，重排不换行，不随个人预设复制。</small>
        </fieldset>}
        {rankMeasures && !nativeMatrixTable && <fieldset className={styles.full}>
          <legend>数值表颜色</legend>
          <label>排名着色
            <ChoiceSelect id={id + "-rank-tint"} aria-label="排名着色" value={draft.rankTint?.mode ?? ""}
              options={[{ value: "", label: "沿用原版色阶" }, { value: "scale", label: "自定色阶" },
                { value: "top", label: "仅前三名" }, { value: "off", label: "不着色" }]}
              onChange={next => {
                if (next === "scale" || next === "top") change("rankTint", { mode: next,
                  color: draft.rankTint && draft.rankTint.mode !== "off" ? draft.rankTint.color : "#694795" });
                else if (next === "off") change("rankTint", { mode: "off" });
                else setDraft(prior => { const { rankTint: _tint, ...rest } = prior; void _tint; return rest; });
              }} />
          </label>
          {draft.rankTint && draft.rankTint.mode !== "off" && <label>排名色
            <input type="color" aria-label="排名色" value={draft.rankTint.color} onChange={event => {
              const tint = draft.rankTint;
              if (tint && tint.mode !== "off") change("rankTint", { ...tint, color: event.currentTarget.value });
            }} />
          </label>}
          <p>仅按原名次上色，有效零仍可着色；缺测始终不着色。并列第三名一并着色。</p>
        </fieldset>}
        {rankMeasures && rankKeys.length > 1 && <fieldset className={styles.full}>
          <legend>成品列序</legend>
          <details className={styles.full}>
            <summary>拖动调整列序</summary>
            {unambiguousOrder ? <>
              <p>拖动左侧手柄，或用下方前移／后移按钮。仅改变成品表格的列序。</p>
              <ol className={styles.rankOrderList} aria-label="成品指标列序">
                {authoredOrder.map(key => <li key={key} onDragOver={event => {
                  if (draggedRank.current) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }
                }} onDrop={event => {
                  const from = draggedRank.current;
                  if (!from) return;
                  event.preventDefault(); draggedRank.current = null; moveRank(from, key);
                }}>
                  <span className={styles.rankDragGrip} aria-hidden="true" draggable onDragStart={event => {
                    draggedRank.current = key;
                    event.dataTransfer.setData("text/plain", "");
                    event.dataTransfer.effectAllowed = "move";
                  }} onDragEnd={() => { draggedRank.current = null; }}>⋮⋮</span>
                  <span>{rankMeasures.find(item => item.key === key)?.label}{hiddenRankKeys.has(key) ? "（已隐藏）" : ""}</span>
                </li>)}
              </ol>
            </> : <p>指标身份相同或数量超出限制，不能调整列序。</p>}
            {draft.rankOrder && <button type="button" onClick={() => setDraft(withoutRankOrder)}>恢复原始列序</button>}
          </details>
        </fieldset>}
        {rankMeasures && <fieldset className={styles.full}>
          <legend>数值列排版（仅当前作品）</legend>
          <label>选择指标列
            <ChoiceSelect id={id + "-rank-column"} aria-label="选择指标列" value={rankKey}
              options={[{ value: "", label: "请选择指标" }, ...rankMeasures.filter((m, i) => rankMeasures.findIndex(x => x.key === m.key) === i).map(m => ({ value: m.key, label: m.label + (hiddenRankKeys.has(m.key) ? "（已隐藏）" : "") }))]}
              onChange={setRankKey} />
          </label>
          {selectedRank && <>
            <p>原指标：{selectedRank.label}</p>
            {unambiguousOrder && <div className={styles.actions}>
              <button type="button" disabled={activeRankPosition < 1}
                onClick={() => moveRank(rankKey, authoredOrder[activeRankPosition - 1])}>前移指标列</button>
              <button type="button" disabled={activeRankPosition < 0 || activeRankPosition >= authoredOrder.length - 1}
                onClick={() => moveRank(rankKey, authoredOrder[activeRankPosition + 1])}>后移指标列</button>
            </div>}
            <label>
              <input type="checkbox" aria-label="从成品表格隐藏此列" checked={chosenColumn?.hidden === true}
                disabled={!chosenColumn?.hidden && !canHideRank}
                onChange={event => changeColumn({ hidden: event.currentTarget.checked ? true : undefined })} />
              从成品表格隐藏此列
            </label>
            {!chosenColumn?.hidden && !canHideRank && <small>{rankKeyCounts.get(rankKey) === 1 ? "至少保留一列指标。" : "指标身份相同，无法单独隐藏。"}</small>}
            <p>隐藏只影响表格与该表的图片，计算和源数据导出仍使用全部指标。</p>
            <label>显示简称
              <input aria-label="显示简称" type="text" maxLength={32} placeholder="留空显示原名"
                key={rankKey} defaultValue={chosenColumn?.alias ?? ""}
                onChange={event => changeColumn({ alias: event.currentTarget.value.trim() || undefined })} />
            </label>
            <small>保持手动列宽时，长表头可填「显示简称」。数值和符号不会拆行；过窄的列会保留数值所需宽度。</small>
            <label>分组表头
              <input aria-label="分组表头" type="text" maxLength={32} placeholder="留空不分组"
                key={rankKey} defaultValue={chosenColumn?.headerGroup ?? ""}
                onChange={event => changeColumn({ headerGroup: event.currentTarget.value.trim() || undefined })} />
            </label>
            <small>连续可见列填同一分组名会合并表头，原指标、单位和排序不变。</small>
            <label>列宽（像素）
              <input aria-label="列宽（像素）" type="number" placeholder="自动"
                min={rankColumnWidthRange[0]} max={rankColumnWidthRange[1]} step={1}
                value={widthText[rankKey] ?? chosenColumn?.width ?? ""} onChange={event => updateRankWidth(event.currentTarget.value)} />
            </label>
            <label>拖动调整列宽
              <input type="range" aria-label="拖动调整列宽" aria-valuetext={chosenColumn?.width ? `${chosenColumn.width} 像素` : "自动列宽"}
                min={rankColumnWidthRange[0]} max={rankColumnWidthRange[1]} step={1}
                value={chosenColumn?.width ?? Math.max(rankColumnWidthRange[0], 60 + 2 * (draft.table?.paddingX ?? 8))}
                onChange={event => updateRankWidth(event.currentTarget.value)} onDoubleClick={() => fitRankWidth()} />
            </label>
            {renderPreview && <button type="button" onClick={() => fitRankWidth()}
              disabled={chosenColumn?.hidden || rankKeyCounts.get(rankKey) !== 1}>适合内容</button>}
            {chosenColumn?.hidden && <small>此列当前隐藏，恢复显示后才能按内容适宽。</small>}
            {selectedRank.numeric && <label>显示小数位
              <ChoiceSelect id={id + "-rank-digits"} aria-label="显示小数位" value={chosenColumn?.digits?.toString() ?? ""}
                options={[{ value: "", label: "原格式" }, ...Array.from({ length: 9 }, (_, n) => ({ value: String(n), label: String(n) + " 位" }))]}
                onChange={next => changeColumn({ digits: next === "" ? undefined : Number(next) })} />
            </label>}
            {selectedRank.unit && <label>
              <input type="checkbox" checked={chosenColumn?.showUnit === true} aria-label="在表头显示原单位"
                onChange={event => changeColumn({ showUnit: event.currentTarget.checked ? true : undefined })} />
              在表头显示原单位（{selectedRank.unit}）
            </label>}
            {!nativeMatrixTable && <label>显示排名与数值
              <ChoiceSelect id={id + "-rank-content"} aria-label="显示排名与数值" value={chosenColumn?.content ?? ""}
                options={[{ value: "", label: "排名和数值" }, { value: "rank", label: "仅排名" }, { value: "score", label: "仅数值" }]}
                onChange={next => changeColumn({ content: next === "rank" || next === "score" ? next : undefined })} />
            </label>}
            <label>横向对齐
              <ChoiceSelect id={id + "-rank-align"} aria-label="横向对齐" value={chosenColumn?.align ?? ""}
                options={[{ value: "", label: "默认" }, { value: "start", label: "左对齐" },
                  { value: "center", label: "居中" }, { value: "end", label: "右对齐" },
                  ...(selectedRank.numeric ? [{ value: "decimal", label: "按小数点对齐" }] : [])]}
                onChange={next => changeColumn({ align: next === "start" || next === "center" || next === "end" || next === "decimal" && selectedRank.numeric ? next : undefined })} />
            </label>
            <label>纵向对齐
              <ChoiceSelect id={id + "-rank-vertical"} aria-label="纵向对齐" value={chosenColumn?.vertical ?? ""}
                options={[{ value: "", label: "默认" }, { value: "top", label: "贴上" },
                  { value: "middle", label: "居中" }, { value: "bottom", label: "贴下" }]}
                onChange={next => changeColumn({ vertical: next === "top" || next === "middle" || next === "bottom" ? next : undefined })} />
            </label>
            <p>仅改变图上的写法，不改原值、单位或名次。</p>
          </>}
        </fieldset>}
        <label>标题
          <ChoiceSelect id={id + "-title"} aria-label="标题层级" value={draft.title} options={titleSizes}
            onChange={next => change("title", next as FigureFrame["title"])} />
        </label>
        <label>副标题
          <ChoiceSelect id={id + "-subtitle"} aria-label="副标题层级" value={draft.subtitle} options={titleSizes.filter(item => item.value !== "large")}
            onChange={next => change("subtitle", next as FigureFrame["subtitle"])} />
        </label>
        {(["watermark", "source", "legend"] as const).map(field => <label key={field}>
          {{ watermark: "水印", source: "来源", legend: "图例" }[field]}
          <ChoiceSelect id={id + "-" + field} aria-label={{ watermark: "水印位置", source: "来源位置", legend: "图例位置" }[field]}
            value={draft[field]} options={field === "legend" ? [{ value: "auto", label: "原位置" }, ...positions] : positions}
            onChange={next => change(field, next as FigureFrame[typeof field])} />
        </label>)}
        {numberFields.map(([field, label]) => {
          const text = numberText[field];
          const invalid = text !== undefined && !validNumber(field, text);
          const describedBy = invalid ? id + "-" + field + "-range" : undefined;
          const [min, max] = frameLimits[field];
          return <label key={field}>{label}
            <input type="number" name={field} min={min} max={max} step={1}
              value={text ?? draft[field]} aria-label={label}
              aria-invalid={invalid || undefined} aria-describedby={describedBy}
              onChange={event => {
                const raw = event.currentTarget.value;
                setNumberText(prior => ({ ...prior, [field]: raw }));
                if (validNumber(field, raw)) change(field, Number(raw));
              }} />
            {invalid && <small id={describedBy}>请输入 {min} 至 {max} 的整数。</small>}
          </label>;
        })}
        <label>边框颜色
          <input type="color" aria-label="边框颜色" value={draft.borderColor} onChange={event => change("borderColor", event.currentTarget.value)} />
        </label>
        <label>纸张颜色
          <input type="color" aria-label="纸张颜色" value={draft.background === "auto" ? "#ffffff" : draft.background}
            onChange={event => change("background", event.currentTarget.value)} />
        </label>
        <button type="button" onClick={() => change("background", "auto")} disabled={draft.background === "auto"}>沿用作品底色</button>
        <label className={styles.full}>个人外框名称
          <input value={name} maxLength={48} onChange={event => { setName(event.currentTarget.value); setDeleting(false); }} />
        </label>
        <div className={styles.full + " " + styles.actions}>
          <button type="button" onClick={() => void savePreset("add")} disabled={!shelf || busy || !name.trim() || !canSavePreset}>{draft.tableOnly ? "另存表格预设" : "另存个人外框"}</button>
          {draft.tableOnly && !canSavePreset && <small>本作品的具体列序、简称和列宽不会随预设复制；可另存表格密度、文字样式、格线底色或色阶。</small>}
          {chosen && <button type="button" onClick={() => void savePreset("rename")} disabled={busy || !name.trim()}>改名</button>}
          {chosen && <button type="button" disabled={busy} onClick={() => deleting ? void savePreset("delete") : setDeleting(true)}>
            {deleting ? "确认删除个人外框" : "删除个人外框"}
          </button>}
          <button type="button" onClick={refresh} disabled={busy}>刷新个人外框</button>
        </div>
        {(notice || stale || !validDraft) && <p className={styles.full} role="status">{stale ? "作品版本已变化。此时不会应用外框，请保留预设后重新打开。" : !validDraft ? "请输入控件范围内的整数。" : notice}</p>}
      </div>}
      <footer>
        {value && !value.tableOnly && <button type="button" data-frame-footer="reset" {...footerPointerHandlers} onClick={event => apply(event, true)} disabled={stale || disabled}>恢复原外框</button>}
        <button type="button" data-frame-footer="cancel" {...footerPointerHandlers} onClick={cancel}>取消</button>
        <button type="button" className={styles.primary} data-frame-footer="apply" {...footerPointerHandlers} onClick={apply} disabled={stale || disabled || !validDraft}>{slot ? `保存${layoutName[slot]}并应用` : "应用到作品"}</button>
      </footer>
    </dialog>
  </>;
}
