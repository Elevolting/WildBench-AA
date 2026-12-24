export const PNG_ASPECT_PRESETS = ["16:9", "4:3", "1:1", "3:4", "9:16"] as const;
export const PNG_ASPECT_PREFERENCE = "wildbench.png-aspect.v1";
export {PNG_MAX_EDGE, pngRasterLimit, PngRasterLimitError} from "../../../shared/png-raster-limit";

export interface PngAspect {
  width: number;
  height: number;
}

export function parsePngAspect(value: string): PngAspect | null {
  const match = /^(?:custom:)?(\d+):(\d+)$/.exec(value);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1) return null;
  let a = width;
  let b = height;
  while (b !== 0) {
    [a, b] = [b, a % b];
  }
  return { width: width / a, height: height / a };
}

export function getPngAspectSetting(): string {
  const sessionValue = document.documentElement.dataset.pngAspect;
  if (sessionValue) return sessionValue;
  try {
    const stored = window.localStorage.getItem(PNG_ASPECT_PREFERENCE);
    return stored && parsePngAspect(stored) ? stored : "original";
  } catch {
    return "original";
  }
}

export function pngCanvasPlacement(imageWidth: number, imageHeight: number, aspect: PngAspect | null) {
  if (!aspect) return { width: imageWidth, height: imageHeight, x: 0, y: 0 };
  const scale = Math.max(Math.ceil(imageWidth / aspect.width), Math.ceil(imageHeight / aspect.height));
  const width = scale * aspect.width;
  const height = scale * aspect.height;
  return { width, height, x: Math.floor((width - imageWidth) / 2), y: Math.floor((height - imageHeight) / 2) };
}

/** The authoritative cap applies to the whole fitted bitmap, not CSS rows or just the artwork. */
export function pngRasterPlacement(cssWidth: number, cssHeight: number, ratio: number, aspect: PngAspect | null) {
  const imageWidth = cssWidth * ratio, imageHeight = cssHeight * ratio;
  return { ...pngCanvasPlacement(imageWidth, imageHeight, aspect), imageWidth, imageHeight };
}
