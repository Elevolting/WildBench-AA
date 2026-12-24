"use client";
import {readyNativePrint,type NativeVectorAttempt} from "./native-vector-attempt";

import { embeddedNativeSvgFontCss, type PublicationSvgFont } from "../../../shared/publication-native-svg";
import { publicationFontLicense } from "../../../shared/publication-font-license";
import { histogramNativeSvg } from "../../../shared/charts/histogram-native-svg";
import type { VectorPrintPage } from "../../../shared/charts/native-vector-pagination";
import { showNativeSvgPrintSheet } from "./native-svg-print";

/** One set of embedded fonts; one physical A4 sheet per disjoint vector
 * fragment set. The already-verified short print path remains unchanged. */
export async function showNativeSvgPages(popup:Window,pages:readonly VectorPrintPage[],fonts:readonly PublicationSvgFont[],attempt:NativeVectorAttempt,verify:()=>Promise<void>) {
  attempt.check();
  if(!pages.length || pages.length>512)throw new RangeError("矢量分页数无效。");
  const first=pages[0];
  if(pages.length===1)return showNativeSvgPrintSheet(popup,histogramNativeSvg(first,fonts),first.width,first.height,attempt,verify);
  const doc=popup.document;
  const sheets=doc.createDocumentFragment();
  for(const [i,page] of pages.entries()){
    if(page.width!==first.width||page.height!==first.height)throw new RangeError("分页尺寸不一致。");
    const parsed=new DOMParser().parseFromString(histogramNativeSvg(page,[]),"image/svg+xml");
    if(parsed.documentElement.localName!=="svg" || parsed.querySelector("parsererror"))throw new TypeError("无法读取此矢量页。");
    const section=doc.createElement("section");section.className="sheet";section.ariaLabel="第 "+(i+1)+" 页，共 "+pages.length+" 页";
    section.appendChild(doc.importNode(parsed.documentElement,true));sheets.appendChild(section);
  }
  const style=doc.createElement("style");
  style.textContent=embeddedNativeSvgFontCss(fonts)+
    ":root{color-scheme:light}html,body{margin:0;padding:0;background:#ececf0}"+
    ".controls{position:sticky;top:0;padding:12px;background:white;color:#111318;font:16px system-ui;z-index:1}"+
    ".controls button{padding:8px 12px;margin-inline-end:12px}.sheet{margin:12px auto;max-width:1140px}"+
    ".sheet svg{width:100%;height:auto;display:block}"+
    "@page{size:A4 portrait;margin:0}@media print{html,body{width:210mm;background:transparent;print-color-adjust:exact;-webkit-print-color-adjust:exact}"+
    ".controls{display:none}.sheet{box-sizing:border-box;width:210mm;height:297mm;max-width:none;margin:0;break-inside:avoid;page-break-inside:avoid}"+
    ".sheet+.sheet{break-before:page;page-break-before:always}.sheet svg{display:block;width:100%;height:100%}}";
  const license=doc.createElement("meta");license.name="wildbench-embedded-font-license";license.content=publicationFontLicense;
  const controls=doc.createElement("div");controls.className="controls";
  const button=doc.createElement("button");button.type="button";button.disabled=true;button.textContent="等待字体…";
  button.addEventListener("click",()=>popup.print());
  controls.append(button,doc.createTextNode("A4 纵向矢量数据版，共 "+pages.length+" 页；普通行和整图不分割。"));
  doc.title="WildBench-AA · 原生矢量分页打印";doc.head.append(style,license);
  doc.body.replaceChildren(controls,sheets);
  await readyNativePrint(popup,doc,attempt,verify);attempt.check();
  button.disabled=false;button.textContent="打印 / 另存 PDF";
}
