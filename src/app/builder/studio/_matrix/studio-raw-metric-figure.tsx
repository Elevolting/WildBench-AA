"use client";

import { forwardRef } from "react";
import { defaultChartAppearance } from "../../../../shared/charts/chart-document";
import { projectPublicRawMetricMatrixWork, type RawMetricMatrixWorkDocument } from "../../../../shared/charts/raw-metric-matrix-work";
import { ChartPaper, chartDrawing } from "../../chart-library/chart-library-artwork";
import { CorrelationView } from "../../chart-library/sample-statistics-views";
import narrow from "./studio-raw-metric-protected-panel.module.css";
import { TernaryView } from "../../chart-library/ternary-view";

/** Capture exactly the existing native artwork, with no private source
 * proof, history, row editor or duplicate derived result inside the paper. */
export const StudioRawMetricFigure = forwardRef<HTMLElement, { document: RawMetricMatrixWorkDocument }>(
  function StudioRawMetricFigure({ document }, ref) {
    const spec = projectPublicRawMetricMatrixWork(document);
    return <div className={narrow.figure} aria-label="原生图表成品预览">
      <ChartPaper spec={spec} drawing={chartDrawing(spec, defaultChartAppearance)} frame={undefined} place="studio" cardRef={ref}>
        {spec.kind === "rank-correlation" ? <CorrelationView spec={spec} /> : <TernaryView spec={spec} />}
      </ChartPaper>
    </div>;
  },
);
