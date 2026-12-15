import { useRef, useState } from "react";
import { publicationNativeSvg, publicationSvgText, type PublicationStyle, type PublicationSvgFont } from "../../../shared/publication-native-svg";
import { publicationPngToRasterPdf } from "../../../shared/publication-raster-pdf";
import type { PublicationRecord } from "../../../shared/matrix-publication-snapshot";
import { checkImageScope, PublicationScopeError } from "../../../shared/publication-scope";
import { loadPublicationSvgFonts } from "./publication-svg-fonts";

type Format = "svg" | "png" | "pdf" | "preview";
class RasterLimitError extends RangeError {
  constructor() { super("PNG／图像版 PDF 尺寸过大，请下载 SVG。"); }
}
interface Render {
  key: string;
  record: PublicationRecord;
  fonts: PublicationSvgFont[];
  svg: Blob;
  png?: Blob;
}

// SVG image documents may paint shapes before their embedded fonts are usable.
// Canvas loads the exact same verified WOFF2 faces before drawing the same
// text and geometry primitives. No live DOM, system-font shortcut, or artwork.
async function rasterize(svg: Blob, fonts: readonly PublicationSvgFont[]) {
  const source = new DOMParser().parseFromString(await svg.text(), "image/svg+xml");
  const root = source.documentElement;
  if (root.localName !== "svg" || root.namespaceURI !== "http://www.w3.org/2000/svg") {
    throw new Error("冻结 SVG 画布无效。");
  }
  const size = (el: Element, key: string, fallback = 0) => {
    const value = Number(el.getAttribute(key) ?? fallback);
    if (!Number.isFinite(value)) throw new TypeError("冻结图形坐标无效。");
    return value;
  };
  const width = size(root, "width");
  const height = size(root, "height");
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 8192) || width * height > 8_000_000) {
    throw new RasterLimitError();
  }
  if (!fonts.length) throw new Error("没有已核对的发布字体。");
  const family = "WildBenchRaster" + crypto.randomUUID().replaceAll("-", "");
  const installed: FontFace[] = [];
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("画布不可用。");
  try {
    for (const { base64, unicodeRange } of fonts) {
      const face = await new FontFace(family, Uint8Array.from(atob(base64), char => char.charCodeAt(0)), { unicodeRange }).load();
      document.fonts.add(face);
      installed.push(face);
    }
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, width, height);
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    function paint(el: Element, c: CanvasRenderingContext2D) {
      const fill = el.getAttribute("fill") ?? "#000";
      c.fillStyle = fill;
      const x = size(el, "x");
      const y = size(el, "y");
      switch (el.localName) {
        case "svg": case "g":
          for (const child of Array.from(el.children)) paint(child, c);
          return;
        case "style": case "metadata": return;
        case "rect": {
          const w = el.getAttribute("width") === "100%" ? width : size(el, "width");
          const h = el.getAttribute("height") === "100%" ? height : size(el, "height");
          c.beginPath();
          c.roundRect(x, y, w, h, size(el, "rx"));
          if (fill !== "none") c.fill();
          return;
        }
        case "path": {
          const path = new Path2D(el.getAttribute("d") ?? "");
          if (fill !== "none") c.fill(path);
          const stroke = el.getAttribute("stroke");
          if (stroke && stroke !== "none") {
            c.strokeStyle = stroke; c.lineWidth = size(el, "stroke-width", 1); c.stroke(path);
          }
          return;
        }
        case "text":
          c.font = "400 " + size(el, "font-size", 18) + "px " + family;
          c.fillText(el.textContent ?? "", x, y);
          return;
        default: throw new TypeError("冻结图形含不支持的节点。");
      }
    }
    paint(root, ctx);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(
      new Error("PNG 导出失败。")), "image/png"));
  } finally {
    for (const face of installed) document.fonts.delete(face);
  }
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.append(a);
  try { a.click(); } finally { a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 2000); }
}

