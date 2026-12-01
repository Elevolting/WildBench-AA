import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/noto-serif-sc";
import "@fontsource/noto-sans-sc/400.css";
import "@fontsource/noto-sans-sc/500.css";
import "@fontsource/noto-sans-sc/600.css";
import "@fontsource/noto-sans-sc/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "WildBench-AA · 野榜工作台",
  description: "开源 AI 模型野榜制图工作台 — 26 种对比视图、AA/LMArena/OpenRouter 实测预设与高分辨率导出",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `(() => {
          let theme = "light";
          try {
            if (localStorage.getItem("wildbench-ui-theme") === "dark") theme = "dark";
          } catch (error) {
            console.warn("Could not read the saved UI theme", error);
          }
          document.documentElement.dataset.uiTheme = theme;
          document.documentElement.style.colorScheme = theme;
        })();` }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
