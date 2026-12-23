import { fontHashes, fontInventorySha, unsupportedGlyphs } from "./publication-svg-coverage";

// The static export ships @fontsource/noto-sans-sc in unicode-range shards.
// Never embed arbitrary application CSS or look up font URLs in a work.
const family = "Noto Sans SC";
const maxShard = 256 * 1024;
const maxTotal = 4 * 1024 * 1024;
const maxFaces = 128;
const localFont = /^\/_next\/static\/media\/noto-sans-sc-([a-z0-9-]+)-400-normal\.[\w-]+\.woff2$/;
const assetError = "发布字体资源不符合本机静态资源要求。";

interface Source {
  family: string;
  style: string;
  weight: string;
  src: string;
  unicodeRange: string;
  base: string;
}

function codeRanges(value: string) {
  if (!value || value.length > 32768) throw new TypeError("发布字体范围无效。");
  return value.split(",").map(part => {
    const match = /^U\+([0-9A-F]{1,6})(?:-([0-9A-F]{1,6}))?$/i.exec(part.trim());
    const wildcard = /^U\+([0-9A-F]{0,5})(\?{1,6})$/i.exec(part.trim());
    if (wildcard && wildcard[1].length + wildcard[2].length <= 6) {
      const lower = parseInt(wildcard[1] + "0".repeat(wildcard[2].length), 16);
      if (lower <= 0x10ffff) return [lower, Math.min(0x10ffff, lower + 16 ** wildcard[2].length - 1)];
    }
    if (match) {
      const lower = parseInt(match[1], 16);
      const upper = parseInt(match[2] ?? match[1], 16);
      if (lower <= upper && upper <= 0x10ffff) return [lower, upper];
    }
    throw new TypeError("发布字体范围无效。");
  });
}

