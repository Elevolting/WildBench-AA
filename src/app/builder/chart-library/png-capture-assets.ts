import { awaitPngResource } from "./png-capture-step";

// This module prepares capture-local assets only. Its caller owns the
// deadline, staging surface, output dimensions and delivery.
function dataUrl(blob: Blob, signal: AbortSignal): Promise<string> {
  const reader = new FileReader();
  return awaitPngResource(signal, () => new Promise<string>((resolve, reject) => {
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("图片数据读取失败。"));
    reader.onerror = () => reject(new Error("图片数据读取失败。"));
    reader.readAsDataURL(blob);
  }), () => { if (reader.readyState === FileReader.LOADING) reader.abort(); });
}

export function decodePngImage(image: HTMLImageElement, signal: AbortSignal) {
  return awaitPngResource(signal, () => image.decode(), () => { image.removeAttribute("srcset"); image.removeAttribute("src"); });
}

function coversText(unicodeRange: string, codePoints: readonly number[]): boolean {
  if (!unicodeRange) return true;
  return unicodeRange.split(",").some(range => {
    const [start, end = start] = range.trim().slice(2).split("-");
    const lower = Number.parseInt(start.replaceAll("?", "0"), 16);
    const upper = Number.parseInt(end.replaceAll("?", "F"), 16);
    return codePoints.some(point => point >= lower && point <= upper);
  });
}

export async function embedChartFonts(card: HTMLElement, signal: AbortSignal): Promise<string> {
  const families = new Set<string>();
  const textNodes = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let text = textNodes.nextNode(); text; text = textNodes.nextNode()) {
    if (!text.textContent?.trim() || !text.parentElement) continue;
    for (const name of getComputedStyle(text.parentElement).fontFamily.split(",")) {
      families.add(name.replace(/["']/g, "").trim());
    }
  }
  const codePoints = [...new Set(Array.from(card.textContent ?? "", character => character.codePointAt(0)!))];
  const rules = Array.from(document.styleSheets).flatMap(sheet => {
    if (sheet.href && new URL(sheet.href).origin !== location.origin) return [];
    return Array.from(sheet.cssRules).filter((rule): rule is CSSFontFaceRule => {
      if (!(rule instanceof CSSFontFaceRule)) return false;
      const family = rule.style.getPropertyValue("font-family").replace(/["']/g, "");
      return families.has(family) && coversText(rule.style.getPropertyValue("unicode-range"), codePoints);
    });
  });

  // Embed only the subsets covering visible chart text, including SVG labels.
  const embedOne = async (rule: CSSFontFaceRule) => {
    signal.throwIfAborted();
    const family = rule.style.getPropertyValue("font-family").replace(/["']/g, "");
    const source = rule.style.getPropertyValue("src");
    const woff2 = source.match(/url\(["']?([^"')]+\.woff2)["']?\)/i)?.[1];
    if (!woff2) throw new Error(`字体缺少 WOFF2 资源：${family}。`);
    const url = new URL(woff2, rule.parentStyleSheet?.href ?? document.baseURI);
    if (url.origin !== location.origin) throw new Error(`字体资源必须由本机应用提供：${url.href}。`);
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`字体读取失败：${url.href}（HTTP ${response.status}）。`);
    const data = await dataUrl(await response.blob(), signal);
    const embeddedSource = `url("${data}") format("woff2")`;
    // SVG images use the embedded URLs, which are not covered by document.fonts.ready.
    try {
      // This probe uses only a loaded data URL, never a late network URL.
      await awaitPngResource(signal, () => new FontFace(family, embeddedSource).load());
    } catch (error) {
      signal.throwIfAborted();
      throw new Error(`PNG 字体无法解码：${family}（${url.href}）。`, { cause: error });
    }
    return rule.cssText
      .replace(/\bsrc:\s*[^;}]+/i, `src: ${embeddedSource}`)
      .replace(/font-display:\s*[^;}]+/i, "font-display: block");
  };
  // Editing a title can introduce uncached CJK ranges mid-session. Keep
  // fetches and decoded font probes bounded in the mobile browser; preserve
  // the declaration order independent of completion order.
  const embedded: string[] = [];
  for (let i=0; i<rules.length; i+=4) {
    signal.throwIfAborted();
    embedded.push(...await Promise.all(rules.slice(i, i+4).map(embedOne)));
  }
  return embedded.join("\n");
}

export async function inlineImages(card: HTMLElement, sources: WeakMap<Element,string>, signal: AbortSignal): Promise<void> {
  const images = Array.from(card.querySelectorAll("img, svg image"));
  const cache = new Map<string, Promise<string>>();
  await Promise.all(images.map(async image => {
    signal.throwIfAborted();
    const url = sources.get(image) ?? (image instanceof HTMLImageElement ? image.currentSrc || image.src : image.getAttribute("href") || image.getAttribute("xlink:href"));
    if (!url) return;
    let pending = cache.get(url);
    if (!pending) {
      pending = (async () => {
        const source = url.startsWith("data:") ? "内嵌图片" : url;
        let embedded = url;
        if (!url.startsWith("data:")) {
          const response = await fetch(url, { signal });
          if (!response.ok) throw new Error(`图片读取失败：${source}（HTTP ${response.status}）。`);
          const blob = await response.blob();
          if (!blob.type.startsWith("image/")) throw new Error(`图片格式无效：${source}（${blob.type || "未知类型"}）。`);
          embedded = await dataUrl(blob, signal);
        }
        signal.throwIfAborted();
        const probe = new Image();
        probe.src = embedded;
        try {
          await decodePngImage(probe, signal);
        } catch (error) {
          signal.throwIfAborted();
          throw new Error(`图片无法解码：${source}。`, { cause: error });
        }
        return embedded;
      })();
      cache.set(url, pending);
    }
    const embedded = await pending;
    signal.throwIfAborted();
    if (image instanceof HTMLImageElement) {
      // Do not repurpose a cloned <img> while its former URL may still be loading:
      // Firefox can reject decode() for the cancelled request even for a valid SVG.
      // Keep all presentation attributes, but start a single, embedded request.
      const replacement = new Image();
      for (const { name, value } of Array.from(image.attributes)) {
        if (name !== "src" && name !== "srcset" && name !== "loading") replacement.setAttribute(name, value);
      }
      replacement.loading = "eager";
      replacement.src = embedded;
      try {
        await decodePngImage(replacement, signal);
      } catch (error) {
        signal.throwIfAborted();
        throw new Error("图表中的内嵌图片解码失败，请核对图标。", { cause: error });
      }
      image.replaceWith(replacement);
    } else {
      image.setAttribute("href", embedded);
      image.removeAttribute("xlink:href");
    }
  }));
}
