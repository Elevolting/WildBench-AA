import { customModel, readDetails, readHexColor, type CustomModelInput } from "../../../shared/model-card-records";
import { validId } from "../../../shared/work-library";

export type ActionSource = { library: string; id: string; batch?: string; baseVersion: number; cardId: string };
export type CardAction = { kind: "edit"; input: CustomModelInput } | { kind: "color"; color: string | null } | { kind: "remove" } |
  { kind: "text"; summary: string; useCase: string };
export type ActionEntry = ActionSource & { operationId: string; change: CardAction };
export type ActionFile = { entry: ActionEntry; raw?: string; issue?: string };

const prefix = (library: string, id: string) => "wildbench.card-action.v1." + library + "." + id + ".";
const key = (e: ActionEntry) => prefix(e.library, e.id) + e.operationId;
const invalid = "模型卡操作待稿已变更或损坏，未应用。";
const offline = "浏览器无法保留本次操作，未写入工作库。请在关闭前下载待稿。";

// Data only: never rehydrate an editor, apply a deletion, or mix with live
// fields on reload. Every entry refers to one operation, not a whole catalog.
function encode(entry: ActionEntry) {
  const { library, id, baseVersion, cardId, operationId, change, batch } = entry;
  const scope = batch === undefined ? id === "workspace-models" :
    typeof batch === "string" && /^[0-9a-f]{64}$/.test(batch) && /^legacy-[0-9a-f]{64}$/.test(id);
  if (!validId(library) || !scope || !validId(operationId) || !Number.isSafeInteger(baseVersion) ||
      baseVersion < 1 || typeof cardId !== "string" || !cardId.startsWith("custom:")) throw new Error(invalid);
  const [provider, name] = JSON.parse(cardId.slice(7));
  if (customModel({ name, provider }).id !== cardId) throw new Error(invalid);
  let checked: CardAction;
  if (change.kind === "edit") {
    const { name, provider, color, details } = change.input;
    customModel({ name, provider, details: readDetails(details) });
    if (color !== null) readHexColor(color);
    checked = { kind: "edit", input: { name, provider, color, details: {
      version: details?.version, purpose: details?.purpose, description: details?.description, sourceUrl: details?.sourceUrl,
    } } };
  } else if (change.kind === "color") {
    if (change.color !== null) readHexColor(change.color);
    checked = { kind: "color", color: change.color };
  } else if (change.kind === "remove") checked = { kind: "remove" };
  else if (batch && change.kind === "text" && typeof change.summary === "string" && typeof change.useCase === "string") {
    checked = { kind: "text", summary: change.summary, useCase: change.useCase };
  } else throw new Error(invalid);
  const text = JSON.stringify({ library, id, baseVersion, cardId, operationId, change: checked, batch });
  if (text !== JSON.stringify(entry)) throw new Error(invalid);
  if (text.length > 131072) throw new Error(offline);
  // Detect accidental corruption. A local checksum is never a write receipt.
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return JSON.stringify([hash >>> 0, text]);
}

export function stageAction(source: ActionSource, change: CardAction, last?: ActionFile): ActionFile {
  const { library, id, baseVersion, cardId } = source;
  const entry = { library, id, baseVersion, cardId, operationId: last?.entry.operationId ?? crypto.randomUUID(), change, ...(source.batch ? { batch: source.batch } : {}) };
  if (last && JSON.stringify(entry) === JSON.stringify(last.entry) && last.raw) {
    verifyAction(last);
    return last;
  }
  if (last) entry.operationId = crypto.randomUUID();
  const raw = encode(entry);
  try {
    if (localStorage.getItem(key(entry)) !== null) throw new Error(offline);
    localStorage.setItem(key(entry), raw);
    if (localStorage.getItem(key(entry)) !== raw) throw new Error(offline);
    return { entry, raw };
  } catch { return { entry, issue: offline }; }
}

export function verifyAction(file: ActionFile) {
  if (!file.raw) throw new Error(file.issue || offline);
  if (encode(file.entry) !== file.raw || localStorage.getItem(key(file.entry)) !== file.raw) throw new Error(invalid);
}
export function forgetAction(file: ActionFile) {
  verifyAction(file);
  localStorage.removeItem(key(file.entry));
}

export function readActions(library: string, id: string, batch?: string) {
  const files: ActionFile[] = [];
  let issue = "";
  if (validId(library) && validId(id)) try {
    const scope = prefix(library, id);
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(scope)) continue;
      try {
        const raw = localStorage.getItem(name);
        if (!raw || raw.length > 524288) throw new Error(invalid);
        const entry = JSON.parse(JSON.parse(raw)[1]) as ActionEntry;
        if (entry.library !== library || entry.id !== id || key(entry) !== name || encode(entry) !== raw) throw new Error(invalid);
        if (entry.batch === batch) files.push({ entry, raw });
      } catch { issue = invalid; }
    }
  } catch { issue = offline; }
  return { files, issue };
}