export function PublicationFormats({ record, isCurrent, onIssue }: {
  record: PublicationRecord; isCurrent: () => boolean; onIssue: (message: string) => void;
}) {
  const pending = useRef<Format | null>(null);
  const [busy, setBusy] = useState<Format | null>(null);
  const verified = useRef<Render | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [style, setStyle] = useState<PublicationStyle>({ theme: "light", template: "standard" });
  const [preview, setPreview] = useState("");
  const { theme, template } = style;
  const key = JSON.stringify([record.library, record.id, record.version, record.digest, theme, template]);
  const suffix = theme === "light" && template === "standard" ? "" : "-" + theme + "-" + template;

  function change(next: PublicationStyle) {
    if (pending.current || !isCurrent()) return;
    setPreview("");
    onIssue("");
    setStyle(next);
    // Release the previous preview backing store even if the user does not
    // request a new one. The original published record is never re-written.
    if (canvas.current) canvas.current.width = canvas.current.height = 0;
  }

  async function download(format: Format) {
    if (!isCurrent() || pending.current) return;
    pending.current = format;
    setBusy(format);
    onIssue("");
    try {
      // A local preview can be rendered without sharing it. Its cached SVG
      // and PNG are not clearance for a subsequent download.
      if (format !== "preview") checkImageScope(record, format);
      let batch = verified.current;
      if (batch?.key !== key || batch.record !== record) {
        // Neither layout nor palette adds text, so the verified font subsets
        // can be reused for this exact record, never for a replacement.
        const fonts = batch?.record === record ? batch.fonts : await loadPublicationSvgFonts(publicationSvgText(record));
        if (!isCurrent()) return;
        const source = publicationNativeSvg(record, fonts, style);
        batch = { key, record, fonts, svg: new Blob([source], { type: "image/svg+xml;charset=utf-8" }) };
        verified.current = batch;
      }
      let blob = batch.svg;
      if (format !== "svg") {
        const png = batch.png ?? await rasterize(batch.svg, batch.fonts);
        if (!isCurrent()) return;
        batch.png = png;
        if (format === "preview") {
          const image = await createImageBitmap(png);
          try {
            const area = canvas.current;
            if (!isCurrent() || !area) return;
            area.width = image.width;
            area.height = image.height;
            const ctx = area.getContext("2d");
            if (!ctx) throw new Error("预览画布不可用。");
            ctx.drawImage(image, 0, 0);
            setPreview(key);
          } finally { image.close(); }
          return;
        }
        blob = format === "png" ? png : await publicationPngToRasterPdf(png);
      }
      if (isCurrent()) save(blob, "publication-v" + record.version + "-" + record.digest.slice(0, 12) + suffix + "." + format);
    } catch (error) {
      if (isCurrent()) onIssue(error instanceof PublicationScopeError || error instanceof RasterLimitError ? error.message :
        (format === "preview" ? "样式预览失败" : "图像导出失败") + "。请检查发布字体和图片尺寸后重试。");
    } finally {
      pending.current = null;
      setBusy(null);
    }
  }

  return <section aria-label="发布图片和 PDF">
    <p>图标为公开模板标记，不读取厂商图标库。图像版 PDF 与 PNG 同图，不支持选择文字。</p>
    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
      <label>主题 <select id="publication-theme" disabled={!!busy} value={theme}
        onChange={event => change({ theme: event.target.value === "night" ? "night" : "light", template })}>
        <option value="light">晴昼</option><option value="night">深蓝夜色</option>
      </select></label>
      <label>模板 <select id="publication-template" disabled={!!busy} value={template}
        onChange={event => change({ theme, template: event.target.value === "compact" ? "compact" : "standard" })}>
        <option value="standard">标准卡片</option><option value="compact">紧凑条纹表</option>
      </select></label>
      <button type="button" id="publication-style-preview" disabled={!!busy}
        onClick={event => { if (event.detail < 2) void download("preview"); }}>预览样式</button>
    </div>
    <p>仅影响本次图片和 PDF，不修改已发布的 v{record.version} 及其名单。</p>
    <div hidden={preview !== key} style={{ maxHeight: "40dvh", overflow: "auto" }}>
      <canvas ref={canvas} id="publication-preview-canvas" aria-label={"v" + record.version + " 发布图片预览"}
        data-theme={theme} data-template={template} data-digest={record.digest}
        style={{ display: "block", width: "100%", height: "auto" }} />
    </div>
    {/* Keep the specific format button focused while its one download is in
        flight; the existing pending guard still prevents duplicate activation. */}
    {(["svg", "png", "pdf"] as const).map(format => <button type="button" key={format} id={"publication-export-" + format}
      disabled={!!busy && busy !== format} aria-disabled={busy === format || undefined} aria-busy={busy === format || undefined}
      style={busy === format ? { cursor: "progress" } : undefined}
      onClick={event => { if (event.detail < 2) void download(format); }}>
      {format === "pdf" ? "下载图像版 PDF" : "下载 " + format.toUpperCase()}
    </button>)}
    {busy && <p role="status">正在生成 {busy === "preview" ? "样式预览" : busy.toUpperCase()}…</p>}
  </section>;
}
