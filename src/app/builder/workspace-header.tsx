"use client";

import { ChevronDown, Moon, Sun } from "lucide-react";
import Link, { type LinkProps } from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useLayoutEffect, useRef, useState, useTransition, type ComponentProps, type ReactNode } from "react";

import { preventRepeatedBoardAction } from "./board-action";
import { confirmWorkspaceExit, hasUnsavedChanges } from "./use-unsaved-warning";
import { commandBlocked, type Destination } from "./workspace-commands";
import { WorkspaceCommandPanel } from "./workspace-command-panel";
import { ChartFontSelect } from "./chart-font-select";
import { PngAspectSelect } from "./png-aspect-select";
import { PngQualitySelect } from "./png-quality-select";
import { WorkSelector } from "./work-session";
import sessionStyles from "./work-session.module.css";
import { toggleUiTheme, useUiTheme } from "./ui-theme";
import styles from "./builder.module.css";
import motion from "./motion.module.css";

type WorkspaceTarget = "/builder" | "/builder/charts" | "/builder/studio" | "/builder/models";
type NavigationEvent = Parameters<NonNullable<LinkProps["onNavigate"]>>[0];

type WorkspaceLinkProps = Pick<ComponentProps<typeof Link>, "children" | "id" | "className" | "aria-current" | "onNavigate"> & {
  href: WorkspaceTarget;
};

// Avoid fetching every other editor and its data when the header first enters the viewport.
function WorkspaceLink(props: WorkspaceLinkProps) {
  const [interested, setInterested] = useState(false);
  function prepare() { setInterested(true); }
  return <Link {...props} prefetch={interested ? null : false}
    onMouseEnter={prepare} onFocus={prepare} onTouchStart={prepare} />;
}

export function WorkspaceMain({ className, children }: { className: string; children: ReactNode }) {
  return <main className={className} lang="zh-CN" onKeyDownCapture={preventRepeatedBoardAction}>{children}</main>;
}

