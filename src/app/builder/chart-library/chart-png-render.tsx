"use client";

import { createRef } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { ChartDocument } from "../../../shared/charts/chart-document";
import { isNativeObservationSpec } from "../../../shared/charts/native-observation-order";
import { activeFigurePaper } from "../../../shared/figure-frame";
import { ChartSheet, chartDrawing } from "./chart-library-artwork";
import { StylePreview } from "./chart-preview";
import { chartBackground } from "./chart-surface";
import { previewPinnedChartPng, type ChartPngProjection, type PngPaper, type PinnedPngSettings } from "./export-chart-png";
import { nextFrame } from "./png-capture-layout";
import { waitCumulativeBatchLayout } from "./cumulative-paper-ready";
import { applyChartPaperSettings, captureChartPaperSettings, type ChartPaperSettings } from "./chart-paper";
import workspace from "../builder.module.css";

const referenceWidth = 1024;

export function captureWorkspacePaper() {
  const scopes = Array.from(document.getElementsByClassName(workspace.workspace))
    .filter((element): element is HTMLElement => element instanceof HTMLElement && element.tagName === "MAIN");
  return captureChartPaperSettings(scopes, window);
}

type PaperRender = {
  drawing: ReturnType<typeof chartDrawing>;
  builtInId?: string;
  active: () => boolean;
  typography: ChartPaperSettings;
  settings: PinnedPngSettings;
  paper: PngPaper;
  signal: AbortSignal;
};

/** Render an isolated sheet with the same paper and plot components as the live view. */
export async function renderReferencePng({ drawing, builtInId, active, typography, settings, paper, signal }: PaperRender) {
  signal.throwIfAborted();
  if (!active()) throw new Error("已取消这张图的渲染。");
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  host.dataset.localChartBatchRender = "";
  host.style.cssText = `position:fixed;left:-100000px;top:0;width:${referenceWidth}px;box-sizing:border-box;pointer-events:none;forced-color-adjust:none`;
  applyChartPaperSettings(host, typography);
  const ref = createRef<HTMLElement>();
  const root = createRoot(host);
  const { spec, appearance } = drawing;
  try {
    document.body.appendChild(host);
    flushSync(() => root.render(
      <StylePreview.Provider value={spec.kind === "cumulative"}>
        <ChartSheet drawing={drawing} place="sample" builtInId={builtInId} cardRef={ref} referenceWidth={referenceWidth} locked />
      </StylePreview.Provider>
    ));
    const card = ref.current;
    if (!card) throw new Error("所选纸面未挂载。");
    const current = () => active() && ref.current === card && card.isConnected;
    if (spec.kind === "cumulative") {
      await waitCumulativeBatchLayout(card, spec, current, signal, nextFrame);
    } else {
      await nextFrame(signal);
      if (!current()) throw new Error("已取消这张图的渲染。");
      await nextFrame(signal);
    }
    if (!current()) throw new Error("所选纸面已变化，本项未导出。");
    return await previewPinnedChartPng(card, chartBackground(appearance), paper, settings, signal);
  } finally {
    try { root.unmount(); } finally { host.remove(); }
  }
}

// A live range, series highlight or authored frame belongs to the observed DOM.
// The following unframed plots are fully specified by the document itself.
export function referenceProjection(document: ChartDocument, builtInId: string | undefined): ChartPngProjection | undefined {
  const { spec, appearance } = document;
  if (activeFigurePaper(appearance.figureStyle?.frame)) return;
  if (spec.kind !== "column" && spec.kind !== "rank-correlation" && !isNativeObservationSpec(spec)) return;
  return (settings, paper, signal) => renderReferencePng({
    drawing: chartDrawing(spec, appearance), builtInId, active: () => !signal.aborted,
    typography: captureWorkspacePaper(), settings, paper, signal,
  });
}
