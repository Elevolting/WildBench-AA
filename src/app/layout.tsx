import { workbenchDescription } from "./workbench-description";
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
  description: workbenchDescription,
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
