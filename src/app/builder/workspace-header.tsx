"use client";

import { ChevronDown, Moon, Sun } from "lucide-react";
import Link, { useLinkStatus, type LinkProps } from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useLayoutEffect, useRef, useState, useTransition, type ComponentProps, type ReactNode } from "react";

import { preventRepeatedBoardAction } from "./board-action";
import { confirmWorkspaceExit, hasUnsavedChanges } from "./use-unsaved-warning";
import { commandBlocked, type Destination } from "./workspace-commands";
import { WorkspaceCommandPanel } from "./workspace-command-panel";
import { useToolDisclosure } from "./compact-tools";
import { ChartFontSelect } from "./chart-font-select";
import { PngAspectSelect } from "./png-aspect-select";
import { PngQualitySelect } from "./png-quality-select";
import { WorkSelector } from "./work-session";
import sessionStyles from "./work-session.module.css";
import { toggleUiTheme, useUiTheme } from "./ui-theme";
import styles from "./builder.module.css";
import motion from "./motion.module.css";
import { retainEntrance } from "./dialog-entry-motion";

type WorkspaceTarget = "/builder" | "/builder/charts" | "/builder/studio" | "/builder/models";
type NavigationEvent = Parameters<NonNullable<LinkProps["onNavigate"]>>[0];

type WorkspaceLinkProps = Pick<ComponentProps<typeof Link>, "children" | "id" | "className" | "aria-current" | "onNavigate"> & {
  href: WorkspaceTarget;
};

function WorkspaceLinkHint() {
  const { pending } = useLinkStatus();
  return <span aria-hidden="true" className={motion.navigationCue} data-nav-pending={pending || undefined} />;
}

// Avoid fetching every other editor and its data when the header first enters the viewport.
function WorkspaceLink(props: WorkspaceLinkProps) {
  const [interested, setInterested] = useState(false);
  function prepare() { setInterested(true); }
  return <Link {...props} className={[props.className, motion.navigationLink].filter(Boolean).join(" ")}
    prefetch={interested ? null : false} onMouseEnter={prepare} onFocus={prepare} onTouchStart={prepare}>
    {props.children}
    <WorkspaceLinkHint />
  </Link>;
}

export function WorkspaceMain({ className, children }: { className: string; children: ReactNode }) {
  return <main className={className} lang="zh-CN" onKeyDownCapture={preventRepeatedBoardAction}>{children}</main>;
}

export function WorkspaceHeading({ title, children }: { title: string; children?: ReactNode }) {
  return <div className={styles.headingBand}>
    <div className={styles.heading}>
      <div>
        <div className={styles.sectionTitleRow}>
          <span className={styles.sectionSquare} aria-hidden="true" />
          <h1>{title}</h1>
        </div>
        {children}
      </div>
    </div>
  </div>;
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
  const tools = useToolDisclosure("workspace-tools");
  const { ref: toolsPanel, "data-expanded": toolsOpen } = tools.group;
  const themeRail = useRef<HTMLSpanElement>(null);
  const themeSun = useRef<HTMLElement>(null);
  const themeMoon = useRef<HTMLElement>(null);
  const themeMotion = useRef<{ target: "light" | "dark"; animations: Animation[] } | null>(null);
  const [temporaryPreferences, setTemporaryPreferences] = useState(false);
  const [temporaryTheme, setTemporaryTheme] = useState(false);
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

  const stopThemeMotion = useCallback(() => {
    const previous = themeMotion.current;
    themeMotion.current = null;
    for (const animation of previous?.animations ?? []) animation.cancel();
  }, []);

  useLayoutEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const settle = () => { if (preference.matches) stopThemeMotion(); };
    preference.addEventListener("change", settle);
    return () => {
      preference.removeEventListener("change", settle);
      stopThemeMotion();
    };
  }, [stopThemeMotion]);

  useLayoutEffect(() => {
    if (themeMotion.current?.target !== (dark ? "dark" : "light")) stopThemeMotion();
  }, [dark, stopThemeMotion]);

  function changeTheme(animate: boolean) {
    const rail = themeRail.current, sun = themeSun.current, moon = themeMoon.current;
    if (!animate || !rail || !sun || !moon || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      stopThemeMotion();
      setTemporaryTheme(!toggleUiTheme());
      return;
    }
    // Motion belongs only to the decorative rail and icons. Foreground and
    // background still switch together, and author artwork is never sampled.
    const railColor = getComputedStyle(rail).backgroundColor;
    const iconFrame = (element: HTMLElement): Keyframe => {
      const style = getComputedStyle(element);
      return { opacity: style.opacity, transform: style.transform };
    };
    const sunFrame = iconFrame(sun), moonFrame = iconFrame(moon);
    stopThemeMotion();
    const saved = toggleUiTheme();
    const target = document.documentElement.dataset.uiTheme === "dark" ? "dark" : "light";
    const options: KeyframeAnimationOptions = { duration: 175, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
    const animations = [
      rail.animate([{ backgroundColor: railColor }, { backgroundColor: getComputedStyle(rail).backgroundColor }], options),
      sun.animate([sunFrame, iconFrame(sun)], options),
      moon.animate([moonFrame, iconFrame(moon)], options),
    ];
    const run: NonNullable<typeof themeMotion.current> = { target, animations };
    themeMotion.current = run;
    animations[0].onfinish = () => { if (themeMotion.current === run) themeMotion.current = null; };
    setTemporaryTheme(!saved);
  }

  useLayoutEffect(() => {
    const panel = toolsPanel.current;
    if (toolsOpen && panel) return retainEntrance(panel);
  }, [toolsOpen, toolsPanel]);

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
            {...tools.button}
            className={styles.toolsToggle}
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
          onClick={event => changeTheme(event.nativeEvent.isTrusted)}
        >
          <span className={styles.themeGlyph} aria-hidden="true" data-ui-theme-glyph="">
            <i ref={themeSun} data-ui-theme-sun=""><Sun size={14} /></i>
            <i ref={themeMoon} data-ui-theme-moon=""><Moon size={14} /></i>
          </span>
          <span data-ui-theme-label="">{dark ? "阳之亮面" : "月之暗面"}</span>
        </button>
        </div>
        {current !== "models" && (
          <div
            {...tools.group}
            className={`${styles.actions} ${motion.expandedPanel}`}
            role="group"
            aria-label="当前页面工具"
          >
            <ChartFontSelect onPreferenceFailure={preferenceFailed} />
            <PngQualitySelect onPreferenceFailure={preferenceFailed} />
            <PngAspectSelect onPreferenceFailure={preferenceFailed} />
            {actions}
          </div>
        )}
      </div>
      {(temporaryTheme || (current !== "models" && temporaryPreferences)) && <small role="status" className={styles.temporaryPreferences}>
        {temporaryTheme ? "外观仅本页有效" : "浏览器无法保存部分偏好，字体和图片设置可能仅本页有效。"}
      </small>}
      {navigationError && <div className={styles.error} id="workspace-navigation-error" role="alert">
        {navigationError}
        <button id="workspace-dismiss-navigation-error" type="button" className={styles.chipBtn}
          onClick={() => setNavigationError("")}>关闭</button>
      </div>}
      <span aria-hidden="true" data-export-exclude="true" className={styles.themeRailAnchor}>
        <span ref={themeRail} data-ui-theme-rail="" className={styles.themeRail} />
      </span>
    </header>
  );
}
