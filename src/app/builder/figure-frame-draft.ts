// Pure authored-frame transformations. The inspector retains all owner, revision, focus, and validation guards.
import { figureLayoutSnapshot, type FigureLayoutSlot } from "../../shared/figure-frame";
import type { FigureFrame, FigureTypeRole, FigureTypeStyle, FigureRankColumn, FigureRowEmphasis, FigureTableDecoration } from "../../shared/figure-frame";

export function updateFrameField<K extends keyof FigureFrame>(prior: FigureFrame, field: K, next: FigureFrame[K]): FigureFrame {
  const changed = { ...prior, [field]: next };
  if (field !== "rankTint") delete changed.tableOnly;
  if (field === "ratio") {
    delete changed.trimExtraPaper;
    delete changed.naturalPlotSize;
    if (next === "auto") { delete changed.aspectInkWidth; delete changed.aspectPlotHeight; }
  }
  return changed;
}

export function updateFramePlotSize(prior: FigureFrame, { width, height }: {width?: number; height?: number}): FigureFrame {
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
}

export function tightenFramePaper(prior: FigureFrame, geometry: {width: number; plotHeight?: number}): FigureFrame {
  const next: FigureFrame = { ...prior, ratio: "auto", trimExtraPaper: true, aspectInkWidth: geometry.width };
  delete next.naturalPlotSize;
  if (geometry.plotHeight !== undefined) next.aspectPlotHeight = geometry.plotHeight;
  else delete next.aspectPlotHeight;
  return next;
}

export function updateFrameType(prior: FigureFrame, role: FigureTypeRole, patch: FigureTypeStyle): FigureFrame {
  const next = { ...prior.tableType };
  const item = { ...next[role], ...patch };
  if (item.size === undefined && item.weight === undefined) delete next[role];
  else next[role] = { ...(item.size !== undefined ? { size: item.size } : {}),
    ...(item.weight !== undefined ? { weight: item.weight } : {}) };
  const { tableType, ...rest } = prior;
  void tableType;
  return Object.keys(next).length ? { ...rest, tableType: next } : rest;
}

export function updateFrameColumn(prior: FigureFrame, key: string, patch: Partial<Omit<FigureRankColumn,"key">>): FigureFrame {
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
}

export function updateFrameEmphasis(prior: FigureFrame, activeEmphasisKey: string, flag?: Exclude<keyof FigureRowEmphasis,"key">, enabled?: boolean): FigureFrame {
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
}

export function updateFrameDecoration(prior: FigureFrame, patch: Partial<FigureTableDecoration>): FigureFrame {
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
}

export function newFrameLayout(initial: FigureFrame, slot: FigureLayoutSlot): FigureFrame {
  const frame = figureLayoutSnapshot(initial);
  frame.ratio = slot;
  delete frame.tableOnly;
  delete frame.trimExtraPaper;
  delete frame.naturalPlotSize;
  delete frame.aspectInkWidth;
  delete frame.aspectPlotHeight;
  return frame;
}

/** Personal templates never rebind the current work's stable row or column keys. */
export function applyFramePreset(prior: FigureFrame, preset: FigureFrame, slot: FigureLayoutSlot | undefined): FigureFrame {
  if (preset.tableOnly) {
    const next = { ...prior };
    if (preset.table) next.table = preset.table;
    if (preset.tableType) next.tableType = { ...prior.tableType, ...preset.tableType };
    if (preset.rankTint) next.rankTint = preset.rankTint;
    if (preset.tableDecoration) next.tableDecoration = preset.tableDecoration;
    return next;
  }
  const layout = slot ? newFrameLayout(preset, slot) : figureLayoutSnapshot(preset);
  if (!layout.tableDecoration && prior.tableDecoration) layout.tableDecoration = prior.tableDecoration;
  if (prior.rowEmphasis) layout.rowEmphasis = prior.rowEmphasis;
  if (prior.rankColumns) layout.rankColumns = prior.rankColumns;
  if (prior.rankOrder) layout.rankOrder = prior.rankOrder;
  return layout;
}
