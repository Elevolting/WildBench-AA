import { useSyncExternalStore } from "react";

export interface CustomProviderEntry {
  name: string;
  color: string;
  logo: string | null;
}

const CUSTOM_PROVIDERS_KEY = "aa-builder-custom-providers-v1";
const LEGACY_LOGOS_KEY = "aa-builder-custom-logos-v1";
const EMPTY_PROVIDERS: Record<string, CustomProviderEntry> = {};

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedLegacy: string | null = null;
let cachedProviders: Record<string, CustomProviderEntry> = EMPTY_PROVIDERS;

function readStorage(): Record<string, CustomProviderEntry> {
  if (typeof window === "undefined") return EMPTY_PROVIDERS;
  try {
    const raw = window.localStorage.getItem(CUSTOM_PROVIDERS_KEY);
    const legacyRaw = raw ? null : window.localStorage.getItem(LEGACY_LOGOS_KEY);
    if (raw === cachedRaw && legacyRaw === cachedLegacy) return cachedProviders;
    cachedRaw = raw;
    cachedLegacy = legacyRaw;
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        const clean: Record<string, CustomProviderEntry> = {};
        for (const [key, value] of Object.entries(parsed)) {
          if (value !== null && typeof value === "object" && !Array.isArray(value)) {
            const record = value as Record<string, unknown>;
            const color = typeof record.color === "string" && /^#[0-9a-fA-F]{6}$/.test(record.color) ? record.color : "#475569";
            const logo = typeof record.logo === "string" && record.logo.startsWith("data:image/") ? record.logo : null;
            clean[key] = { name: key, color, logo };
          }
        }
        cachedProviders = clean;
        return cachedProviders;
      }
    }

    // Migrate legacy logo-only entries if present.
    if (legacyRaw) {
      const legacyParsed: unknown = JSON.parse(legacyRaw);
      if (legacyParsed !== null && typeof legacyParsed === "object" && !Array.isArray(legacyParsed)) {
        const migrated: Record<string, CustomProviderEntry> = {};
        for (const [key, value] of Object.entries(legacyParsed)) {
          if (typeof value === "string" && value.startsWith("data:image/")) {
            migrated[key] = { name: key, color: "#475569", logo: value };
          }
        }
        cachedProviders = migrated;
        return cachedProviders;
      }
    }

    cachedRaw = raw;
    cachedProviders = EMPTY_PROVIDERS;
    return cachedProviders;
  } catch {
    cachedProviders = EMPTY_PROVIDERS;
    return cachedProviders;
  }
}

function writeStorage(next: Record<string, CustomProviderEntry>): void {
  if (typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(CUSTOM_PROVIDERS_KEY, serialized);
    cachedRaw = serialized;
    cachedProviders = next;
  } catch {
    throw new Error("自定义厂商库保存失败，可能是浏览器本地存储空间已满，请压缩 Logo 图片后重试。");
  }
  listeners.forEach((listener) => listener());
}

export function getCustomProvider(provider: string): CustomProviderEntry | null {
  const entries = readStorage();
  return entries[provider] ?? null;
}

export function getCustomLogo(provider: string): string | null {
  return getCustomProvider(provider)?.logo ?? null;
}

export function upsertCustomProvider(
  name: string,
  color: string,
  logo: string | null,
): Record<string, CustomProviderEntry> {
  const key = name.trim();
  if (!key || key.length > 60) throw new Error("厂商名称需为 1 到 60 个字符。");
  const cleanColor = /^#[0-9a-fA-F]{6}$/.test(color.trim()) ? color.trim() : "#475569";
  if (logo !== null && !logo.startsWith("data:image/")) {
    throw new Error("Logo 必须是有效的图片数据。");
  }
  const current = readStorage();
  const next: Record<string, CustomProviderEntry> = {
    ...current,
    [key]: { name: key, color: cleanColor, logo },
  };
  writeStorage(next);
  return next;
}

export function setCustomLogo(provider: string, dataUrl: string): Record<string, CustomProviderEntry> {
  const existing = getCustomProvider(provider);
  return upsertCustomProvider(provider, existing?.color ?? "#475569", dataUrl);
}

export function removeCustomLogo(provider: string): Record<string, CustomProviderEntry> {
  const current = readStorage();
  const existing = current[provider];
  if (!existing) return current;
  const next: Record<string, CustomProviderEntry> = {
    ...current,
    [provider]: { ...existing, logo: null },
  };
  writeStorage(next);
  return next;
}

export function removeCustomProvider(provider: string): Record<string, CustomProviderEntry> {
  const current = readStorage();
  if (!Object.hasOwn(current, provider)) return current;
  const next = { ...current };
  delete next[provider];
  writeStorage(next);
  return next;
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

export function useCustomProviders(): Record<string, CustomProviderEntry> {
  return useSyncExternalStore(
    subscribeCustomProviders,
    readStorage,
    () => EMPTY_PROVIDERS,
  );
}

export function useCustomLogos(): Record<string, string> {
  const providers = useCustomProviders();
  const logos: Record<string, string> = {};
  for (const [key, entry] of Object.entries(providers)) {
    if (entry.logo) logos[key] = entry.logo;
  }
  return logos;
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
