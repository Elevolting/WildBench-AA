import { parseCustomData, readDetails, serializeCustomData } from "../../../shared/model-card-records";
import { validId } from "../../../shared/work-library";
import type { ModelOperation } from "../joined-model-description";

type Text = string | null;
interface Entry {
  operation: ModelOperation;
  cardHash: string;
  original: Text;
  target: Text;
  attempted?: Text;
}
export interface DescriptionFile { entry: Entry; raw?: string; issue?: string }

const id = "workspace-models";
const prefix = (library: string) => "wildbench.model-description.v1." + library + "." + id + ".";
const key = (entry: Entry) => prefix(entry.operation.library) + entry.cardHash + "." + entry.operation.operationId;
const offline = "浏览器无法持久保留本次简介，请在关闭前下载未保存稿。";
const invalid = "模型简介暂存已损坏或身份不符，已保留，未应用。";
const allowed = (value: unknown) => value === null || typeof value === "string" && !!value && value.trim() === value;
const bounded = (text: Text) => !text || text.length <= 4096;

export async function descriptionHash(cardId: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cardId));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Accidental corruption check only. Do not store the model, name, purpose, colours or assets.
function encode(entry: Entry) {
  const text = JSON.stringify(entry);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return JSON.stringify([hash >>> 0, text]);
}
function validate(library: string, entry: Entry) {
  const op = entry.operation;
  const valid = (ref: { operationId: string; baseVersion: number }) =>
    validId(ref.operationId) && Number.isSafeInteger(ref.baseVersion) && ref.baseVersion > 0;
  if (!validId(library) || !valid(op) || op.library !== library || op.id !== id ||
      !/^[0-9a-f]{64}$/.test(entry.cardHash) || !allowed(entry.original) || !allowed(entry.target) ||
      (op.previous ? !valid(op.previous) || op.previous.baseVersion > op.baseVersion ||
        op.previous.operationId === op.operationId || !allowed(entry.attempted) || entry.attempted === entry.original
        : entry.attempted !== undefined || entry.target === entry.original)) throw new Error(invalid);
}
export function verifyDescription(file: DescriptionFile) {
  if (file.raw && localStorage.getItem(key(file.entry)) !== file.raw) {
    throw new Error("暂存已在其他页面变更，请重新打开原卡。");
  }
}
export function forgetDescription(file: DescriptionFile) {
  if (!file.raw) return;
  verifyDescription(file);
  localStorage.removeItem(key(file.entry));
}
export function stageDescription(library: string, cardHash: string, version: number, original: Text,
    target: Text, prior?: DescriptionFile): DescriptionFile {
  const operation: ModelOperation = { id, library, baseVersion: version, operationId: crypto.randomUUID() };
  const entry: Entry = { operation, cardHash, original, target };
  if (prior) {
    verifyDescription(prior);
    validate(library, prior.entry);
    if (cardHash !== prior.entry.cardHash) throw new Error(invalid);
    if (target === prior.entry.target) return prior;
    const first = prior.entry.operation.previous ?? prior.entry.operation;
    operation.previous = { operationId: first.operationId, baseVersion: first.baseVersion };
    entry.original = prior.entry.original;
    entry.attempted = prior.entry.attempted === undefined ? prior.entry.target : prior.entry.attempted;
  }
  validate(library, entry);
  if (!bounded(entry.original) || !bounded(target) || !bounded(entry.attempted ?? null)) {
    return { entry, issue: "单份简介超过 4096 个字符，未写入浏览器暂存，请在关闭前下载。" };
  }
  const raw = encode(entry);
  try {
    if (raw.length > 32768 || localStorage.getItem(key(entry)) !== null) throw new Error(offline);
    localStorage.setItem(key(entry), raw);
    if (localStorage.getItem(key(entry)) !== raw) throw new Error(offline);
  } catch { return { entry, issue: offline }; }
  if (prior) try { forgetDescription(prior); } catch { /* Retain a replacement for review. */ }
  return { entry, raw };
}
export function readDescriptions(library: string, cardHash?: string) {
  const files: DescriptionFile[] = [];
  let issue = "";
  const scope = prefix(library) + (cardHash ? cardHash + "." : "");
  if (validId(library)) try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(scope)) continue;
      try {
        const raw = localStorage.getItem(name);
        if (!raw || raw.length > 32768) throw new Error(invalid);
        const entry = JSON.parse(JSON.parse(raw)[1]) as Entry;
        validate(library, entry);
        if (key(entry) !== name || encode(entry) !== raw || !bounded(entry.original) ||
            !bounded(entry.target) || !bounded(entry.attempted ?? null)) throw new Error(invalid);
        files.push({ entry, raw });
      } catch { issue = invalid; }
    }
  } catch { issue = offline; }
  return { files, issue };
}

// Construct a portable download on demand, never persist it in browser storage.
export function descriptionDraft(models: string, cardId: string, target: Text) {
  const data = parseCustomData(models);
  const card = data.models.find(item => item.id === cardId);
  if (!card || !cardId.startsWith("custom:") || Object.hasOwn(data.descriptions, cardId)) throw new Error(invalid);
  card.details = readDetails({ ...card.details, description: target ?? undefined });
  return serializeCustomData(data);
}
