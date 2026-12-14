import { validId } from "../../../shared/work-library";
import type { PurposeIntent } from "./purpose-intent";

// An independent, versioned namespace: never interpret an old description
// delta as a purpose. Custom IDs include provider + name; persist only a hash.
type Entry = Omit<PurposeIntent, "cardId"> & { kind: "purpose"; cardHash: string };
export interface PurposeFile { entry: Entry; raw: string }
const prefix = (library: string) => "wildbench.model-purpose.v1." + library + ".workspace-models.";
const key = (e: Entry) => prefix(e.operation.library) + e.cardHash + "." + e.operation.operationId;
const invalid = "用途暂存已损坏或身份不符，已保留，未应用。";
const unavailable = "浏览器不能保留本次用途，关闭前请下载未保存稿。";
const text = (value: unknown) => value === null ||
  (typeof value === "string" && value.length > 0 && value.trim() === value && !/[\r\n]/.test(value));

// Project a fixed list of scalar fields before encoding. The checksum detects
// accidental corruption only; the server receipt and head remain authoritative.
function project(cardHash: string, intent: Omit<PurposeIntent, "cardId">): Entry {
  const { original, target, attempted } = intent;
  const { id, library, operationId, baseVersion, previous } = intent.operation;
  if (typeof cardHash !== "string" || !/^[0-9a-f]{64}$/.test(cardHash) || !validId(library) || id !== "workspace-models" ||
      !validId(operationId) || !Number.isSafeInteger(baseVersion) || baseVersion < 1 ||
      !text(original) || !text(target) || (previous ? !validId(previous.operationId) ||
        previous.operationId === operationId || previous.baseVersion !== baseVersion ||
        !text(attempted) || attempted === original : attempted !== undefined || original === target)) throw new Error(invalid);
  const operation = { id, library, operationId, baseVersion,
    previous: previous ? { operationId: previous.operationId, baseVersion } : undefined };
  return { kind: "purpose", cardHash, operation, original, target, attempted };
}
function encode(entry: Entry) {
  if ([entry.target, entry.original, entry.attempted].some(value => value && value.length > 4096)) {
    throw new Error("用途超过 4096 个字符，关闭前请下载未保存稿。");
  }
  const json = JSON.stringify(entry);
  let hash = 2166136261;
  for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 16777619);
  const raw = JSON.stringify([hash >>> 0, json]);
  if (raw.length > 32768) throw new Error(unavailable);
  return raw;
}

export function verifyPurpose(file: PurposeFile, hash: string, intent: PurposeIntent) {
  if (encode(project(hash, intent)) !== file.raw || localStorage.getItem(key(file.entry)) !== file.raw) {
    throw new Error("用途暂存已变更，请重新打开原模型卡。");
  }
}
export function forgetPurpose(file: PurposeFile) {
  if (localStorage.getItem(key(file.entry)) !== file.raw) throw new Error("用途暂存已变更，未清除。");
  localStorage.removeItem(key(file.entry));
}
export function restorePurpose(file: PurposeFile, library: string, hash: string, cardId: string): PurposeIntent {
  const { operation, original, target, attempted } = file.entry;
  const intent = { operation, cardId, original, target, attempted };
  if (operation.library !== library || !cardId.startsWith("custom:")) throw new Error(invalid);
  verifyPurpose(file, hash, intent);
  return intent;
}

export function persistPurpose(hash: string, intent: PurposeIntent, prior?: PurposeFile):
    { file?: PurposeFile; issue?: string } {
  if (prior) {
    const old = restorePurpose(prior, intent.operation.library, hash, intent.cardId);
    if (old.operation.baseVersion !== intent.operation.baseVersion || old.original !== intent.original) throw new Error(invalid);
    if (intent.operation.operationId === old.operation.operationId) {
      verifyPurpose(prior, hash, intent);
      return { file: prior };
    }
    if (intent.operation.previous?.operationId !== (old.operation.previous ?? old.operation).operationId ||
        intent.attempted !== (old.attempted === undefined ? old.target : old.attempted)) throw new Error(invalid);
  }
  if (!hash) return { issue: unavailable };
  let entry: Entry, raw: string;
  try {
    entry = project(hash, intent);
    raw = encode(entry);
  } catch (error) { return { issue: String(error) }; }
  try {
    if (localStorage.getItem(key(entry)) !== null) throw new Error(invalid);
    localStorage.setItem(key(entry), raw);
    if (localStorage.getItem(key(entry)) !== raw) throw new Error(unavailable);
  } catch { return { issue: unavailable }; }
  if (prior) try { forgetPurpose(prior); } catch { /* Do not remove a replacement. */ }
  return { file: { entry, raw } };
}

export function readPurposes(library: string, cardHash?: string) {
  const files: PurposeFile[] = [];
  let issue = "";
  const scope = prefix(library) + (cardHash ? cardHash + "." : "");
  if (validId(library)) try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(scope)) continue;
      try {
        const raw = localStorage.getItem(name);
        if (!raw || raw.length > 32768) throw new Error(invalid);
        const parsed = JSON.parse(JSON.parse(raw)[1]) as Entry;
        const entry = project(parsed.cardHash, parsed);
        if (name !== key(entry) || encode(entry) !== raw) throw new Error(invalid);
        files.push({ entry, raw });
      } catch { issue = invalid; }
    }
  } catch { issue = unavailable; }
  return { files, issue };
}
