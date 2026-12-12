import type { Metadata } from "next";

import example from "../example.json";
import { Suspense } from "react";
import { StudioEntry } from "./studio-entry";

export const metadata: Metadata = {
  title: "自定义排榜工作台",
  description: "左编右看实时自定义榜单、坐标轴、品牌配色与 Logo，并导出 AA 风格图卡。",
};

export default function StudioPage() {
  return <Suspense fallback={null}><StudioEntry example={example} /></Suspense>;
}
