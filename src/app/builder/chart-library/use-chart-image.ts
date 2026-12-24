import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { chartBackground, nativeVectorPaper } from "./chart-surface";
import { histogramNativeScene, histogramNativeSvg } from "../../../shared/charts/histogram-native-svg";
import { nativeObservationScene } from "../../../shared/charts/native-observation-svg";
import { isNativeObservationSpec } from "../../../shared/charts/native-observation-order";
import { loadPublicationSvgFonts } from "../studio/publication-svg-fonts";
import { nativeVectorPrintPages } from "../../../shared/charts/native-vector-pagination";
import { guardNativePrint } from "./native-print-guard";
import { nativeVectorAttempt, type NativeVectorAttempt } from "./native-vector-attempt";
import { showNativeSvgPages } from "./native-svg-pages-print";
import { verifyExportHead } from "../studio/live-export-head";
import { joinedHeaders, pinWorkDestination, watchJoinedRead } from "../work-session-headers";
import { isFigureDraft, type joinedCharts } from "./joined-charts";
import type { LibraryCard } from "./chart-library-session";
import { isRepeatedExportActivation } from "./export-activation";
import { copyChartPng, exportChartPng } from "./export-chart-png";

import { trackCopyDelivery } from "../previous-png-copy";
import { usePreviousCopyStore } from "../previous-png-copy-notice";

// The selected library may leave and rejoin before React paints. Abort the
// actual pending read, but distinguish a binding change from an SVG timeout.
function watchSavedDownload(library: string, controller: AbortController) {
  const current = pinWorkDestination(library);
  return { current, release: watchJoinedRead(library, controller) };
}

