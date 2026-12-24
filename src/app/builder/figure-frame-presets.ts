import { framePresets, portableFigureFrame, readFigureFrame, type FigureFrame } from "../../shared/figure-frame";
import { presetSearchText } from "./figure-presets";

/** A frame never carries the work title, chart data, row colors or preset pointers. */
export interface PersonalFramePreset { id: string; name: string; frame: FigureFrame }
export interface FrameShelf {
  readonly key: string;
  readonly raw: string | null;
  readonly items: readonly PersonalFramePreset[];
}
type FrameAction = { type: "add"; name: string; frame: FigureFrame }
  | { type: "rename"; id: string; name: string }
  | { type: "delete"; id: string };
type FrameStorage = Pick<Storage, "getItem" | "setItem">;
export class FramePresetNameError extends Error {}

const shelfKey = (id?: string) => "wildbench.figure-frame-presets.v1:" + JSON.stringify(id ?? null);
const invalid = () => new Error("个人外框列表无法读取，原记录未改动。");
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const limit = 96;

function checkedName(input: string, items: readonly PersonalFramePreset[], except?: string) {
  const name = input.trim().normalize("NFC");
  if (!/[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u.test(name) ||
    name.length > 48 || /[\r\n\t]/.test(name)) {
    throw new FramePresetNameError("外框名称应为 1 至 48 个可见字符。");
  }
  const key = presetSearchText(name);
  if ([...framePresets, ...items].some(it => it.id !== except && presetSearchText(it.name) === key)) {
    throw new FramePresetNameError("外框名称已使用，请换一个名称。");
  }
  return name;
}

function decode(raw: string | null): PersonalFramePreset[] {
  if (raw === null) return [];
  try {
    const record = JSON.parse(raw);
    if (typeof record?.revision !== "string" || !uuid.test(record.revision) ||
      !Array.isArray(record.items) || record.items.length > limit) throw invalid();
    const items: PersonalFramePreset[] = [];
    for (const item of record.items) {
      if (typeof item?.id !== "string" || !item.id.startsWith("frame-") || !uuid.test(item.id.slice(6)) ||
        items.some(it => it.id === item.id) || typeof item.name !== "string") throw invalid();
      items.push({ id: item.id, name: checkedName(item.name, items), frame: portableFigureFrame(readFigureFrame(item.frame)) });
    }
    return items;
  } catch {
    throw invalid();
  }
}

export function readFrameShelf(libraryId?: string, store: Pick<Storage, "getItem"> = localStorage): FrameShelf {
  const key = shelfKey(libraryId);
  const raw = store.getItem(key);
  return { key, raw, items: decode(raw) };
}

/** Lock the library the dialog actually displayed. Never retry under a new identity. */
export async function updateFrameShelf(
  shelf: FrameShelf, action: FrameAction, currentLibrary?: () => string | undefined,
  store: FrameStorage = localStorage,
) {
  const { key, raw: expected } = shelf;
  const change = action.type === "add" ? { ...action, frame: portableFigureFrame(readFigureFrame(action.frame)) } : { ...action };
  if (!navigator.locks) throw new Error("此环境不支持安全保存个人外框，仍可把外框应用到作品。");
  return navigator.locks.request(key, { ifAvailable: true }, async lock => {
    if (currentLibrary && shelfKey(currentLibrary()) !== key) throw new Error("工作库已切换，请重新打开外框。");
    if (!lock || store.getItem(key) !== expected) throw new Error("其他页面已更新或正在更新，请刷新外框列表后再试。");
    // Decode the CAS snapshot, not the editor's mutable preview. A new revision
    // also rejects stale operations after a rename-away / rename-back sequence.
    const items = decode(expected);
    const id = change.type === "add" ? "frame-" + crypto.randomUUID() : change.id;
    if (change.type === "add") {
      if (items.length >= limit) throw new Error("已有 96 个个人外框，请先整理。");
      items.push({ id, name: checkedName(change.name, items), frame: change.frame });
    } else {
      const index = items.findIndex(it => it.id === id);
      if (index < 0) throw new Error("找不到该个人外框。");
      if (change.type === "delete") items.splice(index, 1);
      else items[index].name = checkedName(change.name, items, id);
    }
    const raw = JSON.stringify({ revision: crypto.randomUUID(), items });
    store.setItem(key, raw);
    return { shelf: { key, raw, items }, id };
  });
}
