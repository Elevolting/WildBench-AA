import type { ReactNode } from "react";
import type { FigureStyle } from "../../shared/figure-style";
import type { MetricChartSpec } from "../../shared/charts/chart-spec";
import { DISTINCT_PALETTE } from "./color-palette";
import { figureSurface } from "./figure-paint";

export type MatrixProps = { figureStyle?: FigureStyle; spec: MetricChartSpec; dark: boolean; rowColors: readonly string[] };

export function segmentColor(index: number) {
  return DISTINCT_PALETTE[index] ?? `hsl(${(index * 137.508) % 360}, 59%, 47%)`;
}

export function Figure({ title, note, dark, figureStyle, children }: { figureStyle?: FigureStyle; title: string; note: string; dark: boolean; children: ReactNode }) {
  const tokens = figureSurface(dark, figureStyle);
  return <figure aria-label={title} style={{ margin: 0, padding: 18, background: tokens.surface, color: tokens.ink, fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
    <figcaption style={{ marginBottom: 16 }}>
      <strong style={{ fontSize: 19 }}>{title}</strong>
      <div style={{ color: tokens.muted, marginTop: 5, lineHeight: 1.5 }}>{note}</div>
    </figcaption>
    {children}
  </figure>;
}

export function Mark({ color }: { color: string }) {
  return <span aria-hidden="true" style={{ display: "inline-block", width: 9, height: 9, borderRadius: "50%", background: color, border: "1px solid currentColor", marginRight: 6 }} />;
}
