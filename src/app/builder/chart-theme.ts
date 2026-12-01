export const chartTheme = {
  grid: "#e5e7eb",
  gridDash: "2 4",
  tick: { fill: "#6b7078", fontSize: 11.5 },
  ink: "#111214",
  cursor: "#f3f4f6",
  focusArea: "rgba(144, 238, 144, 0.24)",
  opposingArea: "#f7f8f9",
  frontier: "rgba(17, 18, 20, 0.78)",
  brandPurple: "#8842fd",
  brandPlum: "#741a66",
} as const;

export interface ChartSurfaceTokens {
  readonly ink: string;
  readonly inkSecondary: string;
  readonly muted: string;
  readonly grid: string;
  readonly gridDash: string;
  readonly baseline: string;
  readonly border: string;
  readonly surface: string;
  readonly subtleSurface: string;
  readonly focusArea: string;
  readonly frontier: string;
  readonly positive: string;
  readonly positiveBg: string;
  readonly negative: string;
  readonly negativeBg: string;
  readonly barRadius: number;
  readonly headingFont: string;
  readonly bodyFont: string;
}

export function chartSurfaceTokens(dark: boolean): ChartSurfaceTokens {
  if (dark) {
    return {
      ink: "#f8fafc",
      inkSecondary: "#cbd5e1",
      muted: "#94a3b8",
      grid: "#334155",
      gridDash: "2 4",
      baseline: "#475569",
      border: "#334155",
      surface: "#0f172a",
      subtleSurface: "#1e293b",
      focusArea: "rgba(34, 197, 94, 0.14)",
      frontier: "rgba(226, 232, 240, 0.72)",
      positive: "#86efac",
      positiveBg: "rgba(34, 197, 94, 0.16)",
      negative: "#fca5a5",
      negativeBg: "rgba(239, 68, 68, 0.16)",
      barRadius: 2,
      headingFont: "var(--heading-face)",
      bodyFont: "var(--body-face)",
    };
  }
  return {
    ink: "#111214",
    inkSecondary: "#374151",
    muted: "#6b7078",
    grid: "#e5e7eb",
    gridDash: "2 4",
    baseline: "#d1d5db",
    border: "#e2e8f0",
    surface: "#ffffff",
    subtleSurface: "#f3f4f6",
    focusArea: "rgba(144, 238, 144, 0.24)",
    frontier: "rgba(17, 18, 20, 0.72)",
    positive: "#166534",
    positiveBg: "rgba(22, 163, 74, 0.12)",
    negative: "#991b1b",
    negativeBg: "rgba(220, 38, 38, 0.12)",
    barRadius: 2,
    headingFont: "var(--heading-face)",
    bodyFont: "var(--body-face)",
  };
}
