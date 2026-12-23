import { competitionRanks, type RankedModel, type SortDirection } from "../../../../shared/ranking";
import { publicationArchive } from "../../../../shared/publication-archive";
import { parsePngQuality } from "../../chart-library/export-chart-png";
import { planMatrixPages } from "../_matrix/matrix-paged-png";

import { phoneParticipantLabels } from "./phone-participant-labels";

const size = 390;
const margin = 16;
const inner = size - margin * 2;
const maxRows = 6;
const modelLeading = 16;
const sourceLeading = 16;
const sourceSize = 13;
const stripInset = 13;
const maxBytes = 32 * 1024 * 1024;
const ink = "#201b2d";
const muted = "#514a60";
const accent = "#6d28d9";
const textFace = '"WildBench Sans", "Noto Sans SC", system-ui, sans-serif';

interface PhoneRanking {
  title: string;
  caption: string;
  order: string;
  source?: string;
  format: (score: number) => string;
  direction: SortDirection;
  watermark: boolean;
  models: readonly RankedModel[];
  participantLabels?: ReadonlyMap<string, string>;
}

function wrap(ctx: CanvasRenderingContext2D, input: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  // Prefer whitespace or visible punctuation to splitting a word such as
  // endpoint in two. Keep ISO dates and nonbreaking hyphens together when
  // possible, falling back to grapheme breaks for unbroken identifiers.
  const parts = input.match(/配置 [A-F0-9]{6,}|档位 [a-z]+|\d{4}-\d{2}-\d{2}|[^\s\-‐–/]+[\-‐–/]?|\s+|[\-‐–/]/gu) ?? [];
  const segment = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  for (const part of parts) {
    if (ctx.measureText(line + part).width <= width) { line += part; continue; }
    if (line.trim()) lines.push(line.trimEnd());
    line = "";
    for (const { segment: glyph } of segment.segment(part.trimStart())) {
      if (line && ctx.measureText(line + glyph).width > width) { lines.push(line); line = ""; }
      line += glyph;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

const publicTierNames = new Set(["max", "persistent", "xhigh", "high", "medium", "low", "minimal", "default", "standard", "regular", "fast", "ultrafast"]);

async function phoneIdentityLabels(models: readonly RankedModel[], typed = phoneParticipantLabels(models, models)) {
  const byName = new Map<string, number>();
  for (const model of models) byName.set(model.name, (byName.get(model.name) ?? 0) + 1);
  const labels = models.map(model => {
    if (model.participant) {
      const label = model.rowId && typed.get(model.rowId);
      if (!label) throw new TypeError("缺少参评行的公开标签，请重新打开手机分享预览。");
      return label;
    }
    const input = model.serviceTier?.trim().toLowerCase();
    const tier = input && publicTierNames.has(input) ? input : "";
    const namedTier = model.name.match(/\(([^()]*)\)\s*$/u)?.[1]?.trim().toLowerCase();
    const shownTier = model.visualLabel
      ? (tier || (namedTier && publicTierNames.has(namedTier) ? namedTier : ""))
      : (tier && namedTier !== tier ? tier : "");
    const printTier = shownTier ? "档位 " + shownTier : "";
    return [model.visualLabel ?? model.name, byName.get(model.name)! > 1 ? model.provider : "", printTier].filter(Boolean).join(" · ");
  });
  const labelCounts = new Map<string, number>();
  for (const label of labels) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  const digests = await Promise.all(models.map(async (row, index) => {
    // The phone image is a public projection. Unknown tier/free-text and
    // endpoint fields never enter it; use stable, nonrevealing references.
    if (row.participant) return "";
    if (!row.endpoint && (!row.serviceTier || publicTierNames.has(row.serviceTier.trim().toLowerCase())) &&
        labelCounts.get(labels[index]) === 1) return "";
    const key = new TextEncoder().encode("wildbench-phone-configuration/v1:" + row.rowId);
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", key));
    return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("").toUpperCase();
  }));
  return labels.map((label, i) => {
    const digest = digests[i];
    if (!digest) return label;
    let width = 6;
    while (width < digest.length && digests.some((other, j) => i !== j && other.startsWith(digest.slice(0, width)))) width += 2;
    return label + " · 配置 " + digest.slice(0, width);
  });
}

function encoded(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob); else reject(new Error("无法生成方形 PNG。"));
  }, "image/png"));
}

