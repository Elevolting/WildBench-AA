import type { Metadata } from "next";

import { ChartLibrary } from "../chart-library/chart-library";

export const metadata: Metadata = {
  title: "榜单图表库",
  description: "模型测评和价格性能对比的交互图表模板。",
};

export default function ChartLibraryPage() {
  return <ChartLibrary />;
}
