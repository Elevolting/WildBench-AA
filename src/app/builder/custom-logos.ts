import type { ProviderSource } from "./joined-provider";
import { catalogState, changeJoinedProvider, providerSource, subscribeCatalog } from "./joined-catalog";
import { StorageRevisionConflict, withStorageLock } from "./storage-revision";
import { pinWorkVisit } from "./work-session-headers";
import { createLibraryEvents } from "./library-events";
import { useSyncExternalStore } from "react";
import { findCatalogProvider } from "../../shared/catalog/provider-catalog";

export const logoFileTypes = "image/png,image/svg+xml,image/jpeg,image/webp";

export interface CustomProviderEntry {
  name: string;
  color: string;
  logo: string | null;
  logoVariant?: string;
  alias?: string;
}

const CUSTOM_PROVIDERS_KEY = "aa-builder-custom-providers-v1";
const LEGACY_LOGOS_KEY = "aa-builder-custom-logos-v1";
const EMPTY_PROVIDERS: Record<string, CustomProviderEntry> = {};

const events = createLibraryEvents([CUSTOM_PROVIDERS_KEY, LEGACY_LOGOS_KEY]);
subscribeCatalog(events.publish);
interface ProviderLibrary {
  entries: Record<string, CustomProviderEntry>;
  error: string;
  raw: string | null;
}

const emptyLibrary: ProviderLibrary = { entries: EMPTY_PROVIDERS, error: "", raw: null };
let cached: ProviderLibrary = emptyLibrary;
let cachedKey: string | undefined;
let cachedText: string | null | undefined;
let cachedHeads: Map<string, number> | undefined;
// Keep the original selection out of persisted provider JSON and generated artwork.
const sources = new WeakMap<CustomProviderEntry, ProviderSource>();

function storageProviderName(name: string): string {
  const catalog = findCatalogProvider(name);
  return catalog?.name === "奶蛙" || catalog?.name === "滚木" ? catalog.name : name.trim();
}

function storeLoadedEntry(
  entries: Record<string, CustomProviderEntry>,
  key: string,
  color: string,
  logo: string | null,
  logoVariant: string | null,
  alias: string | undefined,
): void {
  const name = storageProviderName(key);
  if (name !== key && Object.hasOwn(entries, name)) return;
  entries[name] = { name, color, logo, ...(logoVariant ? { logoVariant } : {}), ...(alias ? { alias } : {}) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseProviderEntries(raw: string, key: string): Record<string, CustomProviderEntry> {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) throw new TypeError("图标库须为按厂商名称保存的对象。");
  const entries: Record<string, CustomProviderEntry> = Object.create(null);
  for (const [name, value] of Object.entries(parsed)) {
    if (!name.trim() || name.trim().length > 60) throw new RangeError("厂商名称需为 1 到 60 个字符。");
    if (key === LEGACY_LOGOS_KEY) {
      if (typeof value !== "string" || !value.startsWith("data:image/")) throw new TypeError(`「${name}」的旧版图片数据无效。`);
      storeLoadedEntry(entries, name, "#475569", value, null, undefined);
      continue;
    }
    if (!isRecord(value)
      || typeof value.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value.color)
      || !(value.logo === null || (typeof value.logo === "string" && value.logo.startsWith("data:image/")))
      || (value.logoVariant !== undefined && typeof value.logoVariant !== "string")
      || (value.alias !== undefined && typeof value.alias !== "string")) {
      throw new TypeError(`「${name}」的颜色、图标或别名数据无效。`);
    }
    storeLoadedEntry(entries, name, value.color, value.logo, value.logoVariant ?? null, value.alias?.trim());
  }
  return entries;
}

function readLibrary(): ProviderLibrary {
  if (typeof window === "undefined") return emptyLibrary;
  let key = CUSTOM_PROVIDERS_KEY;
  let raw: string | null = null;
  try {
    raw = catalogState()?.providers ?? window.localStorage.getItem(key);
    if (raw === null) {
      key = LEGACY_LOGOS_KEY;
      raw = window.localStorage.getItem(key);
    }
    const heads = catalogState()?.providerVersions;
    if (cachedKey === key && cachedText === raw && heads === cachedHeads) return cached;
    cachedHeads = heads;
    cachedKey = key;
    cachedText = raw;
    cached = raw === null ? emptyLibrary : { entries: parseProviderEntries(raw, key), error: "", raw: null };
    if (heads) for (const entry of Object.values(cached.entries)) {
      const source = providerSource(entry.name);
      if (source) sources.set(entry, source);
    }
  } catch (issue) {
    const error = `读取图标库失败，已暂停保存。请检查浏览器存储或修复原稿。${issue instanceof Error ? issue.message : String(issue)}`;
    if (raw === null) cachedKey = undefined;
    if (error !== cached.error || raw !== cached.raw) cached = { entries: EMPTY_PROVIDERS, error, raw };
  }
  return cached;
}

