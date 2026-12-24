import { frameLimits } from "../../../shared/figure-frame";
import { parsePngAspect } from "./png-aspect";

/** Capture the same detached card that supplies the art. A later work switch,
 * UI theme change or device preference cannot retarget this image. */
export function pngFrame(data: Readonly<Record<string, string | undefined>>) {
  if (data.figureFrame === undefined) return;
  const border = Number(data.frameBorderWidth);
  const radius = Number(data.frameRadius);
  const color = data.frameBorderColor;
  const ratio = data.frameRatio;
  if (!Number.isInteger(border) || border < 0 || border > frameLimits.borderWidth[1] ||
      !Number.isInteger(radius) || radius < 0 || radius > frameLimits.radius[1] ||
      !color || !/^#[0-9a-f]{6}$/i.test(color) ||
      !ratio || !["auto", "16:9", "1:1", "9:16"].includes(ratio)) {
    throw new Error("请检查图表外框设置后再导出。");
  }
  return { border, radius, color, aspect: parsePngAspect(ratio) };
}

export function pngFramePixels(frame: NonNullable<ReturnType<typeof pngFrame>>, zoom: number, width: number, height: number) {
  const border = frame.border * zoom;
  const radius = Math.min(frame.radius * zoom, width / 2, height / 2);
  if (Math.min(width, height) <= 2 * border) throw new Error("外框过宽，请调整尺寸后再导出。");
  return { border, radius, innerRadius: Math.max(0, radius - border) };
}
