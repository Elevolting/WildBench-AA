import { useSyncExternalStore } from "react";
import { findCatalogProvider } from "./provider-catalog";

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

const listeners = new Set<() => void>();
interface ProviderLibrary {
  entries: Record<string, CustomProviderEntry>;
  error: string;
  raw: string | null;
}

const emptyLibrary: ProviderLibrary = { entries: EMPTY_PROVIDERS, error: "", raw: null };
let cached: ProviderLibrary = emptyLibrary;
let cachedKey: string | undefined;
let cachedText: string | null | undefined;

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
    raw = window.localStorage.getItem(key);
    if (raw === null) {
      key = LEGACY_LOGOS_KEY;
      raw = window.localStorage.getItem(key);
    }
    if (cachedKey === key && cachedText === raw) return cached;
    cachedKey = key;
    cachedText = raw;
    cached = raw === null ? emptyLibrary : { entries: parseProviderEntries(raw, key), error: "", raw: null };
  } catch (issue) {
    const error = `读取图标库失败，已暂停保存。请检查浏览器存储或修复原稿。${issue instanceof Error ? issue.message : String(issue)}`;
    if (raw === null) cachedKey = undefined;
    if (error !== cached.error || raw !== cached.raw) cached = { entries: EMPTY_PROVIDERS, error, raw };
  }
  return cached;
}

function editableProviders(): Record<string, CustomProviderEntry> {
  const library = readLibrary();
  if (library.error) throw new Error(library.error);
  return library.entries;
}

function writeStorage(next: Record<string, CustomProviderEntry>): void {
  try {
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(CUSTOM_PROVIDERS_KEY, serialized);
    cachedKey = CUSTOM_PROVIDERS_KEY;
    cachedText = serialized;
    cached = { entries: next, error: "", raw: null };
  } catch (issue) {
    throw new Error(`自定义图标库写入失败。请检查浏览器存储空间或压缩图片后重试。${issue instanceof Error ? issue.message : String(issue)}`, { cause: issue });
  }
  listeners.forEach((listener) => listener());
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

export function upsertCustomProvider(
  name: string,
  color: string,
  logo: string | null,
  alias: string | undefined,
): Record<string, CustomProviderEntry> {
  const current = editableProviders();
  const key = providerEntryKey(current, name);
  if (!key || key.length > 60) throw new Error("厂商名称需为 1 到 60 个字符。");
  const cleanColor = color.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(cleanColor)) throw new TypeError("厂商颜色须为六位 Hex，例如 #475569。");
  if (logo !== null && !logo.startsWith("data:image/")) {
    throw new Error("Logo 必须是有效的图片数据。");
  }
  const existing = Object.hasOwn(current, key) ? current[key] : undefined;
  const cleanAlias = alias === undefined ? existing?.alias : alias.trim();
  const logoVariant = existing?.logoVariant;
  const catalog = alias !== undefined && !cleanAlias ? findCatalogProvider(key) : null;
  const next = {
    ...current,
    [key]: { name: key, color: cleanColor, logo, ...(logoVariant ? { logoVariant } : {}), ...(cleanAlias ? { alias: cleanAlias } : {}) },
  };
  if (catalog?.name === key && catalog.color.toLowerCase() === cleanColor.toLowerCase() && !logo && !logoVariant) {
    delete next[key];
  }
  writeStorage(next);
  return next;
}

export function setCustomLogo(provider: string, dataUrl: string): Record<string, CustomProviderEntry> {
  const existing = getCustomProvider(provider);
  return upsertCustomProvider(provider, existing?.color ?? findCatalogProvider(provider)?.color ?? "#475569", dataUrl, undefined);
}

export function removeCustomLogo(provider: string): Record<string, CustomProviderEntry> {
  const current = editableProviders();
  const key = providerEntryKey(current, provider);
  const existing = Object.hasOwn(current, key) ? current[key] : null;
  if (!existing) return current;
  return upsertCustomProvider(key, existing.color, null, existing.alias ?? "");
}

export function removeCustomProvider(provider: string): Record<string, CustomProviderEntry> {
  const current = editableProviders();
  const key = providerEntryKey(current, provider);
  if (!Object.hasOwn(current, key)) return current;
  const next = { ...current };
  delete next[key];
  writeStorage(next);
  return next;
}

export function setBuiltinLogoVariant(provider: string, file: string): void {
  const catalog = findCatalogProvider(provider);
  if (!catalog?.logoVariants?.some((variant) => variant.file === file)) {
    throw new RangeError(`「${provider}」没有这个内置图标版本。`);
  }
  const current = editableProviders();
  const next = { ...current };
  const existing = getCustomProvider(catalog.name);
  const color = existing?.color ?? catalog.color;
  if (file === catalog.logoFile && color === catalog.color && !existing?.alias) {
    delete next[catalog.name];
  } else {
    next[catalog.name] = {
      name: catalog.name,
      color,
      logo: null,
      ...(existing?.alias ? { alias: existing.alias } : {}),
      ...(file === catalog.logoFile ? {} : { logoVariant: file }),
    };
  }
  writeStorage(next);
}

export function subscribeCustomProviders(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", listener);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", listener);
    }
  };
}

export function useProviderLibrary(): ProviderLibrary {
  return useSyncExternalStore(subscribeCustomProviders, readLibrary, () => emptyLibrary);
}

export function useCustomProviders(): Record<string, CustomProviderEntry> {
  return useProviderLibrary().entries;
}

export function fileToLogoDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    return Promise.reject(new Error("仅支持上传 PNG、SVG、JPG、WebP 等图片格式作为 Logo。"));
  }
  if (file.size > 512 * 1024) {
    return Promise.reject(new Error("单张 Logo 图片请控制在 512 KB 以内。"));
  }
  return new Promise((resolve, reject) => {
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
}
