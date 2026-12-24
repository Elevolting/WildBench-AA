import { validId } from "../../shared/work-library";
import type { CustomProviderEntry } from "./custom-logos";
import type { ProviderField, ProviderSource } from "./joined-provider";

type Entry = ProviderSource & { field: ProviderField; draft: CustomProviderEntry | null; operationId: string };
export type ProviderFile = { entry: Entry; raw: string; offline?: boolean };
const files = new WeakMap<object, Map<string, ProviderFile>>();
const prefix = (library: string, batch: string) => "wildbench.provider-intent.v1." + library + "." + batch + ".";
const key = (e: Entry) => prefix(e.library, e.batch) + e.id + "." + e.operationId;
const invalid = "厂商待稿已变更，请下载并核对。";
const offline = "无法保存浏览器待稿，请在关闭前下载。";

// Local export only. Neither reopening nor reading an intent can apply it.
export function stageProvider(owner: object, source: ProviderSource, field: ProviderField, draft: CustomProviderEntry | null) {
  const { batch } = source;
  const index = files.get(owner) ?? new Map<string, ProviderFile>();
  files.set(owner, index);
  const intent = JSON.stringify({ ...source, field, draft });
  const prior = index.get(intent);
  if (prior) return prior;
  const operationId = "provider-" + (batch ? batch + "-" : "") + crypto.randomUUID();
  const entry = { ...source, field, draft, operationId };
  const raw = JSON.stringify(entry);
  const file: ProviderFile = { entry, raw };
  try {
    if (localStorage.getItem(key(entry)) !== null || raw.length > 1024 * 1024) throw new Error(offline);
    localStorage.setItem(key(entry), raw);
    if (localStorage.getItem(key(entry)) !== raw) throw new Error(offline);
  } catch { file.offline = true; }
  index.set(intent, file);
  return file;
}

export function verifyProvider(file: ProviderFile) {
  if (!file.offline && localStorage.getItem(key(file.entry)) !== file.raw) throw new Error(invalid);
}

export function forgetProvider(file: ProviderFile) {
  if (file.offline) return;
  verifyProvider(file);
  localStorage.removeItem(key(file.entry));
}

export function readProviders(library: string, batch: string) {
  const list: ProviderFile[] = [];
  let issue = "";
  const scope = prefix(library, batch);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(scope)) continue;
      try {
        const raw = localStorage.getItem(name);
        if (!raw || raw.length > 1024 * 1024) throw new Error(invalid);
        const entry: Entry = JSON.parse(raw);
        if (entry.library !== library || entry.batch !== batch || key(entry) !== name ||
            !validId(entry.id) || !validId(entry.operationId) || !Number.isSafeInteger(entry.baseVersion) ||
            typeof entry.name !== "string" || !["create","remove","alias","color","logo"].includes(entry.field) ||
            (entry.draft !== null && entry.draft.name !== entry.name)) throw new Error(invalid);
        list.push({ entry, raw });
      } catch { issue = invalid; }
    }
  } catch { issue = offline; }
  return { list, issue };
}
