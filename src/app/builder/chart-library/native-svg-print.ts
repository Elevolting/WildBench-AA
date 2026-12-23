"use client";
import {readyNativePrint,type NativeVectorAttempt} from "./native-vector-attempt";

/** A true inline-SVG print sheet. Browser printing—not the raster PDF helper—
 * keeps the SVG geometry and text. Printing/saving remains the user's action. */
export async function showNativeSvgPrintSheet(popup: Window, svg: string, width: number, height: number, attempt: NativeVectorAttempt, verify:()=>Promise<void>) {
  attempt.check();
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new RangeError("矢量 PDF 画布尺寸无效。");
  }
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (parsed.documentElement.localName !== "svg" || parsed.querySelector("parsererror")) {
    throw new TypeError("无法打开原生 SVG 打印页。");
  }
  const doc = popup.document;
  doc.title = "WildBench-AA · 原生 SVG 打印页";
  const style = doc.createElement("style");
  style.textContent = `
    :root { color-scheme:light; }
    html,body { margin:0; padding:0; background:#f4f4f6; }
    .controls { position:sticky; top:0; padding:12px; background:#fff; color:#111318; font:16px system-ui; }
    .controls button { padding:8px 12px; margin:0 12px 0 0; }
    svg { display:block; margin-inline:auto; max-width:none; }
    @page { size:${width}px ${height}px; margin:0; }
    @media print {
      html,body { background:transparent; width:${width}px; height:${height}px; print-color-adjust:exact; -webkit-print-color-adjust:exact; }
      .controls { display:none; }
      svg { margin:0; }
    } `;
  const controls = doc.createElement("div");
  controls.className = "controls";
  const button = doc.createElement("button");
  button.type = "button"; button.disabled = true; button.textContent = "等待字体…";
  button.addEventListener("click", () => popup.print());
  controls.append(button, doc.createTextNode("原生矢量数据版；在系统打印窗选择“另存为 PDF”，关闭窗口不保存任何文件。"));
  const artwork=doc.importNode(parsed.documentElement,true);
  doc.head.append(style);
  doc.body.replaceChildren(controls, artwork);
  await readyNativePrint(popup,doc,attempt,verify);attempt.check();
  button.disabled=false; button.textContent="打印 / 另存 PDF";
}
