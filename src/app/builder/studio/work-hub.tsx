"use client";

import { workDirectoryConfirmsChart } from "./work-native-chart-canvas-owner";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, X } from "lucide-react";
import { readDocumentJson } from "../../../shared/document-json";
import { object, type WorkSummary } from "../../../shared/work-library";
import { legacyFixtures } from "../../../shared/work-fixtures";
import type { Item, LegacyEntry, LegacyPlan } from "../../../shared/work-items";
import { catalogState, refreshCatalog } from "../joined-catalog";
import { joinedHeaders, matrixHandoffKey, pinWorkCenterView } from "../work-session-headers";
import {centerPrivateMatrixNotice} from "./center-private-matrix-policy";
import { centerIntervalNotice, isCenterIntervalDenied, ordinaryCenterItem, verifyCenterStudioMatrix } from "./center-studio-open";
import { CenterTimelineRequired, isCenterTimelineDenied, verifyCenterTimeline } from "./center-timeline-open";
import { CenterProtectedMatrixRequired, privateOpenChallenge } from "./center-private-open-challenge";
import { verifyCenterLinked, verifyCenterCalibration,verifyCenterPaired,verifyCenterQuarter,verifyCenterRawMetric,verifyCenterBenchmarkEdition,verifyCenterPersonality } from "./center-studio-private-open";
import { CenterGalleryIntervalRequired, isCenterGalleryIntervalDenied, verifyCenterGalleryInterval,verifyCenterGalleryLinked,CenterGalleryLinkedRequired,isCenterGalleryLinkedDenied,verifyCenterGalleryPaired,CenterGalleryPairedRequired,isCenterGalleryPairedDenied } from "./center-gallery-interval-open";
import { useUnsavedWarning } from "../use-unsaved-warning";
import { downloadJson } from "../download-json";
import { ItemListUnavailable, workClient, WorkConflict } from "./work-client";
import { prepareCopyVersion, verifyCopyDirectory, verifyCopyLibrary } from "./work-draft-copy";
import { PackPanel } from "./pack-panel";
import { WorkCenter } from "./work-center";
import { pendingChartCreate } from "./center-chart-copy";
import type { HistoryReceipt } from "./work-history-client";
import { WorkEditor, workTitle } from "./work-editor";
import type { SampleLibrary } from "./sample-library";
import styles from "./work-hub.module.css";

const statusText = { new: "新增", duplicate: "已存在", damaged: "保留原件", conflict: "来源冲突" };
const kinds = { matrix: "矩阵", chart: "图表", asset: "素材" };

// File.text() replaces malformed UTF-8 with U+FFFD. That would make a
// downloaded “original” differ from the input without warning. Keep the BOM
// for exact re-read comparisons; readDocumentJson handles it at parse time.
async function readLegacyText(file: File) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error("迁移包不是有效的 UTF-8。未导入，请保留原件并检查文件编码。");
  }
}

