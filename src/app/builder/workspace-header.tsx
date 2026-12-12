"use client";

import { ChevronDown, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { ChartFontSelect } from "./chart-font-select";
import { PngAspectSelect } from "./png-aspect-select";
import { PngQualitySelect } from "./png-quality-select";
import { toggleUiTheme, useUiTheme } from "./ui-theme";
import styles from "./builder.module.css";
import motion from "./motion.module.css";

export function WorkspaceHeader({
  current,
  actions,
}: {
  current: "builder" | "charts" | "studio" | "models";
  actions: ReactNode;
}) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const dark = useUiTheme() === "dark";
  const themeLabel = dark ? "切换到阳之亮面（明亮模式）" : "切换到月之暗面（暗黑模式）";

  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Link href="/builder" className={styles.identity}>
          <span className={styles.brandGlyph} aria-hidden="true">
            <svg viewBox="6 0 52 60">
              <rect x="10" y="40" width="10" height="14" rx="2" fill="#fff" />
              <rect x="25" y="32" width="10" height="22" rx="2" fill="#fff" />
              <rect x="40" y="23" width="10" height="31" rx="2" fill="#8842fd" />
              <path d="m46 3 2.7 7.3L56 13l-7.3 2.7L46 23l-2.7-7.3L36 13l7.3-2.7Z" fill="#8842fd" />
            </svg>
          </span>
          <span>WildBench-AA · 野榜</span>
        </Link>
        {current !== "models" && (
          <button
            type="button"
            id="workspace-tools-toggle"
            className={styles.toolsToggle}
            aria-expanded={toolsOpen}
            aria-controls="workspace-tools"
            onClick={() => setToolsOpen((open) => !open)}
          >
            工具 <ChevronDown size={15} aria-hidden="true" />
          </button>
        )}
        <nav className={styles.workspaceNav} aria-label="工作台导航">
          <Link href="/builder" id="library-back" aria-current={current === "builder" ? "page" : undefined}>榜单总览</Link>
          <Link href="/builder/charts" id="builder-chart-library" aria-current={current === "charts" ? "page" : undefined}>图表库</Link>
          <Link href="/builder/studio" id="builder-studio-nav" aria-current={current === "studio" ? "page" : undefined}>自定义工作台</Link>
          <Link href="/builder/models" prefetch={false} id="builder-model-library-nav" aria-current={current === "models" ? "page" : undefined}>模型卡库</Link>
        </nav>
        <button
          type="button"
          id="workspace-theme-toggle"
          className={`${styles.themeToggle} ${motion.interactivePill}`}
          title={themeLabel}
          aria-label={themeLabel}
          onClick={toggleUiTheme}
        >
          {dark ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
          {dark ? "阳之亮面" : "月之暗面"}
        </button>
        {current !== "models" && (
          <div
            id="workspace-tools"
            className={styles.actions}
            role="group"
            aria-label="当前页面工具"
            data-expanded={toolsOpen}
          >
            <ChartFontSelect />
            <PngQualitySelect />
            <PngAspectSelect />
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