export type PhoneSquareReview = { image: Blob; pages: number };

export async function previewPhoneSquareRanking(input: PhoneRanking): Promise<PhoneSquareReview> {
  const review = await renderPhoneSquareRanking(input, true);
  if (!review) throw new Error("手机分享预览没有可显示的页面。");
  return review;
}

export async function phoneSquareRankingPng(input: PhoneRanking, verify?: () => Promise<void>) {
  await renderPhoneSquareRanking(input, false, verify);
}

async function renderPhoneSquareRanking(input: PhoneRanking, firstPageOnly: boolean, verify?: () => Promise<void>): Promise<PhoneSquareReview | undefined> {
  const { models, title, caption, order, source, direction, format } = input;
  const ids = models.map(item => item.rowId ?? "");
  // Reuse the identity and size checks before projecting the public rows.
  planMatrixPages(ids, maxRows);
  const ranks = competitionRanks(models, direction);
  const names = await phoneIdentityLabels(models, input.participantLabels);
  const quality = parsePngQuality(document.documentElement.dataset.pngQuality ?? null);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * quality;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("此浏览器无法绘制方形 PNG。");
    const font = (weight: number, px: number) => weight + " " + px + "px " + textFace;
    const allText = [title, order, caption, source ?? "", ...names].join(" ");
    for (const value of [font(700, 19), font(600, 14), font(500, 12), font(600, sourceSize)]) {
      await document.fonts.load(value, allText);
    }
    ctx.scale(quality, quality);
    ctx.textBaseline = "top";
    ctx.font = font(700, 19);
    const heading = wrap(ctx, title, inner);
    ctx.font = font(500, 12);
    const orderLines = [...wrap(ctx, order, inner), ...wrap(ctx, caption, inner)];
    ctx.font = font(600, sourceSize);
    const sourceLines = source ? wrap(ctx, "来源：" + source, inner) : [];
    const rowTop = margin + heading.length * 22 + orderLines.length * 15 + 10;
    const footTop = size - margin - sourceLeading * sourceLines.length - 14;
    const rowEnd = footTop - 8;
    const rows = models.map((model, index) => {
      const value = format(model.score);
      ctx.font = font(700, 16);
      const valueWidth = Math.ceil(ctx.measureText(value).width);
      ctx.font = font(600, 14);
      const nameLines = wrap(ctx, names[index], inner - 37 - Math.max(56, valueWidth + 8));
      const height = Math.max(40, nameLines.length * modelLeading + stripInset + 4);
      if (valueWidth > inner - 115 || height > rowEnd - rowTop) {
        throw new Error("标题、来源、模型名或数值过长，方形无法完整显示；可保留原图或用长图导出。");
      }
      return { model, nameLines, value, height };
    });
    const groups: Array<{ start: number; end: number }> = [];
    let offset = 0;
    // Fill by the actual available height, up to six entries. Fixed blocks
    // create an avoidable one-entry page when a wrapped row needs more room.
    while (offset < rows.length) {
      const limit = Math.min(rows.length, offset + maxRows);
      let end = offset;
      let used = 0;
      while (end < limit && used + rows[end].height <= rowEnd - rowTop) used += rows[end++].height;
      if (end === offset) throw new Error("当前内容不能完整放入方形。");
      groups.push({ start: offset, end });
      offset = end;
    }
    // Only rebalance the last two automatically laid-out square pages.
    // Preserve reading order and precomputed competition ranks; do not force
    // a moved row onto a page when the longer text no longer fits its height.
    const last = groups.at(-1);
    const previous = groups.at(-2);
    if (last && previous && last.end - last.start === 1) {
      let used = rows[last.start].height;
      while (last.end - last.start < 3 && previous.end - previous.start > 3) {
        const moved = rows[previous.end - 1].height;
        if (used + moved > rowEnd - rowTop) break;
        previous.end--;
        last.start--;
        used += moved;
      }
    }
    const min = Math.min(0, ...models.map(model => model.score));
    const max = Math.max(0, ...models.map(model => model.score));
    const magnitude = Math.max(1, Math.abs(min), Math.abs(max));
    const basis = max / magnitude - min / magnitude || 1;
    const scale = (score: number) => ((score / magnitude - min / magnitude) / basis) * (inner - 36);
    const zero = scale(0);
    const files: Array<[string, Uint8Array | string]> = [];
    const pages: Array<{ page: number; file: string; first: number; last: number; sha256: string }> = [];
    let total = 0;
    for (const [index, { start, end }] of groups.entries()) {
      await verify?.();
      if (parsePngQuality(document.documentElement.dataset.pngQuality ?? null) !== quality) {
        throw new Error("PNG 分辨率已变化，请重新导出。");
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = accent;
      ctx.fillRect(margin, margin - 4, 22, 2);
      ctx.fillStyle = ink;
      ctx.font = font(700, 19);
      heading.forEach((line, i) => ctx.fillText(line, margin, margin + i * 22));
      ctx.fillStyle = muted;
      ctx.font = font(500, 12);
      orderLines.forEach((line, i) => ctx.fillText(line, margin, margin + heading.length * 22 + i * 15));
      let y = rowTop;
      for (let i = start; i < end; i++) {
        const { model, nameLines, value, height } = rows[i];
        ctx.fillStyle = muted;
        ctx.font = font(700, 12);
        ctx.fillText("#" + ranks.get(model.score), margin, y + 1);
        ctx.fillStyle = ink;
        ctx.font = font(600, 14);
        nameLines.forEach((line, n) => ctx.fillText(line, margin + 36, y + n * modelLeading));
        ctx.font = font(700, 16);
        ctx.textAlign = "right";
        ctx.fillText(value, size - margin, y);
        ctx.textAlign = "left";
        const track = margin + 36;
        const delta = scale(model.score);
        const strip = y + height - stripInset;
        ctx.fillStyle = "#eeeaf6";
        ctx.fillRect(track, strip, inner - 36, 6);
        ctx.fillStyle = model.customColor ?? accent;
        if (delta === zero) ctx.fillRect(track + Math.min(inner - 38, zero), strip, 2, 6);
        else ctx.fillRect(track + Math.min(zero, delta), strip, Math.abs(delta - zero), 6);
        y += height;
      }
      ctx.fillStyle = muted;
      ctx.font = font(600, sourceSize);
      sourceLines.forEach((line, i) => ctx.fillText(line, margin, footTop + i * sourceLeading));
      ctx.font = font(500, 12);
      ctx.fillText("第 " + (index + 1) + "/" + groups.length + " 页 · 第 " + (start + 1) + "–" + end + " 项" + (input.watermark ? " · WildBench-AA" : ""),
        margin, footTop + sourceLines.length * sourceLeading);
      const image = await encoded(canvas);
      if (firstPageOnly) return { image, pages: groups.length };
      const bytes = new Uint8Array(await image.arrayBuffer());
      total += bytes.length;
      if (total > maxBytes - 65536) throw new RangeError("方形分页超出 32 MiB；请选标准 2×后重试。");
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const sha256 = Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
      const file = "page-" + String(index + 1).padStart(2, "0") + ".png";
      files.push([file, bytes]);
      pages.push({ page: index + 1, file, first: start + 1, last: end, sha256 });
    }
    await verify?.();
    if (parsePngQuality(document.documentElement.dataset.pngQuality ?? null) !== quality) {
      throw new Error("PNG 分辨率已变化，请重新导出。");
    }
    files.push(["manifest.json", JSON.stringify({ version: 1, layout: "phone-square",
      totalRows: models.length, pageRows: maxRows, quality, pages }, null, 2) + "\n"]);
    const url = URL.createObjectURL(new Blob([publicationArchive(files, maxBytes)], { type: "application/zip" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "ranking-phone-square.zip";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
