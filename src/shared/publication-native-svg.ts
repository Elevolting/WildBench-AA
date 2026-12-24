import { publicationFontLicense } from "./publication-font-license";
import { rankPublishedRows } from "./matrix-publication-diff";
import { publishedIdentity, type PublicationRecord } from "./matrix-publication-snapshot";
import type { RankingPublicationSnapshot } from "./ranking-publication-snapshot";

export type PublicationTheme = "light" | "night";
export type PublicationTemplate = "standard" | "compact";
export type PublicationStyle = Readonly<{ theme: PublicationTheme; template: PublicationTemplate }>;

const palette = {
  light: { paper: "#fff", row: "#f2f6fb", text: "#142942", muted: "#536683", accent: "#275cca" },
  night: { paper: "#101c31", row: "#1a2e4d", text: "#f1f5ff", muted: "#b7c9df", accent: "#85beff" },
};

const svgFace = "WildBenchPublication";
const maxEmbeddedBytes = 4 * 1024 * 1024;
export interface PublicationSvgFont {
  unicodeRange: string;
  /** WOFF2 payload, already fetched from the pinned application assets. */
  base64: string;
}

function xml(raw: string) {
  return Array.from(raw, char => {
    const value = char.codePointAt(0)!;
    return value < 32 && value !== 9 && value !== 10 && value !== 13 ||
      value >= 0xd800 && value <= 0xdfff || value === 0xfffe || value === 0xffff ? "�" : char;
  }).join("").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

function lines(text: string, max: number) {
  const chars = Array.from(text);
  return Array.from({length: Math.ceil(chars.length / max)}, (_, i) => chars.slice(i * max, (i + 1) * max).join(""));
}

// The value column spans 398 px at 19 px. Budget 19 em, reserving a full
// em per label/unit character and 0.6 em per numeric glyph in the embedded
// face. Even a signed decimal or exponent fits intact on a fresh line.
function metricLines(label: string, value: number | null, unit: string | null) {
  const cap = 19;
  const result = lines(label, cap);
  if (!result.length) result.push("");
  const last = result.length - 1;
  const raw = value === null ? "—" : String(value);
  const suffix = value !== null && unit ? " " + unit : "";
  const width = (value === null ? 1 : raw.length * 0.6) + Array.from(suffix).length;
  const prefix = result[last];
  if (Array.from(prefix).length + 1 + width <= cap) {
    result[last] = prefix + ": " + raw + suffix;
  } else {
    result[last] = prefix + ":";
    if (!unit || width <= cap) result.push(raw + suffix);
    else result.push(raw, ...lines(unit, cap));
  }
  return result;
}

function fontCss(fonts: readonly PublicationSvgFont[]) {
  let size = 0;
  return fonts.map(({ unicodeRange, base64 }) => {
    if (!/^U\+[\dA-F?]{1,6}(?:-[\dA-F]{1,6})?(?:\s*,\s*U\+[\dA-F?]{1,6}(?:-[\dA-F]{1,6})?)*$/i.test(unicodeRange) ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4) throw new TypeError("公开 SVG 字体数据格式错误。");
    size += base64.length;
    if (size > maxEmbeddedBytes * 4 / 3 + 4 * fonts.length) throw new RangeError("发布 SVG 字体超出大小限制。");
    return '@font-face{font-family:' + svgFace + ';font-style:normal;font-weight:400;src:url(data:font/woff2;base64,' +
      base64 + ') format("woff2");unicode-range:' + unicodeRange + '}';
  }).join("");
}

const heading = "WILDBENCH · 发布快照";
const caption = "— 为缺测；0 为有效原值。按已发布名单顺序展示。";

export function rankingImageCaption(snapshot: RankingPublicationSnapshot) {
  const order = snapshot.displayOrder === "manual" ? "手动顺序 · 名次按成绩另算" : "按成绩排序";
  const direction = snapshot.columns[0].better === "lower" ? "越低越好" : "越高越好";
  return order + " · " + direction + " · 同分同名次 · 0 为有效原值";
}

export function publicationSvgText(record: PublicationRecord) {
  const { snapshot, digest, version } = record;
  const labels = snapshot.kind === "ranking" ? [rankingImageCaption(snapshot), "显示位置", "主指标原值",
    ...snapshot.rows.map(publishedIdentity)] : ["综合分", "覆盖"];
  return [heading, snapshot.kind === "ranking" ? "" : caption, "v" + version, snapshot.title, digest, ...labels,
    ...snapshot.columns.map(c => c.label + (c.unit ?? "")),
    ...snapshot.rows.flatMap(row => [row.name, row.provider, row.id,
      String(row.weightedScore), String(row.possible), String(row.measured), ...row.values.map(v => v === null ? "—" : String(v))]),
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789·:#/+-（）() "].join(" ");
}

/** Native SVG based on the frozen public membership. No external assets or
 * HTML-in-SVG. The public mark belongs to the template, never the live draft. */
export function publicationNativeSvg(record: PublicationRecord, fonts: readonly PublicationSvgFont[] = [],
  { theme, template }: PublicationStyle = { theme: "light", template: "standard" }) {
  // Styles affect only paint and spacing. They never participate in scoring,
  // roster selection, line breaks, font coverage or publication identity.
  if ((theme !== "light" && theme !== "night") || (template !== "standard" && template !== "compact")) {
    throw new TypeError("不支持的发布图样式。");
  }
  const ink = palette[theme];
  const compact = template === "compact";
  const leading = compact ? 25 : 29;
  const { snapshot, digest, version } = record;
  if (!/^[a-f0-9]{64}$/.test(digest) || !Number.isSafeInteger(version) || version < 1) throw new TypeError("发布摘要无效。");
  const css = fontCss(fonts);
  const markup: string[] = [];
  const line = (x: number, y: number, value: string, size = 22, fill = ink.text) =>
    '<text x="' + x + '" y="' + y + '" font-size="' + size + '" fill="' + fill + '">' + xml(value) + '</text>';
  const start = (value: string, cap: number, f: (s: string, i: number) => string) => lines(value, cap).map(f);
  let y = 52;
  markup.push('<g data-public-icon="wildbench-public-mark" role="img" aria-label="WildBench"><rect x="42" y="26" width="38" height="38" rx="8" fill="#275cca"/>' +
    '<path d="M50 37 l5 14 6 -8 6 8 5 -14" fill="none" stroke="white" stroke-width="3"/></g>',
    line(96, 52, heading + " v" + version, 22, ink.accent));
  markup.push(...start(snapshot.title, 25, title => line(42, y += 51, title, 42)));
  markup.push(line(42, y += 39, snapshot.kind === "ranking" ? rankingImageCaption(snapshot) : caption, 19, ink.muted));
  y += 26;
  for (const { row, rank, position } of rankPublishedRows(snapshot)) {
    const labels = snapshot.kind === "ranking"
      ? [...lines(publishedIdentity(row), 17), ...lines(row.id, 23)]
      : [...lines(row.name, 17), ...lines(row.provider + " · " + row.id, 23)];
    const values = snapshot.columns.flatMap((col, j) => metricLines(col.label, row.values[j], col.unit));
    const h = leading * Math.max(labels.length, values.length, 2) + (compact ? 17 : 36);
    const baseline = y + (compact ? 26 : 32);
    const fill = compact && position % 2 === 0 ? ink.paper : ink.row;
    markup.push('<g data-row-id="' + xml(row.id) + '" data-rank="' + rank + '"><rect x="28" y="' + y +
      '" width="1084" height="' + h + '" rx="' + (compact ? 0 : 8) + '" fill="' + fill + '"/>',
      line(46, baseline, "#" + rank, 24, ink.accent));
    labels.forEach((value, i) => markup.push(line(136, baseline + i * leading, value, i === 0 ? 23 : 17)));
    values.forEach((value, i) => markup.push(line(536, baseline + i * leading, value, 19)));
    const primary = snapshot.kind === "ranking" ? "主指标原值" : "综合分 " + +row.weightedScore.toPrecision(7);
    const secondary = snapshot.kind === "ranking" ? "显示位置 " + position : "覆盖 " + row.measured + "/" + row.possible;
    markup.push(line(934, baseline, primary, 15),
      line(934, baseline + (compact ? 25 : 27), secondary, 17, ink.muted), "</g>");
    y += h + (compact ? 0 : 8);
  }
  markup.push(line(42, y + 26, "SHA-256 · " + digest, 16, ink.muted));
  const height = y + 58;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="' + height +
    '" data-theme="' + theme + '" data-template="' + template + '" data-digest="' + digest +
    '" viewBox="0 0 1140 ' + height + '" font-family="' + svgFace + ', sans-serif">' + (css ? "<metadata>" + xml(publicationFontLicense) + "</metadata><style>" + css + "</style>" : "") +
    '<rect width="100%" height="100%" fill="' + ink.paper + '"/>' + markup.join("") + "</svg>";
}

// Shared safe escaping and verified embedded font CSS for additional native vector layouts.
export { xml as escapeNativeSvgXml, fontCss as embeddedNativeSvgFontCss };
