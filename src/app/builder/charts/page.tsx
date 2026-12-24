import type { Metadata } from "next";

import { Suspense } from "react";
import { ChartLibraryEntry } from "../chart-library/chart-library-entry";

export const metadata: Metadata = {
  title: "榜单图表库",
  description: "模型测评和价格性能对比的交互图表模板。",
};

export default function ChartLibraryPage() {
  return <Suspense fallback={<main aria-busy="true">正在打开图表库…</main>}><ChartLibraryEntry /></Suspense>;
}
