import { figurePresets, reusableStyle, readFigureStyle, type FigureChannel, type FigureStyle } from "../../shared/figure-style";
import { takesChannel, type FigureMode } from "./figure-scope";

export interface PersonalPreset { id: string; name: string; style: FigureStyle }
export interface Shelf { key: string; raw: string | null; items: PersonalPreset[] }

export const channelNames: Record<FigureChannel, string> = {
  background: "背景", text: "文字色", grid: "网格与分隔线", accent: "强调色",
  positive: "正值色", neutral: "中值色", negative: "负值色", distribution: "分布条", palette: "色板",
  font: "字体", fontSize: "字号", fontWeight: "字重", barWidth: "条宽", radius: "圆角",
  spacing: "间距", lineStyle: "线型", pointShape: "点形", labelPosition: "标签位置", legend: "图例",
};

/** Examples, not an exhaustive list. A preset may span several independent charts. */
export function presetExamples(style: FigureStyle) {
  const examples: [FigureMode, string][] = [
    ["distribution", "分布图"], ["bars", "柱状图"], ["gap", "差距图"], ["series", "折线图"],
    ["scatter", "散点图"], ["heatmap", "热力图"], ["correlation", "相关图"],
  ];
  const matches = examples.filter(([view]) => style.applied?.some(key => takesChannel(view, key)));
  return matches.slice(0, 2).map(([, title]) => title).join("、") || "适用图型";
}

export function presetUse(mode: FigureMode, style: FigureStyle) {
  const here: string[] = [], other: string[] = [];
  for (const key of style.applied ?? []) {
    (takesChannel(mode, key) ? here : other).push(channelNames[key]);
  }
  const elsewhere = other.length > 0 && !here.length;
  const label = !other.length ? presetScope(style)
    : elsewhere ? "本图不使用：" + other.join("、")
    : "本图：" + here.join("、") + "；其他视图：" + other.join("、");
  return { elsewhere, label };
}

export function figureBrushKey(libraryId?: string) {
  return "wildbench.figure-brush.v1:" + JSON.stringify(libraryId ?? null);
}

export function figureBrushDestination(mode: FigureMode, source: FigureStyle, target?: FigureStyle) {
  const portable = reusableStyle(source);
  const all = portable.applied ?? Object.keys(channelNames) as FigureChannel[];
  const available = all.filter(key => takesChannel(mode, key) &&
    !(key === "background" && target?.frame?.background && target.frame.background !== "auto") &&
    !(key === "legend" && target?.frame?.legend && target.frame.legend !== "auto"));
  const skipped = all.filter(key => !available.includes(key));
  if (!available.length) return { available, skipped, next: undefined };
  const partial: FigureStyle = { ...figurePresets[0].style, applied: [...available].sort() };
  for (const key of available) Object.assign(partial, { [key]: portable[key] });
  return { available, skipped, next: readFigureStyle(partial) };
}

export function presetScope(style: FigureStyle) {
  return style.applied ? "只调：" + style.applied.map(key => channelNames[key]).join("、") : "";
}

/** A typography-only preset has no searchable color, even if the wire format has defaults. */
export function presetColors(style: FigureStyle) {
  const keys = ["background", "text", "grid", "accent", "distribution", "positive", "neutral", "negative", "palette"] as const;
  return keys.flatMap(key => !style.applied || style.applied.includes(key) ? style[key] : []);
}

const visibleName = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u;

function nameKey(value: string) {
  return value.replace(/\u200b/g, "").replace(/ {2,}/g, " ").trim();
}

/** Fold the same invisible paste separator as name conflicts, but preserve emoji joiners. */
export function presetSearchText(value: string) {
  return nameKey(value.normalize("NFKC")).toLowerCase();
}