export function useChartImage(current: LibraryCard, onError: (message: string) => void, choices: object,
    library?: string, read?: ReturnType<typeof joinedCharts>["read"]) {
  const previousCopies=usePreviousCopyStore();
  const work = read?.();
  const card = useRef<HTMLElement>(null);
  const view = useMemo(() => ({ current, library, work, choices }), [current, library, work, choices]);
  const active = useRef<symbol | null>(null);
  const pngCapture = useRef<AbortController | null>(null);
  const vectorCapture = useRef<NativeVectorAttempt | null>(null);
  const lastActivation = useRef<HTMLButtonElement | null>(null);
  const [pending, setPending] = useState<{ view: typeof view; action: "download" | "transparent" | "svg" | "pdf" | "copy" | "document" } | null>(null);
  const [copied, setCopied] = useState<typeof view | null>(null);
  const [cardError, setCardError] = useState<{ view: typeof view; message: string } | null>(null);
  const [delivery, setDelivery] = useState<{ view: typeof view; text: string } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const theme = current.appearance.theme;
  const styleDraft = isFigureDraft(work);
  const paint = current.appearance.figureStyle ? "custom" : theme;
  const name = `chart-${current.spec.kind}-${paint}${styleDraft ? "-pending" : ""}.png`;
  const background = chartBackground(current.appearance);

  useLayoutEffect(() => () => {
    active.current = null;
    pngCapture.current?.abort(new Error("图表或工作库已切换，已取消 PNG 成图。"));
    pngCapture.current = null;
    vectorCapture.current?.abort();vectorCapture.current=null;
    window.clearTimeout(timer.current);
  }, [view]);

  function allowExportActivation(event: React.MouseEvent<HTMLButtonElement>) {
    const repeated = isRepeatedExportActivation(lastActivation.current, event.currentTarget, event.detail);
    lastActivation.current = event.currentTarget;
    return !repeated;
  }

  async function run(action: "download" | "transparent" | "svg" | "pdf" | "copy" | (() => void), fromCard = false, popup?: Window, releasePrintGuard?:()=>void) {
    if (active.current || !card.current) return;
    // Check the individual attempt at delivery, not just the selected ID:
    // an old export must also be rejected after A → B → A or an unmount.
    const element = card.current;
    const attempt = Symbol();
    active.current = attempt;
    const png = action === "download" || action === "transparent" || action === "copy" ? new AbortController() : null;
    // The binding can leave A and return to A before React commits another view.
    // After the one clipboard request starts, revoke future bytes, never recall or resend them.
    const releaseCopy=action==="copy" && library && png ? watchJoinedRead(library,png) : undefined;
    const sameCopyOwner=()=>!png?.signal.aborted && active.current===attempt && card.current===element && element.isConnected && read?.()===work && (!work||joinedHeaders()["X-WildBench-Library"]===library);
    const copyDelivery=action==="copy"?trackCopyDelivery(previousCopies,sameCopyOwner):null;
    pngCapture.current = png;
    const vector=action==="svg"||action==="pdf"?nativeVectorAttempt(popup):null;
    vectorCapture.current=vector;
    // Copy already has its own observer and one-way OS handoff. Every other saved
    // download owns its reads and handoff only until the file or print page is ready.
    const savedLibrary = action !== "copy" && work?.base?.version && !work.dirty &&
      library && joinedHeaders()["X-WildBench-Library"] === library ? library : undefined;
    const json = savedLibrary && typeof action === "function" ? new AbortController() : null;
    const delivery = json ?? vector ?? png;
    const owner = savedLibrary && delivery ? watchSavedDownload(savedLibrary, delivery) : null;
    function checkView() {
      // The joined store may start switching before React paints the next card.
      if ((owner && !owner.current()) || active.current !== attempt || card.current !== element || !element.isConnected ||
          read?.() !== work || (work && joinedHeaders()["X-WildBench-Library"] !== library)) {
        throw new Error("图表或工作库已切换，已取消导出。");
      }
      if (work?.status === "loading" || work?.status === "saving") {
        throw new Error("请等待读取或保存完成后再导出。");
      }
    }
    async function verify(signal?: AbortSignal) {
      signal?.throwIfAborted();
      checkView();
      const base = work?.base;
      if (!base?.version || work?.dirty) return;
      if (!library || base.id !== current.id || base.body.kind !== "chart" || base.body.id !== base.id) {
        throw new Error("工作库或图表不一致，请刷新后核对。");
      }
      await verifyExportHead({ library, kind: "chart", id: base.id, version: base.version }, signal);
      signal?.throwIfAborted();
      checkView();
    }
    const pngGuard = png ? { signal: png.signal, before: work?.base?.version && !work.dirty ? verify : undefined } : undefined;
    setPending({ view, action: typeof action === "function" ? "document" : action });
    setCopied(null);
    setCardError(null);
    setDelivery(null);
    window.clearTimeout(timer.current);
    onError("");
    try {
      checkView();
      if (typeof action === "function") {
        await verify(json?.signal);
        checkView();
        action();
      } else if (action === "svg" || action === "pdf") {
        if (!isNativeObservationSpec(current.spec)) throw new Error("此图型暂不支持原生矢量数据版。");
        const vectorStyle = nativeVectorPaper(current.appearance, current.spec.kind);
        const scene = current.spec.kind === "histogram" ? histogramNativeScene(current.spec, vectorStyle) : nativeObservationScene(current.spec, vectorStyle);
        const pages=action==="pdf" ? nativeVectorPrintPages(scene) : undefined;
        if(!vector)throw new Error("缺少矢量导出的受控执行。");
        const fontText=scene.text + (pages && pages.length>1 ? " 0123456789 /" : "");
        const fonts=await vector.wait(()=>loadPublicationSvgFonts(fontText,vector.signal));
        await vector.wait(()=>verify(vector.signal));checkView();
        if (pages) {
          if(!popup||!releasePrintGuard)throw new Error("打印窗口未打开。");
          await showNativeSvgPages(popup,pages,fonts,vector,()=>verify(vector.signal));
          vector.check();checkView();releasePrintGuard();
        } else {
          const svg=histogramNativeSvg(scene,fonts);
          vector.check();checkView();
          const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
          const link = document.createElement("a");
          link.href = url; link.download = name.replace(/\.png$/, "-vector.svg");
          try { link.click(); } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
        }
      } else if (action === "download" || action === "transparent") {
        const paper = action === "transparent" ? "transparent" : "authored";
        const file = paper === "transparent" ? name.replace(/\.png$/, "-transparent.png") : name;
        await exportChartPng(element, file, background, verify, paper, pngGuard);
      } else {
        await copyChartPng(element, background, verify, pngGuard, copyDelivery?.observed);
        if (!sameCopyOwner()) return;
        setCopied(view);
        timer.current = window.setTimeout(() => setCopied(null), 2200);
      }
      if (active.current === attempt && read?.() === work && (!owner || owner.current())) {
        const text = action === "pdf" ? "打印页面已准备好。" : action === "copy" ? "已复制图片。" : "已发起文件下载。";
        setDelivery({ view, text });
      }
    } catch (error) {
      if (popup && vector?.owns()) popup.close();
      if (active.current === attempt && read?.() === work && (!owner || owner.current()) && (action!=="copy"||sameCopyOwner())) {
        const message = error instanceof Error ? error.message : String(error);
        if (fromCard) setCardError({ view, message });
        else onError(message);
      }
    } finally {
      owner?.release();releaseCopy?.();copyDelivery?.finish();
      vector?.dispose();if(vectorCapture.current===vector)vectorCapture.current=null;
      if (active.current === attempt) {
        if(pngCapture.current===png)pngCapture.current=null;
        active.current = null;
        setPending(null);
      }
    }
  }

  function savePng(event: React.MouseEvent<HTMLButtonElement>) {
    if (allowExportActivation(event)) void run("download");
  }

  function saveCardPng(event: React.MouseEvent<HTMLButtonElement>) {
    if (allowExportActivation(event)) void run("download", true);
  }

  function saveTransparentPng(event: React.MouseEvent<HTMLButtonElement>) {
    if (allowExportActivation(event)) void run("transparent", true);
  }

  function saveNativeSvg(event: React.MouseEvent<HTMLButtonElement>) {
    if (allowExportActivation(event)) void run("svg", true);
  }

  function saveNativePdf(event: React.MouseEvent<HTMLButtonElement>) {
    if (!allowExportActivation(event) || active.current || !card.current) return;
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setCardError({ view, message: "浏览器拦截了打印页，请允许此网站打开打印窗口后重试。" });
      return;
    }
    popup.opener = null;
    const releasePrintGuard=guardNativePrint(popup);
    const message=popup.document.createElement("p");message.textContent="正在读取矢量版与内嵌字体…";popup.document.body.replaceChildren(message);
    void run("pdf", true, popup,releasePrintGuard);
  }

  function handleCopyPng(event: React.MouseEvent<HTMLButtonElement>) {
    if (allowExportActivation(event)) void run("copy", true);
  }

  function exportSavedJson(download: () => void) {
    void run(download);
  }

  const pendingAction = pending && pending.view === view ? pending.action : null;
  return { card, styleDraft, allowExportActivation, exportSavedJson, exporting: pendingAction !== null, pendingAction,
    deliveryStatus: pendingAction ? (pendingAction === "copy" ? "正在复制图片…" : "正在准备导出…")
      : delivery?.view === view ? delivery.text : "",
    cardImageError: cardError?.view === view ? cardError.message : "", copiedPng: copied === view,
    savePng, saveCardPng, saveTransparentPng, saveNativeSvg, saveNativePdf, handleCopyPng };
}
