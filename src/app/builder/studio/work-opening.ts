import { useLayoutEffect, type RefObject } from "react";
import type { WorkSummary } from "../../../shared/work-library";
import { refreshCatalog } from "../joined-catalog";
import { joinedHeaders, matrixHandoffKey } from "../work-session-headers";
import { centerPrivateMatrixNotice } from "./center-private-matrix-policy";
import { centerIntervalNotice, isCenterIntervalDenied, ordinaryCenterItem, verifyCenterStudioMatrix } from "./center-studio-open";
import {
  centerPrivateActions, matrixOpenRequirement, matchesPrivateOpenChallenge, privateOpenChallenge,
  type CenterPrivateOpenChallenge,
} from "./center-private-open-challenge";
import {
  CenterGalleryIntervalRequired, CenterGalleryLinkedRequired, CenterGalleryPairedRequired,
  isCenterGalleryIntervalDenied, isCenterGalleryLinkedDenied, isCenterGalleryPairedDenied,
} from "./center-gallery-interval-open";
import type { SampleLibrary } from "./sample-library";
import { workClient, WorkConflict, WorkTrashed } from "./work-client";
import { workTitle } from "./work-editor";
import type { useWorkDirectory } from "./use-work-directory";

type Context = {
  library: SampleLibrary;
  view: ReturnType<typeof useWorkDirectory>;
  modal: RefObject<HTMLDialogElement | null>;
  parent: HTMLElement;
  close: () => void;
  blocked: boolean;
  setFeedback: (message: string) => void;
};