/** Disambiguate old entries in the list and confirmation only. Do not change their stored names. */
export function presetLabels(items: readonly PersonalPreset[]) {
  const counts = new Map<string, number>();
  for (const { name } of [...figurePresets, ...items]) {
    const key = nameKey(name);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Map(items.map(({ id, name }, i) => {
    const display = !visibleName.test(name) ? "空白名称 · 第 " + (i + 1) + " 项"
      : (counts.get(nameKey(name)) ?? 0) > 1 ? name + "〔同名 · 第 " + (i + 1) + " 项〕" : name;
    return [id, display] as const;
  }));
}

/** The user can correct this problem by editing the name; storage and cross-tab errors are separate. */
export class PresetNameError extends Error {}

function checkedName(input: string, items: readonly PersonalPreset[], editedId?: string) {
  const name = input.trim().normalize("NFC");
  if (!name || name.length > 48 || /[\r\n\t]/.test(name)) throw new PresetNameError("名称应为 1 至 48 个字符。");
  // Old shelves remain readable and can be repaired by ID. For a new label,
  // compare what is drawn, without rewriting the name or stripping emoji joiners.
  const key = (value: string) => editedId ? nameKey(value) : value;
  if (editedId && !visibleName.test(name)) {
    throw new PresetNameError("预设名称需要包含可见字符。");
  }
  const candidate = key(name);
  if ([...figurePresets, ...items].some(item => item.id !== editedId && key(item.name) === candidate)) {
    throw new PresetNameError("此名称已使用，请换一个名称。");
  }
  return name;
}

/** Settings are local to this browser and the explicitly joined library, not shared catalog entries. */
export function readShelf(libraryId?: string, store: Pick<Storage, "getItem"> = localStorage): Shelf {
  const key = "wildbench.figure-presets.v1:" + JSON.stringify(libraryId ?? null);
  const raw = store.getItem(key);
  const records: unknown = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(records) || records.length > 96) throw new Error("个人预设列表无法读取，原记录未改动。");
  const items: PersonalPreset[] = [];
  for (const record of records) {
    if (!record || typeof record.id !== "string" || !/^my-[\da-f-]{36}$/i.test(record.id) ||
      items.some(item => item.id === record.id) || typeof record.name !== "string") {
      throw new Error("个人预设标识无效，原记录未改动。");
    }
    items.push({ id: record.id, name: checkedName(record.name, items), style: reusableStyle(readFigureStyle(record.style)) });
  }
  return { key, raw, items };
}

type ShelfAction = { type: "add"; style: FigureStyle; name: string }
  | { type: "rename"; id: string; name: string } | { type: "delete"; id: string };

export async function updateShelf(shelf: Shelf, action: ShelfAction, store: Pick<Storage, "getItem" | "setItem"> = localStorage) {
  if (!navigator.locks) throw new Error("此环境不支持安全保存个人预设，仍可把样式应用到作品。");
  return navigator.locks.request(shelf.key, { ifAvailable: true }, async lock => {
    if (!lock || store.getItem(shelf.key) !== shelf.raw) {
      throw new Error("另一页面正在更新或已改动个人预设，请刷新预设后再试。");
    }
    const id = action.type === "add" ? "my-" + crypto.randomUUID() : action.id;
    const name = action.type === "delete" ? "" : checkedName(action.name, shelf.items, id);
    let items: PersonalPreset[];
    if (action.type === "add") {
      if (shelf.items.length >= 96) throw new Error("已有 96 个个人预设，请先整理。");
      items = [...shelf.items, { id, name, style: reusableStyle(action.style) }];
    } else {
      if (!shelf.items.some(item => item.id === id)) throw new Error("找不到该个人预设。");
      items = action.type === "rename" ? shelf.items.map(item => item.id === id ? { ...item, name } : item)
        : shelf.items.filter(item => item.id !== id);
    }
    const raw = JSON.stringify(items);
    store.setItem(shelf.key, raw);
    return { shelf: { key: shelf.key, raw, items }, id };
  });
}

export function figureStyleMessage(error: unknown) {
  return error instanceof Error ? error.message : "无法读写此浏览器的个人预设。";
}

export function figureShelfError(error: unknown) {
  if (error instanceof DOMException && error.name === "QuotaExceededError") {
    return "此浏览器存储空间不足，预设未保存。作品未改动，请整理预设后重试。";
  }
  if (error instanceof DOMException || error instanceof TypeError) {
    return "此浏览器无法使用本地存储，个人预设未更新。仍可把样式应用到作品。";
  }
  if (error instanceof SyntaxError) return "个人预设格式无法读取，原记录未改动。";
  return figureStyleMessage(error);
}
