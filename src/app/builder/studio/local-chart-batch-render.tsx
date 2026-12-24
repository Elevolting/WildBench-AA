import { localBatchPaintError } from "../../../shared/local-chart-batch";
import { chartDrawing } from "../chart-library/chart-library-artwork";
import { renderReferencePng } from "../chart-library/chart-png-render";
import type { PinnedPngSettings } from "../chart-library/export-chart-png";
import { verifiedLocalChartPng, type PinnedLocalChart } from "./local-chart-batch-read";
import type { ChartPaperSettings } from "../chart-library/chart-paper";

type BatchRenderSettings = PinnedPngSettings & { readonly paper: ChartPaperSettings };

export function renderLocalChartBatchPng(library: string, work: PinnedLocalChart, active: () => boolean,
    settings: BatchRenderSettings, signal: AbortSignal) {
  return verifiedLocalChartPng(library, work, active, async (document, current) => {
    try {
      return await renderReferencePng({
        drawing: chartDrawing(document.spec, document.appearance), typography: settings.paper,
        settings, paper: "authored", active: current, signal,
      });
    } catch (error) {
      throw localBatchPaintError(error);
    }
  }, undefined, signal);
}