function providerEntryKey(entries: Record<string, CustomProviderEntry>, provider: string): string {
  const key = storageProviderName(provider);
  return Object.hasOwn(entries, key) ? key : findCatalogProvider(key)?.name ?? key;
}

export function getCustomProvider(provider: string): CustomProviderEntry | null {
  const entries = readLibrary().entries;
  const key = providerEntryKey(entries, provider);
  return Object.hasOwn(entries, key) ? entries[key] : null;
}

export function getCustomLogo(provider: string): string | null {
  return getCustomProvider(provider)?.logo ?? null;
}

type ProviderChange =
  | { kind: "create"; color: string; logo: string | null; alias: string }
  | { kind: "color"; color: string }
  | { kind: "alias"; alias: string }
  | { kind: "logo"; logo: string | null }
  | { kind: "variant"; file: string }
  | { kind: "remove" };

function changeEntry(
  name: string,
  current: CustomProviderEntry | null,
  expected: CustomProviderEntry | null,
  change: ProviderChange,
): CustomProviderEntry | null {
  if (!name || name.length > 60) throw new RangeError("厂商名称需为 1 到 60 个字符。");
  const catalog = findCatalogProvider(name);
  if (change.kind === "create" && (current || catalog)) {
    throw new Error(`「${name}」已在图标库中，请选择该条目进行编辑。`);
  }

  // A built-in provider has editable defaults even before its first override.
  const baseColor = catalog?.color ?? "#475569";
  const colorChanged = (current?.color ?? baseColor) !== (expected?.color ?? baseColor);
  const aliasChanged = (current?.alias ?? "") !== (expected?.alias ?? "");
  const logoChanged = (current?.logo ?? null) !== (expected?.logo ?? null) || current?.logoVariant !== expected?.logoVariant;
  if ((!catalog && Boolean(current) !== Boolean(expected))
    || (change.kind === "remove" && (colorChanged || aliasChanged || logoChanged))
    || (change.kind === "color" && colorChanged)
    || (change.kind === "alias" && aliasChanged)
    || ((change.kind === "logo" || change.kind === "variant") && logoChanged)) {
    throw new StorageRevisionConflict(`「${name}」的图标库设置已在其他页面更改，本次未保存。请重新打开该条目，核对后再修改。`);
  }
  if (change.kind === "remove") return null;
  const color = "color" in change ? change.color.trim() : current?.color ?? baseColor;
  const alias = "alias" in change ? change.alias.trim() : current?.alias;
  const logo = "logo" in change ? change.logo : change.kind === "variant" ? null : current?.logo ?? null;
  let logoVariant = current?.logoVariant;
  if (change.kind === "variant") {
    if (!catalog?.logoVariants?.some(variant => variant.file === change.file)) {
      throw new RangeError(`「${name}」没有这个内置图标版本。`);
    }
    logoVariant = change.file === catalog.logoFile ? undefined : change.file;
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new TypeError("厂商颜色须为六位 Hex，例如 #475569。");
  if (logo !== null && !logo.startsWith("data:image/")) throw new TypeError("Logo 必须是有效的图片数据。");
  if (catalog && catalog.color.toLowerCase() === color.toLowerCase() && !alias && !logo && !logoVariant) return null;
  return { name, color, logo, ...(logoVariant ? { logoVariant } : {}), ...(alias ? { alias } : {}) };
}

function editableProviders(raw: string | null): Record<string, CustomProviderEntry> {
  try {
    if (raw !== null) return parseProviderEntries(raw, CUSTOM_PROVIDERS_KEY);
    const legacy = window.localStorage.getItem(LEGACY_LOGOS_KEY);
    return legacy === null ? EMPTY_PROVIDERS : parseProviderEntries(legacy, LEGACY_LOGOS_KEY);
  } catch (issue) {
    throw new Error(`图标库原稿读取失败，本次未保存。${issue instanceof Error ? issue.message : String(issue)}`, { cause: issue });
  }
}

// File decoding is asynchronous. Capture even a built-in provider with no
// override yet, so an earlier picker cannot create an entry in another source.
export function captureProvider(provider: string, expected: CustomProviderEntry | null) {
  const catalog = catalogState();
  const checkVisit = pinWorkVisit(catalog?.library);
  const source = expected ? sources.get(expected) ?? null : providerSource(providerEntryKey(readLibrary().entries, provider));
  function check() {
    checkVisit();
    if (catalog?.sources !== catalogState()?.sources) {
      throw new StorageRevisionConflict("厂商资料来源已切换，请在目标资料库重新选择图标。");
    }
  }
  return { source, check };
}

export async function editCustomProvider(
  provider: string,
  expected: CustomProviderEntry | null,
  change: ProviderChange,
  signal?: AbortSignal,
  selection?: ReturnType<typeof captureProvider>,
): Promise<void> {
  const { source, check } = selection ?? captureProvider(provider, expected);
  function verify() {
    check();
    signal?.throwIfAborted();
  }
  verify();
  if (catalogState() || source) {
    const key = providerEntryKey(readLibrary().entries, provider);
    if (!source || source.name !== key || (expected && sources.get(expected) !== source)) {
      throw new StorageRevisionConflict("原厂商来源已变化，请重新核对。");
    }
    const draft = changeEntry(key, expected, expected, change);
    return changeJoinedProvider(source, change.kind === "variant" ? "logo" : change.kind, draft, current => {
      verify();
      return changeEntry(key, current, expected, change);
    });
  }
  return withStorageLock(CUSTOM_PROVIDERS_KEY, async (raw, write) => {
    verify();
    const entries = editableProviders(raw);
    const key = providerEntryKey(entries, provider);
    const current = Object.hasOwn(entries, key) ? entries[key] : null;
    const updated = changeEntry(key, current, expected, change);
    const next = updated ? { ...entries, [key]: updated } : { ...entries };
    if (!updated) delete next[key];
    const serialized = JSON.stringify(next);
    if (raw === serialized) return;
    try {
      await write(serialized, verify);
    } catch (issue) {
      if (issue instanceof DOMException && issue.name === "QuotaExceededError") {
        throw new Error("自定义图标库空间不足，请压缩图片或清理浏览器存储后重试。", { cause: issue });
      }
      throw issue;
    }
    cachedKey = CUSTOM_PROVIDERS_KEY;
    cachedText = serialized;
    cached = { entries: next, error: "", raw: null };
    events.publish();
  });
}

export async function uploadProviderLogo(provider: string, expected: CustomProviderEntry | null, file: File, signal?: AbortSignal) {
  const selection = captureProvider(provider, expected);
  const logo = await fileToLogoDataUrl(file);
  return editCustomProvider(provider, expected, { kind: "logo", logo }, signal, selection);
}

export function removeCustomLogo(provider: string, expected: CustomProviderEntry | null): Promise<void> {
  return editCustomProvider(provider, expected, { kind: "logo", logo: null });
}

export function useProviderLibrary(): ProviderLibrary {
  return useSyncExternalStore(events.subscribe, readLibrary, () => emptyLibrary);
}

export function useCustomProviders(): Record<string, CustomProviderEntry> {
  return useProviderLibrary().entries;
}

export async function fileToLogoDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new TypeError("请选择 PNG、SVG、JPG 或 WebP 等图片作为图标。");
  if (file.size > 512 * 1024) throw new RangeError("单张图标请控制在 512 KB 以内。");
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string" && reader.result.startsWith("data:image/")) {
        resolve(reader.result);
      } else {
        reject(new Error("图片读取失败，请更换文件重试。"));
      }
    };
    reader.onerror = () => reject(new Error("图片读取失败，请更换文件重试。"));
    reader.readAsDataURL(file);
  });
  const image = new Image();
  image.src = url;
  try { await image.decode(); }
  catch (cause) { throw new TypeError(`无法解码图片「${file.name}」，请检查文件格式或重新导出图标。`, { cause }); }
  return url;
}