export function WorkHub({ library, close, parent, initial, explicit }: {
  explicit?: boolean;
  library: SampleLibrary; close: (reason?: "dismiss") => void; parent: HTMLElement;
  initial: Awaited<ReturnType<typeof workClient.directory>>;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const canvasOrigin = useRef(library.identity.id).current;
  const [canvasBinding]=useState(()=>pinWorkCenterView(library.identity.id));
  const [location, setLocation] = useState("");
  const [rankings, setRankings] = useState(initial.rankings);
  const abort = useRef<AbortController | null>(null);
  const [progress, report] = useState("");
  const [items, setItems] = useState(initial.items);
  const [batches, setBatches] = useState(initial.batches);
  // A general directory read selects its first active row. That is not proof
  // of an outstanding creation, and it must not open a lookalike on restart.
  // null keeps refresh list-only; a specific unresolved ID still uses exact.
  const [unresolved, setUnresolved] = useState<string | null>(() => {
    if (explicit || !library.identity.id) return "";
    const pending = pendingChartCreate(library.identity.id);
    return pending.intent || pending.issue ? null : "";
  });
  const [active, setActive] = useState(unresolved === "" ? ordinaryCenterItem(initial.current) : null);
  const [copy, setCopy] = useState<{ id: string; status: "unverified" | "offline" | "blocked" | "ready" }>();
  const pendingCopy = !!copy && copy.status !== "ready";
  const locked = copy?.status === "unverified" || copy?.status === "blocked";
  const [batchId, setBatchId] = useState("");
  const [ack, setAck] = useState(false);
  const [source, setSource] = useState(library.identity.id ? "" : "Chromium-A");
  const [input, setInput] = useState<{ name: string; entries: LegacyEntry[]; file?: File; text?: string }>(() =>
    library.identity.id ? { name: "未选择迁移包", entries: [] } : { name: "内置混合样例", entries: legacyFixtures() });
  const [preview, setPreview] = useState<LegacyPlan | null>(null);
  const [feedback, setFeedback] = useState("");
  const [editorDirty, setDirty] = useState(false);
  const [metadataLocked, setMetadataLocked] = useState(false);
  const dirty = editorDirty || metadataLocked;
  const directory = useMemo(() => [...rankings, ...items], [rankings, items]);
  const [busy, setBusy] = useState(false);
  const batch = batches.find(b => b.batchId === batchId) ?? batches[0];

  const sourceId = location ? source.trim() + " @ " + location : source;
  async function sourceData() {
    if (input.file) {
      let text;
      try { text = await readLegacyText(input.file); } catch { /* File on disk has changed. */ }
      if (text !== input.text) {
        setPreview(null);
        throw new Error("原件已变化或无法重读，请重新选择并预览。");
      }
    }
    return { source: sourceId, entries: input.entries };
  }

  const canCommit = preview && preview.rows.some(r => r.status !== "duplicate") && !preview.rows.some(r => r.status === "conflict");
  useUnsavedWarning(dirty || busy);
  useLayoutEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setFeedback("");
    try { setFeedback(await action()); }
    catch (error) {
      if (abort.current?.signal.aborted) {
        setFeedback("已暂停。使用相同来源与原件重新预览即可续传。");
        return;
      }
      if (error instanceof WorkConflict) setPreview(null);
      setFeedback(error instanceof Error ? error.message : String(error));
    } finally { abort.current = null; report(""); setBusy(false); }
  }
  // Lock the editor before the snapshot request. PackPanel owns error reporting,
  // so unlike run() this must reject on failure, not resolve as if imported.
  async function createFromPack(loadSnapshot: () => Promise<string>) {
    if (busy || dirty || pendingCopy) throw new Error("请先处理当前作品。");
    setBusy(true);
    try {
      const text = await loadSnapshot();
      if (library.identity.id) {
        // Receipt verification supplies the exact ranking directory. A second
        // general refresh can fail after success or select an unrelated item.
        await library.importSample(text, true, setRankings);
        return;
      }
      try { await library.importSample(text); }
      catch (error) {
        throw new Error("未能确认导入结果。请先刷新工作库核对，勿重复新建。" + String(error));
      }
      try { await refresh(); }
      catch (error) {
        throw new Error("单榜已导入，但未能刷新工作库。请先刷新核对。" + String(error));
      }
    } finally {
      setBusy(false);
      setFeedback("");
    }
  }
  async function refresh(id = active?.id, ranking?: string, removedBatch?: string) {
    if (library.identity.id) {
      // A passive refresh may not dereference the first work in the directory.
      const result = id ? await workClient.directory(id, "exact") : await workClient.directory(undefined, "list");
      await applyDirectory(result, ranking, removedBatch);
      return;
    }
    if (!id && unresolved !== "") {
      // Refreshing a failed open must not select the first unrelated editor.
      const result = unresolved ? await workClient.directory(unresolved, "exact") :
        await workClient.directory(undefined, "list");
      await applyDirectory({ ...result, current: null }, ranking, removedBatch);
    } else await applyDirectory(await workClient.directory(id), ranking, removedBatch);
  }
  // Private handoff confirmation can complete while a different editor is open.
  // Refresh the summaries only; never adopt a body or replace the active editor.
  async function refreshPrivateHandoff(id: string, stillCurrent: () => boolean) {
    const libraryId = library.identity.id, dialog = modal.current;
    const check = () => stillCurrent() && !!dialog?.open && modal.current === dialog &&
      joinedHeaders()["X-WildBench-Library"] === libraryId;
    if (!check()) return false;
    const result = await workClient.directory(undefined, "list");
    if (!check()) return false;
    const matches = result.items.filter(row => row.id === id && row.kind === "matrix" && !row.trashed);
    if (matches.length !== 1) throw new WorkConflict("交接回执已核，但目录中的目标有变化；请只读刷新核对。");
    setItems(result.items);
    return true;
  }
  async function applyDirectory(result: Awaited<ReturnType<typeof workClient.directory>>, ranking?: string, removedBatch?: string) {
    const current = ordinaryCenterItem(result.current);
    setActive(current);
    if (current) setUnresolved("");
    setBatches(result.batches);
    setItems(result.items);
    setRankings(result.rankings);
    setAck(false);
    setPreview(null);
    await library.refresh(ranking);
    if (library.identity.id) await refreshCatalog(removedBatch && catalogState()?.batch === removedBatch ? "" : undefined);
  }
  async function afterBatch(target: WorkSummary, receipt: HistoryReceipt) {
    if (target.version === receipt.restoredFrom) return afterRecovery(target, receipt);
    // Reopening the center rereads its list, not the underlying editor. An
    // already-listed receipt can still need a fresh head for this board only.
    if (target.kind !== "ranking" || target.id !== receipt.id || target.version < receipt.version ||
        !library.identity.id || joinedHeaders()["X-WildBench-Library"] !== library.identity.id) {
      throw new WorkConflict("请回原工作库核对。");
    }
    if (library.snapshot().id === target.id) await library.refresh(target.id, { ifBehind: receipt.version });
  }
  // Do not route a ranking ID through the matrix directory's normal fallback,
  // or switch the current editor to a different work just to refresh its listing.
  async function afterRecovery(target: WorkSummary, receipt: HistoryReceipt) {
    const { id, kind } = target;
    const verify = () => {
      if (!library.identity.id || joinedHeaders()["X-WildBench-Library"] !== library.identity.id ||
          id !== receipt.id || receipt.version !== target.version + 1) throw new WorkConflict("请回原工作库核对。");
    };
    verify();
    if (kind !== "ranking" && active?.id === id) {
      setActive(null);
      setUnresolved(id);
    }
    const result = await workClient.directory(id, "exact");
    verify();
    // Restoration is not an instruction to open another work. In particular,
    // a peer may have recycled this item after the restore was committed.
    if (kind === "chart" || kind === "asset") {
      setItems(result.items);
      if (kind === "asset") {
        await refreshCatalog();
        verify();
      }
    }
    const list = kind === "ranking" ? result.rankings : result.items;
    const found = list.filter(row => row.id === id);
    if (found.length !== 1 || found[0].kind !== kind || found[0].trashed !== false ||
        !Number.isSafeInteger(found[0].version) || found[0].version < receipt.head) {
      throw new WorkConflict("作品已变化，请刷新。");
    }
    if (kind === "ranking") {
      if (library.snapshot().id === id) await library.refresh(id, { ifBehind: receipt.head });
      verify();
      setRankings(result.rankings);
    } else {
      if (active?.id === id) {
        if (!result.current || result.current.body.kind !== kind || result.current.version !== found[0].version) {
          throw new WorkConflict("作品已变化，请刷新。");
        }
        setActive(result.current);
        setUnresolved("");
      }
      if (kind === "matrix") setItems(result.items);
    }
  }
  async function acceptMatrix(saved: Item, check: () => void) {
    const libraryId = library.identity.id;
    verifyCopyLibrary(libraryId);
    const result = await workClient.directory(saved.id, "exact");
    check();
    verifyCopyDirectory(libraryId, saved, result);
    const { current } = result;
    if (!current || current.body.kind !== "matrix" || current.version !== 1 || saved.version !== 1 ||
        !modal.current?.open) throw new WorkConflict("矩阵已变化，请回原工作库核对。");
    setItems(result.items);
    setActive(current);
    setUnresolved("");
  }

  async function openStudioMatrix(target: WorkSummary, selected: () => boolean) {
    if (busy || dirty || pendingCopy) throw new WorkConflict("请先处理当前作品。");
    const libraryId = library.identity.id;
    const dialog = modal.current;
    const href = window.location.href;
    const stillSelected = () => Boolean(dialog?.open && modal.current === dialog && window.location.href === href && selected());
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
    } catch {
      try {
        if (sessionStorage.getItem(matrixHandoffKey) === ticket) sessionStorage.removeItem(matrixHandoffKey);
      } catch { /* storage is unavailable */ }
      throw new WorkConflict("未能在此标签页打开原值表。请留在原工作库重新选择。");
    }
    return "正在原工作库打开所选 Studio 矩阵。";
  }

  async function openStudioTimeline(target:WorkSummary,selected:()=>boolean,mode:"timeline"|"linked"|"calibration"|"paired"|"quarter"|"raw-metric"|"benchmark-editions"|"personality"="timeline"){
    if(busy||dirty||pendingCopy)throw new WorkConflict("请先处理当前作品。");
    const dialog=modal.current,href=window.location.href,libraryId=library.identity.id;
    const current=()=>Boolean(dialog?.open&&modal.current===dialog&&window.location.href===href&&selected());
    const verify={timeline:verifyCenterTimeline,linked:verifyCenterLinked,calibration:verifyCenterCalibration,paired:verifyCenterPaired,quarter:verifyCenterQuarter,"raw-metric":verifyCenterRawMetric,"benchmark-editions":verifyCenterBenchmarkEdition,personality:verifyCenterPersonality}[mode];
    const verified=await verify(libraryId,target,current);
    if(!current()||joinedHeaders()["X-WildBench-Library"]!==verified.library)throw new WorkConflict("工作库或选择已变化。");
    try {
      window.location.assign(verified.href);
    } catch { throw new WorkConflict("未能打开专用原值表，请留在原库重新选择。"); }
    return "正在原工作库打开所选专用原值表。";
  }

  async function openGalleryInterval(target: WorkSummary, selected: () => boolean,mode:"interval"|"linked"|"paired"="interval") {
    if (busy || dirty || pendingCopy) throw new WorkConflict("请先处理当前作品。");
    const libraryId = library.identity.id;
    const dialog = modal.current;
    const href = window.location.href;
    const stillSelected = () => Boolean(dialog?.open && modal.current === dialog &&
      window.location.href === href && selected());
    const verified = await ({interval:verifyCenterGalleryInterval,linked:verifyCenterGalleryLinked,paired:verifyCenterGalleryPaired}[mode])(libraryId, target, stillSelected);
    if (!stillSelected() || joinedHeaders()["X-WildBench-Library"] !== verified.library) {
      throw new WorkConflict("工作库或选择已变化，未打开受保护图表。");
    }
    try {
      // Hand off only the exact identity, not the source mapping or any draft.
      window.location.assign(verified.href);
    } catch { throw new WorkConflict("未能在此标签页打开受保护图表，请留在原库重新选择。"); }
    return "正在原工作库打开所选受保护图表。";
  }

  async function openItem(target: WorkSummary, failed?: () => void, purpose?: "phone-share") {
    if (busy || dirty || pendingCopy) throw new WorkConflict("请先处理当前作品。");
    const { id, title } = target;
    const locationUrl = window.location.href;
    const openingDialog = modal.current;
    const verifyLibrary = () => {
      if (purpose === "phone-share" && (!openingDialog?.open || modal.current !== openingDialog)) {
        throw new WorkConflict("作品中心已关闭，请重新选择要分享的榜单。");
      }
      if ((joinedHeaders()["X-WildBench-Library"] ?? "") !== library.identity.id) {
        throw new WorkConflict("工作库已切换，请回到原库。");
      }
    };
    if (target.kind !== "ranking") {
      setActive(null);
      setUnresolved(id);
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
        const closingDialog = modal.current;
        const keepDirectory = purpose === "phone-share" && requestedView === "index" && Boolean(openingDialog?.open);
        if (!keepDirectory) close();
        if (purpose === "phone-share") {
          const started = performance.now();
          const hasTime = () => performance.now() - started < 480;
          const revealShare = () => {
            // The Studio can commit after the directory dialog closes. Wait
            // briefly for its exact board and saved view, not the prior DOM.
            const section = parent.querySelector<HTMLElement>("#studio-ranking-image-export");
            const square = section?.querySelector<HTMLButtonElement>("#studio-ranking-export-phone-square");
            const focused = document.activeElement;
            if (!document.hasFocus() || !parent.isConnected || locationUrl !== window.location.href ||
                joinedHeaders()["X-WildBench-Library"] !== library.identity.id) return;
            const activeDialog = document.querySelector("dialog:modal");
            if (keepDirectory) {
              if (!openingDialog?.open || modal.current !== openingDialog || activeDialog !== openingDialog ||
                  (focused !== document.body && focused?.id !== "center-share-ranking")) return;
            } else {
              if (activeDialog) {
                if (activeDialog === closingDialog && hasTime()) requestAnimationFrame(revealShare);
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
        return `未打开「${title}」：${reason}。请重新选择作品。`;
      }
      if (!ordinaryCenterItem(current)) throw new WorkConflict(centerPrivateMatrixNotice);
      const name = workTitle(current);
      await applyDirectory({ ...result, current: null });
      verifyLibrary();
      setActive(current);
      setUnresolved("");
      return "已打开 " + name;
    } catch (error) {
      if (target.kind === "ranking") {
        if (purpose === "phone-share") failed?.();
        throw new WorkConflict(`未打开单榜「${title}」（${id}）。${error instanceof Error ? error.message : String(error)}请在作品中心重新选择。`);
      }
      failed?.();
      if (isCenterIntervalDenied(error)) throw new WorkConflict(centerIntervalNotice);
      if (isCenterGalleryIntervalDenied(error)) throw new CenterGalleryIntervalRequired();
      if (isCenterGalleryLinkedDenied(error)) throw new CenterGalleryLinkedRequired();
      if (isCenterGalleryPairedDenied(error)) throw new CenterGalleryPairedRequired();
      if (isCenterTimelineDenied(error)) throw new CenterTimelineRequired();
      const challenge=privateOpenChallenge(error,target,library.identity.id);
      if(challenge?.kind==="linked"||challenge?.kind==="calibration"||challenge?.kind==="paired"||challenge?.kind==="quarter"||challenge?.kind==="raw-metric"||challenge?.kind==="benchmark-editions"||challenge?.kind==="personality")throw new CenterProtectedMatrixRequired(challenge.kind);
      throw new WorkConflict(`未打开「${title}」：未能核实作品，请刷新后重选。${error instanceof Error ? error.message : String(error)}`);
    }
  }
  function acceptCenterChart(saved: Item, rows: WorkSummary[]) {
    verifyCopyLibrary(library.identity.id);
    setItems(rows);
    setActive(saved);
    setUnresolved("");
  }
  // A newly created asset is not a request to open the first catalog row.
  // Verify the exact active target before changing either editor or selection.
  async function acceptAsset(saved: Item) {
    const libraryId = library.identity.id;
    verifyCopyLibrary(libraryId);
    const result = await workClient.directory(saved.id, "exact");
    verifyCopyLibrary(libraryId);
    if (result.current?.version !== saved.version || result.current.body.kind !== "asset" ||
        result.current.body.document !== saved.body.document || !modal.current?.isConnected) {
      throw new WorkConflict("素材已变化或不在活动目录中。请回原工作库核对。");
    }
    setItems(result.items);
    setActive(result.current);
    setUnresolved("");
  }
  function acceptEdit(saved: Item) {
    setActive(saved);
    setItems(items.map(item => item.id === saved.id ? { ...item, version: saved.version, title: workTitle(saved) } : item));
    setDirty(false);
    return "已保存至 v" + saved.version + "。";
  }
  async function refreshCopy(saved: Item, allowOffline: boolean) {
    const { id } = saved;
    setCopy({ id, status: "blocked" });
    let result: Awaited<ReturnType<typeof workClient.directory>>;
    try {
      verifyCopyLibrary(library.identity.id);
      result = await workClient.directory(id, library.identity.id ? "exact" : undefined);
      verifyCopyDirectory(library.identity.id, saved, result);
    } catch (error) {
      if (allowOffline && error instanceof ItemListUnavailable) {
        verifyCopyLibrary(library.identity.id);
        setCopy({ id, status: "offline" });
        return `已另存副本 ${id}，目录暂不可用。当前编辑的是副本，请稍后刷新。`;
      }
      return `副本 ${id} 已写入，但目录未核实，暂停保存。请核对原库。${String(error)}`;
    }
    setCopy({ id, status: "ready" });
    try {
      await applyDirectory(result);
    } catch (error) {
      return `副本 ${id} 已核实，但其他资料未刷新。${String(error)}`;
    }
    return `已打开副本 ${id} · v${result.current!.version}。`;
  }

  async function copyDraft(source: Item, text: string) {
    if (pendingCopy) throw new WorkConflict("请先核对副本。");
    const id = crypto.randomUUID();
    const commit = prepareCopyVersion(library.identity.id, { id, version: 0, body: { ...source.body, id } }, text);
    let saved: Item;
    try {
      saved = await commit();
    } catch (error) {
      setCopy({ id, status: "unverified" });
      throw new WorkConflict(`未能确认副本 ${id}。请下载未保存稿，核对原库后再操作。${String(error)}`);
    }
    setActive(saved);
    setDirty(false);
    return refreshCopy(saved, true);
  }

  async function read(file: File) {
    setPreview(null);
    // A rejected replacement must never leave the preceding packet eligible.
    setInput({ name: "未选择迁移包", entries: [] });
    setLocation("");
    setSource("");
    if (file.size > 32 * 1024 * 1024) throw new Error("迁移包超过 32 MiB，请分包。");
    const text = await readLegacyText(file);
    const value = readDocumentJson(text);
    if (!object(value) || !Array.isArray(value.entries) || !value.entries.length) throw new Error("请选择包含 entries 的迁移包。");
    const entries = value.entries.map(entry => {
      if (!object(entry) || typeof entry.key !== "string" || typeof entry.raw !== "string") throw new Error("原件需包含 key 和 raw。");
      return { key: entry.key, raw: entry.raw };
    });
    setInput({ name: file.name, entries, file, text });
    if (typeof value.source === "string" && value.source.trim()) setSource(value.source);
    return library.identity.id ? "已读取迁移包。请核对来源后预览。" : "已读取样例包。请核对来源后预览。";
  }
  function dismiss() {
    if (!busy && !dirty) close("dismiss");
    else setFeedback("关闭前请先保存或放弃本次输入。");
  }
  return createPortal(
    <dialog className={styles.dialog} ref={modal} aria-labelledby="work-heading"
      onKeyDownCapture={e => {
        if ((e.repeat || e.nativeEvent.isComposing) && e.key === "Enter" && e.target instanceof HTMLButtonElement) {
          e.preventDefault(); e.stopPropagation();
        }
      }}
      onCancel={e => { e.preventDefault(); dismiss(); }}>
      <header>
        <h2 id="work-heading">{library.identity.id ? library.identity.name + " · 作品中心" : "本机样例工作库"}</h2>
        <button type="button" onClick={() => run(async () => {
          if (active && copy?.id === active.id) return refreshCopy(active, copy.status !== "blocked");
          if (pendingCopy) verifyCopyLibrary(library.identity.id);
          await refresh();
          if (pendingCopy) setCopy(undefined);
          return "已刷新工作库。";
        })}
          id="work-refresh" disabled={dirty || busy}>刷新</button>
        <button type="button" id="work-close" aria-label="关闭工作库" disabled={busy} onClick={dismiss}><X size={16} /></button>
      </header>
      <div className={styles.layout}>
        <section className={styles.main}>
          {pendingCopy ? <p id="work-copy-status" role="status">
            {copy.status === "unverified" ? "副本回执待核对，请下载未保存稿。" :
              copy.status === "blocked" ? "副本已写入，目录待核对，暂停保存。" : "当前编辑副本，目录尚未刷新。"}
            {" "}{copy.id}
          </p> : <WorkCenter acceptCenterChart={acceptCenterChart} key={JSON.stringify([library.identity.id, copy?.id])}
            acceptMatrix={acceptMatrix} acceptRankings={setRankings}
            library={library.identity.id} initialId={copy?.id ?? (library.identity.id ? undefined : initial.current?.id)}
            list={directory} busy={busy} dirty={editorDirty} metadataLocked={metadataLocked}
            changeMetadata={setMetadataLocked} run={run} refresh={refresh} refreshPrivateHandoff={refreshPrivateHandoff} afterRecovery={afterRecovery} afterBatch={afterBatch} openItem={openItem} openStudioMatrix={openStudioMatrix} openGalleryInterval={openGalleryInterval} openGalleryLinked={(row,selected)=>openGalleryInterval(row,selected,"linked")} openGalleryPaired={(row,selected)=>openGalleryInterval(row,selected,"paired")} openStudioTimeline={openStudioTimeline} openStudioLinked={(target,selected)=>openStudioTimeline(target,selected,"linked")} openStudioCalibration={(target,selected)=>openStudioTimeline(target,selected,"calibration")} openStudioPaired={(target,selected)=>openStudioTimeline(target,selected,"paired")} openStudioQuarter={(target,selected)=>openStudioTimeline(target,selected,"quarter")} openStudioRawMetric={(target,selected)=>openStudioTimeline(target,selected,"raw-metric")} openStudioBenchmarkEdition={(target,selected)=>openStudioTimeline(target,selected,"benchmark-editions")} openStudioPersonality={(target,selected)=>openStudioTimeline(target,selected,"personality")} acceptAsset={acceptAsset} />}
          <h3>矩阵、图表与素材</h3>
          {active ? <>
            <select id="work-items" aria-label="工作库作品" disabled={busy || dirty || pendingCopy} value={active.id}
              onChange={e => {
                const id = e.target.value;
                setActive(null);
                void run(async () => {
                  const item = items.find(it => it.id === id)!;
                  try {
                    const next = ordinaryCenterItem(await workClient.read(id));
                    if (!next) throw new WorkConflict(centerPrivateMatrixNotice);
                    await workClient.recent(item);
                    setActive(next);
                  } catch (error) {
                    if (isCenterIntervalDenied(error)) throw new WorkConflict(centerIntervalNotice);
                    if (isCenterGalleryIntervalDenied(error)) throw new CenterGalleryIntervalRequired();
                    if (isCenterGalleryLinkedDenied(error)) throw new CenterGalleryLinkedRequired();
      if (isCenterGalleryPairedDenied(error)) throw new CenterGalleryPairedRequired();
                    throw error;
                  }
                  return "";
                });
              }}>
              {pendingCopy && active.id === copy.id ? <option value={active.id}>
                {kinds[active.body.kind]} · {workTitle(active)} · v{active.version} · {active.id.slice(-6)}（副本 · 目录待核对）
              </option> : items.filter(item => !item.trashed).map(item => <option value={item.id} key={item.id}>
                {item.kind === "ranking" ? "单榜" : kinds[item.kind]} · {item.title} · v{item.version} · {item.id.slice(-6)}
              </option>)}
            </select>
            <WorkEditor key={active.id + ":" + active.version} figureLibrary={library.identity.id} canvasBinding={canvasBinding} canvasDirectoryConfirmed={workDirectoryConfirmsChart(canvasOrigin,library.identity.id,items,active.id,active.version)} item={active} run={run} busy={busy || metadataLocked} dirty={editorDirty} change={setDirty}
              assetLibrary={active.body.kind === "asset" && copy?.id !== active.id ? library.identity.id : ""} acceptEdit={acceptEdit}
              locked={locked} pendingCopy={pendingCopy} copy={text => run(() => copyDraft(active, text))}
              save={text => run(async () => {
                if (locked) throw new WorkConflict("请先核对副本。");
                let saved: Item;
                if (copy?.id === active.id) {
                  const commit = prepareCopyVersion(library.identity.id, active, text);
                  try {
                    saved = await commit();
                  } catch (error) {
                    setCopy({ id: active.id, status: "blocked" });
                    throw new WorkConflict(`未能确认副本修改，请先下载待稿，核对工作库。${String(error)}`);
                  }
                } else saved = await workClient.save(active, text);
                return acceptEdit(saved);
              })} />
          </> : unresolved !== "" ? <p id="work-open-empty">当前未打开作品。请在作品中心选择作品，再点「打开」。</p>
            : <p>选择迁移包，预览并确认迁入后，即可编辑作品。</p>}
        </section>
        <div className={styles.side}>
          <fieldset disabled={busy || dirty || pendingCopy} className={styles.fields}>
            <h3>迁入旧版作品</h3>
            <p>每个浏览器配置使用不同来源名。只读取选中的迁移包，不扫描本站数据。</p>
            <label>来源标识<input id="legacy-source" maxLength={120} value={source}
              onChange={e => { setSource(e.target.value); setPreview(null); }} /></label>
            <label>来源地址<select id="legacy-origin" value={location} onChange={e => {
              setLocation(e.target.value); setPreview(null);
            }}>
              <option value="">已在标识中注明</option>
              {["localhost", "127.0.0.1"].flatMap(host => [3000, 31111].map(port => {
                const name = "http://" + host + ":" + port;
                return <option key={name}>{name}</option>;
              }))}
            </select></label>
            <span>{input.name} · {input.entries.length} 份原件 · {input.file?.size ??
              new Blob(input.entries.map(entry => entry.raw)).size} B</span>
            <p>请先在旧窗口保存或下载内存中的输入。预览只暂存分块，确认时重新核对文件。</p>
            <div className={styles.inline}>
              <label className={styles.upload}>选择迁移包<input type="file" hidden id="legacy-file" accept=".json" onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void run(() => read(file));
              }} /></label>
              <button type="button" onClick={() => {
                setInput({ name: "内置混合样例", entries: legacyFixtures() }); setSource("Chromium-A"); setLocation(""); setPreview(null); setFeedback("");
              }}>使用内置样例</button>
            </div>
            <div className={styles.inline}>
              <button type="button" id="legacy-preview" disabled={!source.trim() || !input.entries.length} onClick={() => run(async () => {
                setPreview(null);
                abort.current = new AbortController();
                const plan = await workClient.preview(await sourceData(), { signal: abort.current.signal, report });
                abort.current.signal.throwIfAborted();
                setPreview(plan);
                return "预览完成，未写入工作库。";
              })}>预览</button>
              <button type="button" id="legacy-commit" disabled={!canCommit} onClick={() => run(async () => {
                const result = await workClient.commit(await sourceData(), preview!.planId);
                setBatchId(result.batchId);
                await refresh();
                return result.rolledBack ? "此批已回退，请重新预览。" : library.identity.id ? "迁入成功。单榜、矩阵和图表按作品选择；模型卡库刷新后可在来源列表选择对应迁移批次。" : "已迁入样例。单榜可在工作台左上角切换。";
              })}>确认迁入</button>
            </div>
            {preview && <p>{sourceId} · {preview.rows.length} 项 · 重名会分开保存</p>}
            {preview && <ul id="legacy-plan">{preview.rows.map(row => <li key={row.key} data-status={row.status}>
              <strong>{statusText[row.status]}</strong> {row.title} {row.sameTitle && "（重名）"} {row.key} · {row.bytes} B
              {row.reason && <p>{row.reason}</p>}
            </li>)}</ul>}
          </fieldset>
          {batch && <fieldset disabled={busy || dirty || pendingCopy} className={styles.fields}>
            <h3>迁移记录</h3>
            <select aria-label="迁移批次" id="legacy-batch" value={batch.batchId} onChange={e => { setBatchId(e.target.value); setAck(false); }}>
              {batches.map(b => <option key={b.batchId} value={b.batchId}>{b.source} · {b.createdAt.slice(0, 19)} UTC {b.rolledBack ? "已回退" : ""}</option>)}
            </select>
            <button type="button" id="legacy-raw" onClick={() => run(async () => {
              downloadJson(JSON.stringify(await workClient.raw(batch.batchId), null, 2), "raw-" + batch.batchId + ".json");
              return "已下载批次原文。";
            })}><Download size={15} /> 下载原件</button>
            {batch.rows.filter(row => row.status === "damaged").map(row => <button key={row.key} type="button" onClick={() => run(async () => {
              const entry = (await workClient.raw(batch.batchId)).records.find(r => r.key === row.key);
              if (!entry) throw new Error("未找到对应原件。");
              downloadJson(JSON.stringify(entry.raw), "damaged-string.json");
              return "已下载损坏原件的 JSON 字符串，解码一次可还原原文。";
            })}>单独下载坏件 · {row.key}</button>)}
            {!batch.rolledBack && <>
              <label><input type="checkbox" id="rollback-ack" checked={ack} onChange={e => setAck(e.target.checked)} /> 仅撤回此批新增作品，保留原件</label>
              <button type="button" id="legacy-rollback" disabled={!ack} onClick={() => run(async () => {
                await workClient.rollback(batch.batchId);
                await refresh(undefined, undefined, batch.batchId);
                return "已回退此批，原件仍可下载。";
              })}>回退此批</button>
            </>}
          </fieldset>}
          <PackPanel disabled={dirty || busy || pendingCopy} onImport={createFromPack} />
        </div>
      </div>
      <footer id="work-feedback" role="status">{busy ? progress ?
        <span>{progress} <button type="button" id="legacy-pause" onClick={() => abort.current?.abort()}>暂停</button></span>
        : "处理中…" : metadataLocked ? "请先保存或取消收藏与标签编辑。" : feedback || (dirty ? "本次输入尚未保存。" : library.identity.id ? "当前工作库：" + library.identity.name : "仅用于隔离样例。")}</footer>
    </dialog>, parent,
  );
}