function localUrl(rule: Source, origin: string) {
  // CSSOM may serialize relative or absolute URLs, with or without quotes.
  const url = /^\s*url\(\s*(["']?)([^\s"'()]+)\1\s*\)\s*format\(\s*(["']?)woff2\3\s*\)(?:\s*,|\s*$)/i.exec(rule.src);
  if (!url || /[?#%\\]/.test(url[2])) throw new TypeError(assetError);
  const base = new URL(rule.base);
  const source = new URL(url[2], base);
  if (base.origin !== origin || !/^https?:$/.test(source.protocol) || source.origin !== origin ||
      source.username || source.password || !localFont.test(source.pathname)) throw new TypeError(assetError);
  return source.href;
}

function regular(rule: Source) {
  return rule.family.replace(/^(["'])(.*)\1$/, "$2") === family && rule.style === "normal" &&
    (rule.weight === "400" || rule.weight === "normal");
}

function expand(ranges: number[][]) {
  const points = new Set<number>();
  for (const [start, end] of ranges) {
    if (end - start > 16384 || points.size > 16384) throw new Error(assetError);
    for (let n = start; n <= end; n++) points.add(n);
  }
  return points;
}

async function sha(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

function faceId(url: string) {
  const face = localFont.exec(new URL(url).pathname)?.[1];
  if (!face || !Object.hasOwn(fontHashes, face)) throw new Error(assetError);
  return face;
}

// Generated cmap exclusions only apply to the exact ordered coverage of this
// build. CSSOM can merge nearby ranges or normalize wildcard notation.
export async function verifyPublicationFontInventory(rules: readonly Source[], origin: string) {
  const relevant = rules.filter(regular);
  if (relevant.length !== Object.keys(fontHashes).length) throw new Error(assetError);
  const inventory = relevant.map(rule => {
    const points = expand(codeRanges(rule.unicodeRange));
    return faceId(localUrl(rule, origin)) + ":" + [...points].sort((a, b) => a - b).join(",");
  });
  if (await sha(new TextEncoder().encode(inventory.join("\n"))) !== fontInventorySha) throw new Error(assetError);
}

export async function verifyPublicationFontBytes(url: string, bytes: Uint8Array<ArrayBuffer>) {
  if (await sha(bytes) !== fontHashes[faceId(url)]) throw new Error("发布字体分片校验失败。");
}

const exclusions = expand(codeRanges("U+" + unsupportedGlyphs.replaceAll(",", ",U+")));

export function publicationSvgFontPlan(chars: string, rules: readonly Source[], origin: string) {
  const missing = new Set(Array.from(chars.replace(/[\t\n\r]/g, " "), char => char.codePointAt(0)!));
  if (!missing.size || missing.size > 16384) throw new RangeError("发布字符集为空或超出上限。");
  const excluded = [...missing].filter(point => exclusions.has(point));
  const matches = [];
  // Last matching @font-face wins on overlaps; export those faces in CSS order.
  for (let i = rules.length - 1; i >= 0 && missing.size; i--) {
    const rule = rules[i];
    if (!regular(rule)) continue;
    const ranges = codeRanges(rule.unicodeRange);
    const before = missing.size;
    for (const [start, end] of ranges) {
      if (end - start <= missing.size) {
        for (let point = start; point <= end; point++) missing.delete(point);
      } else {
        for (const point of missing) if (start <= point && point <= end) missing.delete(point);
      }
    }
    if (missing.size === before) continue;
    matches.push({ url: localUrl(rule, origin), unicodeRange: rule.unicodeRange.trim() });
    if (matches.length > maxFaces) throw new RangeError("发布字体分片过多。");
  }
  for (const point of excluded) missing.add(point);
  if (missing.size) {
    const absent = [...missing].slice(0, 4).map(cp => "U+" + cp.toString(16).toUpperCase().padStart(4, "0"));
    throw new Error("本机发布字体未覆盖 " + absent.join("、") + "，请核对字符后重新发布。");
  }
  return matches.reverse();
}

function localRules() {
  const rules: Source[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    if (sheet.disabled || !sheet.href || new URL(sheet.href).origin !== location.origin) continue;
    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const prop = (key: string) => rule.style.getPropertyValue(key).trim();
      rules.push({ family: prop("font-family"), style: prop("font-style"), weight: prop("font-weight"),
        src: prop("src"), unicodeRange: prop("unicode-range"), base: sheet.href });
    }
  }
  return rules;
}

export async function publicationWoff2Bytes(response: Response, limit: number) {
  const bound = Math.min(limit, maxShard);
  if (!Number.isSafeInteger(bound) || bound <= 0 || !response.ok || response.redirected ||
      !response.body || Number(response.headers.get("content-length")) > bound) {
    throw new Error("本机发布字体不可用或超过大小限制。");
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(bound);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > bound) {
      await reader.cancel();
      throw new RangeError("发布字体超出大小限制。");
    }
    bytes.set(value, offset);
    offset += value.length;
  }
  const header = new DataView(bytes.buffer);
  if (offset < 48 || header.getUint32(0) !== 0x774f4632 || header.getUint32(8) !== offset ||
      !header.getUint16(12) || header.getUint16(14) !== 0 || header.getUint32(16) > maxTotal ||
      !header.getUint32(20) || header.getUint32(20) > offset - 48) throw new TypeError("发布字体 WOFF2 文件损坏。");
  return bytes.slice(0, offset);
}

export async function loadPublicationSvgFonts(chars: string, attempt?: AbortSignal) {
  attempt?.throwIfAborted();
  const rules = localRules();
  await verifyPublicationFontInventory(rules, location.origin);
  const plan = publicationSvgFontPlan(chars, rules, location.origin);
  const fonts = [];
  let remaining = maxTotal;
  const transportDeadline=AbortSignal.timeout(30000);
  const signal=attempt ? AbortSignal.any([attempt,transportDeadline]) : transportDeadline;
  for (const { url, unicodeRange } of plan) {
    const response = await fetch(url, { signal, mode: "same-origin", redirect: "error", credentials: "omit" });
    if (response.url !== url) throw new Error(assetError);
    const bytes = await publicationWoff2Bytes(response, remaining);
    await verifyPublicationFontBytes(url, bytes);
    remaining -= bytes.length;
    attempt?.throwIfAborted();
    await new FontFace("WildBenchPublication", bytes.buffer).load();
    attempt?.throwIfAborted(); // Browser decode may finish late; never start the next shard after cancellation.
    let raw = "";
    for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
    fonts.push({ unicodeRange, base64: btoa(raw) });
  }
  return fonts;
}
