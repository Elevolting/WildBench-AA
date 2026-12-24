"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { Item } from "../../../shared/work-items";
import { useUnsavedWarning } from "../use-unsaved-warning";
import { MigrationPanel } from "./migration-panel";
import { PackPanel } from "./pack-panel";
import type { SampleLibrary } from "./sample-library";
import { useWorkDirectory, type WorkDirectory } from "./use-work-directory";
import { WorkCenter } from "./work-center";
import { ItemListUnavailable, workClient, WorkConflict } from "./work-client";
import { prepareCopyVersion, verifyCopyDirectory } from "./work-draft-copy";
import { WorkEditor, workTitle } from "./work-editor";
import { workDirectoryConfirmsChart } from "./work-native-chart-canvas-owner";
import { useWorkOpening } from "./work-opening";
import styles from "./work-hub.module.css";

const kinds = { matrix: "矩阵", chart: "图表", asset: "素材" };

export function WorkHub({ library, close, parent, initial, explicit }: {
  explicit?: boolean;
  library: SampleLibrary; close: (reason?: "dismiss") => void; parent: HTMLElement;
  initial: WorkDirectory;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [canvasOrigin] = useState(library.identity.id);
  const [copy, setCopy] = useState<{ id: string; status: "unverified" | "offline" | "blocked" | "ready" }>();
  const pendingCopy = !!copy && copy.status !== "ready";
  const locked = copy?.status === "unverified" || copy?.status === "blocked";
  const [feedback, setFeedback] = useState("");
  const [editorDirty, setDirty] = useState(false);
  const [metadataLocked, setMetadataLocked] = useState(false);
  const dirty = editorDirty || metadataLocked;
  const [busy, setBusy] = useState(false);
  const view = useWorkDirectory({ library, modal, initial, explicit });
  const { canvasBinding, checkVisit, active, unresolved, items, setRankings, directory, migration, refresh, applyDirectory,
    refreshPrivateHandoff, afterBatch, afterRecovery, acceptCenterChart, acceptMatrix, acceptAsset, setActive } = view;
  const blocked = busy || dirty || pendingCopy;
  const { openItem, openStudioMatrix, openProtected } = useWorkOpening({ library, view, modal, parent, close, blocked, setFeedback });

  useUnsavedWarning(dirty || busy);
  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setFeedback("");
    try {
      checkVisit();
      const result = await action();
      checkVisit();
      setFeedback(result);
    } catch (error) {
      if (error instanceof WorkConflict) migration.clear();
      setFeedback(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  }
  // Lock the editor before the snapshot request. PackPanel owns error reporting,
  // so unlike run() this must reject on failure, not resolve as if imported.
  async function createFromPack(loadSnapshot: () => Promise<string>) {
    if (blocked) throw new Error("请先处理当前作品。");
    setBusy(true);
    try {
      checkVisit();
      const text = await loadSnapshot();
      checkVisit();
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

  function acceptEdit(saved: Item) {
    const result = view.acceptEdit(saved);
    setDirty(false);
    return result;
  }

  async function refreshCopy(saved: Item, allowOffline: boolean) {
    const { id } = saved;
    setCopy({ id, status: "blocked" });
    let result: WorkDirectory;
    try {
      checkVisit();
      result = await workClient.directory(id, library.identity.id ? "exact" : undefined);
      checkVisit();
      verifyCopyDirectory(library.identity.id, saved, result);
    } catch (error) {
      if (allowOffline && error instanceof ItemListUnavailable) {
        checkVisit();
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

  function dismiss() {
    if (!busy && !dirty) close("dismiss");
    else setFeedback("关闭前请先保存或放弃本次输入。");
  }
  return createPortal(
    <dialog id="work-hub" className={styles.dialog} ref={modal} aria-labelledby="work-heading"
      onKeyDownCapture={e => {
        if ((e.repeat || e.nativeEvent.isComposing || e.keyCode === 229) && e.key === "Enter" && e.target instanceof HTMLButtonElement) {
          e.preventDefault(); e.stopPropagation();
        }
      }}
      onCancel={e => { e.preventDefault(); dismiss(); }}>
      <header>
        <h2 id="work-heading">{library.identity.id ? <><span className={styles.libraryName}>{library.identity.name} · </span>作品中心</> : "本机样例工作库"}</h2>
        <button type="button" onClick={() => run(async () => {
          if (active && copy?.id === active.id) return refreshCopy(active, copy.status !== "blocked");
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
            changeMetadata={setMetadataLocked} run={run} refresh={refresh} refreshPrivateHandoff={refreshPrivateHandoff}
            afterRecovery={afterRecovery} afterBatch={afterBatch} openItem={openItem} openStudioMatrix={openStudioMatrix}
            openProtected={openProtected} acceptAsset={acceptAsset} />}
          <h3>矩阵、图表与素材</h3>
          {active ? <>
            <select id="work-items" aria-label="工作库作品" disabled={blocked} value={active.id}
              onChange={event => {
                const target = items.find(item => item.id === event.currentTarget.value && !item.trashed);
                void run(() => {
                  if (!target) throw new WorkConflict("作品已离开活动目录，请刷新。");
                  return openItem(target);
                });
              }}>
              {pendingCopy && active.id === copy.id ? <option value={active.id}>
                {kinds[active.body.kind]} · {workTitle(active)} · v{active.version} · {active.id.slice(-6)}（副本 · 目录待核对）
              </option> : items.filter(item => !item.trashed).map(item => <option value={item.id} key={item.id}>
                {item.kind === "ranking" ? "单榜" : kinds[item.kind]} · {item.title} · v{item.version} · {item.id.slice(-6)}
              </option>)}
            </select>
            <WorkEditor key={active.id + ":" + active.version} figureLibrary={library.identity.id} canvasBinding={canvasBinding} canvasDirectoryConfirmed={workDirectoryConfirmsChart(canvasOrigin, library.identity.id, items, active.id, active.version)} item={active} run={run} busy={busy || metadataLocked} dirty={editorDirty} change={setDirty}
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
          </> : unresolved ? <p id="work-open-empty">当前未打开作品。请在作品中心选择作品，再点「打开」。</p>
            : <p>选择迁移包，预览并确认迁入后，即可编辑作品。</p>}
        </section>
        <div className={styles.side}>
          <MigrationPanel disabled={blocked} review={migration} libraryId={library.identity.id}
            run={run} checkVisit={checkVisit} refresh={removed => refresh(undefined, undefined, removed)} />
          <PackPanel disabled={blocked} onImport={createFromPack} />
        </div>
      </div>
      <footer><div id="work-feedback" role="status">{busy ? migration.progress ?
        <span>{migration.progress} <button type="button" id="legacy-pause" onClick={migration.pause}>暂停</button></span>
        : "处理中…" : metadataLocked ? "请先保存或取消收藏与标签编辑。" : feedback || (dirty ? "本次输入尚未保存。" : library.identity.id ? "当前工作库为 " + library.identity.name : "仅用于隔离样例。")}</div></footer>
    </dialog>, parent,
  );
}