export function useWorkOpening({ library, view, modal, parent, close, blocked, setFeedback }: Context) {
  const { setActive, defer, applyDirectory, setItems, checkVisit, canvasBinding } = view;
  const libraryId = library.identity.id;

  useLayoutEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, [modal]);

  function trackSelection(selected: () => boolean) {
    if (blocked) throw new WorkConflict("请先处理当前作品。");
    const dialog = modal.current;
    const href = window.location.href;
    return () => !!dialog?.open && modal.current === dialog && window.location.href === href && canvasBinding() && selected();
  }

  async function openStudioMatrix(target: WorkSummary, selected: () => boolean) {
    const stillSelected = trackSelection(selected);
    const verified = await verifyCenterStudioMatrix(libraryId, target, stillSelected);
    if (!stillSelected() || joinedHeaders()["X-WildBench-Library"] !== verified.library) {
      throw new WorkConflict("工作库或选择已变化，未打开 Studio。");
    }
    const ticket = JSON.stringify([verified.library, verified.id]);
    try {
      sessionStorage.setItem(matrixHandoffKey, ticket);
      // Reload to consume the existing same-tab handoff, without adopting its body in the work center.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/builder/studio?open=" + encodeURIComponent(verified.id));
    } catch (cause) {
      try {
        if (sessionStorage.getItem(matrixHandoffKey) === ticket) sessionStorage.removeItem(matrixHandoffKey);
      } catch (cleanup) {
        throw new WorkConflict("无法打开原值表，也无法撤销会话交接。请关闭此标签页并检查浏览器存储权限。",
          { cause: new AggregateError([cause, cleanup]) });
      }
      throw new WorkConflict("未能在此标签页打开原值表。请留在原工作库重新选择。", { cause });
    }
    return "正在原工作库打开所选 Studio 矩阵。";
  }

  async function openProtected(challenge: CenterPrivateOpenChallenge, target: WorkSummary, selected: () => boolean) {
    const current = trackSelection(selected);
    if (!current() || !matchesPrivateOpenChallenge(challenge, target, libraryId, false, challenge.kind)) {
      throw new WorkConflict("工作库或选择已变化，请重新选择作品。");
    }
    const verified = await centerPrivateActions[challenge.kind].verify(libraryId, target, current);
    if (!current() || verified.library !== libraryId || verified.id !== target.id || verified.version !== target.version) {
      throw new WorkConflict("工作库或作品版本已变化，未打开受保护作品。");
    }
    try {
      // Only the verified identity goes into the destination URL.
      window.location.assign(verified.href);
    } catch (cause) {
      throw new WorkConflict("未能打开受保护作品，请留在原工作库重新选择。", { cause });
    }
    return target.kind === "chart" ? "正在原工作库打开所选受保护图表。" : "正在原工作库打开所选专用原值表。";
  }

  function revealPhoneShare(current: ReturnType<SampleLibrary["snapshot"]>, openingDialog: HTMLDialogElement | null,
    locationUrl: string, keepDirectory: boolean) {
    const { id } = current;
    const requestedView = current.body.dataset.studioPreview?.view ?? "index";
    const started = performance.now();
    const hasTime = () => performance.now() - started < 480;
    const revealShare = () => {
      // The Studio can commit after the directory dialog closes. Wait
      // briefly for its exact board and saved view, not the prior DOM.
      const section = parent.querySelector<HTMLElement>("#studio-ranking-image-export");
      const square = section?.querySelector<HTMLButtonElement>("#studio-ranking-export-phone-square");
      const focused = document.activeElement;
      if (!document.hasFocus() || !parent.isConnected || locationUrl !== window.location.href ||
          !canvasBinding()) return;
      const activeDialog = document.querySelector("dialog:modal");
      if (keepDirectory) {
        if (!openingDialog?.open || modal.current !== openingDialog || activeDialog !== openingDialog ||
            (focused !== document.body && focused?.id !== "center-share-ranking")) return;
      } else {
        if (activeDialog) {
          if (activeDialog === openingDialog && hasTime()) requestAnimationFrame(revealShare);
          return;
        }
        if (focused !== document.body && focused?.id !== "sample-library" && focused !== section && focused !== square) return;
      }
      const latest = library.snapshot();
      if (latest.id !== id || latest.body.id !== id || latest.version !== current.version) return;
      if (!section || section.dataset.shareBoard !== id || section.dataset.shareView !== requestedView) {
        if (hasTime()) requestAnimationFrame(revealShare);
        return;
      }
      const ready = square && !square.disabled && square.getClientRects().length ? square : null;
      if (keepDirectory && openingDialog) {
        const action = openingDialog.querySelector<HTMLButtonElement>("#center-share-ranking:enabled");
        if (!ready || !action) {
          if (hasTime()) requestAnimationFrame(revealShare);
          else setFeedback("这份榜暂时没有可预览的方形分页。请核对当前选择。");
          return;
        }
        action.focus({ preventScroll: true });
        ready.dispatchEvent(new CustomEvent("wildbench-phone-review", { bubbles: true,
          detail: { origin: openingDialog, boardId: id, library: library.identity.id, version: current.version } }));
        return;
      }
      section.focus();
    };
    requestAnimationFrame(revealShare);
  }

  async function openItem(target: WorkSummary, failed?: () => void, purpose?: "phone-share") {
    if (blocked) throw new WorkConflict("请先处理当前作品。");
    const { id, title } = target;
    const locationUrl = window.location.href;
    const openingDialog = modal.current;
    const verifyLibrary = () => {
      if (purpose === "phone-share" && (!openingDialog?.open || modal.current !== openingDialog)) {
        throw new WorkConflict("作品中心已关闭，请重新选择要分享的榜单。");
      }
      checkVisit();
    };
    if (target.kind !== "ranking") {
      defer(id);
    }
    try {
      verifyLibrary();
      await workClient.recent(target);
      verifyLibrary();
      if (target.kind === "ranking") {
        // Finish auxiliary reads before publishing a new selection. A recent
        // receipt only acknowledges the visit; the target may now be gone.
        if (library.identity.id) await refreshCatalog();
        verifyLibrary();
        const state = await library.refresh(id, "exact");
        verifyLibrary();
        const current = library.snapshot();
        if (state.activeId !== id || current.id !== id || current.body.id !== id) {
          throw new WorkConflict("打开的单榜标识不一致。");
        }
        const requestedView = current.body.dataset.studioPreview?.view ?? "index";
        const keepDirectory = purpose === "phone-share" && requestedView === "index" && Boolean(openingDialog?.open);
        if (!keepDirectory) close();
        if (purpose === "phone-share") revealPhoneShare(current, openingDialog, locationUrl, keepDirectory);
        return "已打开 " + current.body.dataset.title;
      }
      const result = await workClient.directory(id, "exact");
      verifyLibrary();
      const { current } = result;
      const row = result.items.find(item => item.id === id);
      if (!current || current.body.kind !== target.kind || current.version < target.version) {
        setItems(result.items);
        failed?.();
        const reason = !row ? "不在活动目录中" : row.trashed ? "已移入回收站" : "版本或标识未能核实";
        return `未打开「${title}」，${reason}。请重新选择作品。`;
      }
      if (!ordinaryCenterItem(current)) throw new WorkConflict(centerPrivateMatrixNotice);
      const name = workTitle(current);
      await applyDirectory({ ...result, current: null });
      verifyLibrary();
      setActive(current);
      return "已打开 " + name;
    } catch (error) {
      if (error instanceof WorkTrashed) {
        failed?.();
        return `未打开「${title}」。${error.message}`;
      }
      if (target.kind === "ranking") {
        if (purpose === "phone-share") failed?.();
        throw new WorkConflict(`未打开单榜「${title}」（${id}）。${error instanceof Error ? error.message : String(error)}请在作品中心重新选择。`);
      }
      failed?.();
      if (isCenterIntervalDenied(error)) throw new WorkConflict(centerIntervalNotice);
      if (isCenterGalleryIntervalDenied(error)) throw new CenterGalleryIntervalRequired();
      if (isCenterGalleryLinkedDenied(error)) throw new CenterGalleryLinkedRequired();
      if (isCenterGalleryPairedDenied(error)) throw new CenterGalleryPairedRequired();
      const challenge = privateOpenChallenge(error, target, library.identity.id);
      const required = challenge && matrixOpenRequirement(challenge);
      if (required) throw required;
      throw new WorkConflict(`未打开「${title}」，未能核实作品，请刷新后重选。${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { openStudioMatrix, openProtected, openItem };
}