export function WorkspaceHeader({
  current,
  guardStudioExit = false,
  legacyLibrary = false,
  showWorkVersion = true,
  actions,
  hasUnsavedChangesAction,
  pendingWritesAction,
  commandBusyAction,
}: {
  current: "builder" | "charts" | "studio" | "models";
  actions: ReactNode;
  guardStudioExit?: boolean;
  legacyLibrary?: boolean;
  showWorkVersion?: boolean;
  hasUnsavedChangesAction?: () => boolean;
  pendingWritesAction?: () => readonly Promise<boolean>[];
  commandBusyAction?: () => boolean;
}) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const [temporaryPreferences, setTemporaryPreferences] = useState(false);
  const preferenceFailed = useCallback(() => setTemporaryPreferences(true), []);
  const router = useRouter();
  const waiting = useRef(false);
  const command = useRef<WorkspaceTarget | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [navigationError, setNavigationError] = useState("");
  const [navigating, startNavigation] = useTransition();
  const check = useRef<typeof hasUnsavedChangesAction | null>(null);
  const dark = useUiTheme() === "dark";
  const themeLabel = dark ? "切换到阳之亮面（明亮模式）" : "切换到月之暗面（暗黑模式）";

  useLayoutEffect(() => {
    check.current = hasUnsavedChangesAction;
    return () => { check.current = null; };
  }, [hasUnsavedChangesAction]);

  async function finishNavigation(target: WorkspaceTarget, writes: readonly Promise<boolean>[]) {
    waiting.current = true;
    setSubmitting(true);
    try {
      const results = await Promise.allSettled(writes);
      const failed = results.find(result => result.status === "rejected");
      if (failed) {
        const reason = failed.reason instanceof Error ? failed.reason.message : String(failed.reason);
        setNavigationError(`保存失败，已暂停跳转。${reason}`);
        return;
      }
      if (results.some(result => result.status === "fulfilled" && !result.value)) return;
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (check.current !== null && confirmWorkspaceExit(check.current?.())) startNavigation(() => router.push(target));
    } finally {
      waiting.current = false;
      setSubmitting(false);
    }
  }

  function checkCommand() {
    return commandBlocked(waiting.current || submitting || navigating || !!commandBusyAction?.(),
      hasUnsavedChanges() || !!hasUnsavedChangesAction?.(), false, false);
  }

  function runCommand(destination: Destination, link: HTMLAnchorElement) {
    const reason = checkCommand();
    if (reason) { setNavigationError(reason); return; }
    command.current = destination.href;
    try { link.click(); } finally { command.current = null; }
  }

  function navigate(event: NavigationEvent, target: WorkspaceTarget) {
    if (waiting.current || navigating) {
      event.preventDefault();
      return;
    }
    setNavigationError("");
    // Studio's ordinary navigation flushes text. A command may only leave a
    // clean editor and must not turn a pending draft into a save operation.
    const fromPanel = command.current === target;
    if (fromPanel) {
      const reason = checkCommand();
      if (reason) { event.preventDefault(); setNavigationError(reason); return; }
    }
    const writes = fromPanel && current === "studio" ? undefined : pendingWritesAction?.();
    if (writes?.length) {
      event.preventDefault();
      void finishNavigation(target, writes);
    } else if (!confirmWorkspaceExit(hasUnsavedChangesAction?.())) event.preventDefault();
  }

  return (
    <header className={styles.header} aria-busy={submitting || navigating}>
      <div className={styles.headerInner}>
        <WorkspaceLink href="/builder" className={styles.identity} onNavigate={current === "builder" ? undefined : event => navigate(event, "/builder")}>
          <span className={styles.brandGlyph} aria-hidden="true">
            <svg viewBox="6 0 52 60">
              <rect x="10" y="40" width="10" height="14" rx="2" fill="#fff" />
              <rect x="25" y="32" width="10" height="22" rx="2" fill="#fff" />
              <rect x="40" y="23" width="10" height="31" rx="2" fill="#8842fd" />
              <path d="m46 3 2.7 7.3L56 13l-7.3 2.7L46 23l-2.7-7.3L36 13l7.3-2.7Z" fill="#8842fd" />
            </svg>
          </span>
          <span>WildBench-AA · 野榜</span>
        </WorkspaceLink>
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
          <WorkspaceLink href="/builder" id="library-back" aria-current={current === "builder" ? "page" : undefined}
            onNavigate={current === "builder" ? undefined : event => navigate(event, "/builder")}>榜单总览</WorkspaceLink>
          <WorkspaceLink href="/builder/charts" id="builder-chart-library" aria-current={current === "charts" ? "page" : undefined}
            onNavigate={current === "charts" ? undefined : event => navigate(event, "/builder/charts")}>图表库</WorkspaceLink>
          <WorkspaceLink href="/builder/studio" id="builder-studio-nav" aria-current={current === "studio" ? "page" : undefined}
            onNavigate={current === "studio" && !guardStudioExit ? undefined : event => navigate(event, "/builder/studio")}>自定义工作台</WorkspaceLink>
          <WorkspaceLink href="/builder/models" id="builder-model-library-nav" aria-current={current === "models" ? "page" : undefined}
            onNavigate={current === "models" ? undefined : event => navigate(event, "/builder/models")}>模型卡库</WorkspaceLink>
          <WorkspaceCommandPanel current={current} check={checkCommand} execute={runCommand} />
        </nav>
        <div className={sessionStyles.controls}>
        {!legacyLibrary && <WorkSelector showVersion={showWorkVersion && (current === "builder" || current === "studio")} />}
        <button
          type="button"
          id="workspace-theme-toggle"
          className={`${styles.themeToggle} ${motion.interactivePill}`}
          title={themeLabel}
          aria-label={themeLabel}
          onClick={toggleUiTheme}
        >
          {dark ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
          <span>{dark ? "阳之亮面" : "月之暗面"}</span>
        </button>
        </div>
        {current !== "models" && (
          <div
            id="workspace-tools"
            className={styles.actions}
            role="group"
            aria-label="当前页面工具"
            data-expanded={toolsOpen}
          >
            <ChartFontSelect onPreferenceFailure={preferenceFailed} />
            <PngQualitySelect onPreferenceFailure={preferenceFailed} />
            <PngAspectSelect onPreferenceFailure={preferenceFailed} />
            {actions}
          </div>
        )}
      </div>
      {current !== "models" && temporaryPreferences && <small role="status" className={styles.temporaryPreferences}>
        浏览器无法保存部分偏好，字体和图片设置可能仅本页有效。
      </small>}
      {navigationError && <div className={styles.error} id="workspace-navigation-error" role="alert">
        {navigationError}
        <button id="workspace-dismiss-navigation-error" type="button" className={styles.chipBtn}
          onClick={() => setNavigationError("")}>关闭</button>
      </div>}
    </header>
  );
}
