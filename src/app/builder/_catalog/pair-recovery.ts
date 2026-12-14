import { validId } from "../../../shared/work-library";
import type { CardPair, ModelOperation } from "../joined-model-description";

type Entry = { kind: "pair"; cardHash: string; operation: ModelOperation; original: CardPair; target: CardPair };
export interface PairFile { entry: Entry; raw?: string; issue?: string }

const id = "workspace-models";
const prefix = (library: string) => "wildbench.model-pair.v1." + library + "." + id + ".";
const key = (e: Entry) => prefix(e.operation.library) + e.cardHash + "." + e.operation.operationId;
const invalid = "双项待稿已损坏或身份不符，未应用。";
const offline = "浏览器不能保留本次双项修改。未写入工作库，请在关闭前下载。";
const allowed = (text: unknown) => text === null || (typeof text === "string" && !!text && text.trim() === text);

// Bind exactly two deltas to one operation. The key never contains names;
// neither a current card nor a whole catalog is used to rebuild a download.
function project(library: string, cardHash: string, baseVersion: number, operationId: string,
    original: CardPair, target: CardPair): Entry {
  if (!validId(library) || !validId(operationId) || !Number.isSafeInteger(baseVersion) || baseVersion < 1 ||
      typeof cardHash !== "string" || !/^[0-9a-f]{64}$/.test(cardHash) ||
      !allowed(original.description) || !allowed(original.purpose) || !allowed(target.description) ||
      !allowed(target.purpose) || original.description === target.description || original.purpose === target.purpose) {
    throw new Error(invalid);
  }
  const values = ({ description, purpose }: CardPair) => ({ description, purpose });
  return { kind: "pair", cardHash, operation: { id, library, operationId, baseVersion },
    original: values(original), target: values(target) };
}
function encode(entry: Entry) {
  const { library, operationId, baseVersion } = entry.operation;
  const canonical = project(library, entry.cardHash, baseVersion, operationId, entry.original, entry.target);
  const json = JSON.stringify(canonical);
  if (json !== JSON.stringify(entry)) throw new Error(invalid);
  if ([...Object.values(entry.original), ...Object.values(entry.target)].some(value => value && value.length > 4096)) {
    throw new Error("双项待稿有字段超过 4096 个字符，未写入工作库。关闭前请下载。");
  }
  // Detect accidental corruption only. The exact live receipt is authoritative.
  let hash = 2166136261;
  for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 16777619);
  const raw = JSON.stringify([hash >>> 0, json]);
  if (raw.length > 65536) throw new Error(offline);
  return raw;
}

export function stagePair(library: string, cardHash: string, baseVersion: number,
    original: CardPair, target: CardPair): PairFile {
  const entry = project(library, cardHash, baseVersion, crypto.randomUUID(), original, target);
  let raw: string;
  try { raw = encode(entry); } catch (issue) { return { entry, issue: String(issue) }; }
  try {
    if (localStorage.getItem(key(entry)) !== null) throw new Error(offline);
    localStorage.setItem(key(entry), raw);
    if (localStorage.getItem(key(entry)) !== raw) throw new Error(offline);
    return { entry, raw };
  } catch { return { entry, issue: offline }; }
}
export function verifyPair(file: PairFile, library: string, cardHash: string) {
  if (!file.raw) throw new Error(file.issue || offline);
  if (file.entry.operation.library !== library || file.entry.cardHash !== cardHash ||
      encode(file.entry) !== file.raw || localStorage.getItem(key(file.entry)) !== file.raw) {
    throw new Error("双项待稿已变更，请重新打开原卡核对。");
  }
}
export function forgetPair(file: PairFile) {
  if (!file.raw) return;
  verifyPair(file, file.entry.operation.library, file.entry.cardHash);
  localStorage.removeItem(key(file.entry));
}
export function readPairs(library: string, cardHash?: string) {
  const files: PairFile[] = [];
  let issue = "";
  const scope = prefix(library) + (cardHash ? cardHash + "." : "");
  if (validId(library)) try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(scope)) continue;
      try {
        const raw = localStorage.getItem(name);
        if (!raw || raw.length > 65536) throw new Error(invalid);
        const entry = JSON.parse(JSON.parse(raw)[1]) as Entry;
        if (key(entry) !== name || encode(entry) !== raw) throw new Error(invalid);
        files.push({ entry, raw });
      } catch { issue = invalid; }
    }
  } catch { issue = offline; }
  return { files, issue };
}
