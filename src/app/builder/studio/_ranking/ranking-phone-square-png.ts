import { textDigest } from "../../../../shared/document-digest";
import { competitionRanks, type RankedModel, type SortDirection } from "../../../../shared/ranking";
import { selectedPngQuality } from "../../chart-library/export-chart-png";
import { checkPageRows, downloadPngPages, type PngPages } from "../paged-png";

import { phoneParticipantLabels } from "./phone-participant-labels";

const size = 390;
const margin = 16;
const inner = size - margin * 2;
const maxRows = 6;
const modelLeading = 16;
const sourceLeading = 16;
const sourceSize = 13;
const stripInset = 13;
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
    return (await textDigest("wildbench-phone-configuration/v1:" + row.rowId)).toUpperCase();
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

export function previewPhoneSquareRanking(input: PhoneRanking): Promise<PhoneSquareReview> {
  return withPhonePages(input, async ({ groups, render, quality }) => {
    const image = await render(groups[0], 0);
    if (selectedPngQuality() !== quality) throw new Error("PNG 分辨率已变化，请重新预览。");
    return { image, pages: groups.length };
  });
}

export function phoneSquareRankingPng(input: PhoneRanking, verify?: () => Promise<void>) {
  return withPhonePages(input, pages => downloadPngPages(pages, "ranking-phone-square.zip", verify));
}

async function withPhonePages<T>(input: PhoneRanking, consume: (pages: PngPages) => Promise<T>): Promise<T> {
  const quality = selectedPngQuality();
  const { models, title, caption, order, source, direction, format } = input;
  const ids = models.map(item => item.rowId ?? "");
  // Reuse the identity and size checks before projecting the public rows.
  checkPageRows(ids);
  const ranks = competitionRanks(models, direction);
  const names = await phoneIdentityLabels(models, input.participantLabels);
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
    const render: PngPages["render"] = ({ start, end }, index) => {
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
      return encoded(canvas);
    };
    return await consume({ layout: "phone-square", totalRows: models.length, pageRows: maxRows, quality, groups, render });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
