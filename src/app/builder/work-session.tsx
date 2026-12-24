"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Database } from "lucide-react";
import { apiPrefix } from "../../shared/import-api";
import { sampleHeaders, validId, workRoute } from "../../shared/work-library";
import type { SampleLibrary } from "./studio/sample-library";
import { ordinaryStudioRequested } from "./studio/studio-timeline-open-link";
import { bindLibrary, matrixHandoffKey, matrixSelectionKey, type LibraryIdentity } from "./work-session-headers";
import { hasUnsavedChanges } from "./use-unsaved-warning";
import { openCatalog, closeCatalog } from "./joined-catalog";
import ui from "./work-session.module.css";
import styles from "./builder.module.css";

const key = "wildbench.joined-library.v1";
interface Session {
  library?: SampleLibrary;
  connect: (choice?: LibraryIdentity) => Promise<void>;
}
const SessionContext = createContext<Session | null>(null);
export function useJoinedLibrary() { return useContext(SessionContext)?.library; }

async function identify(): Promise<LibraryIdentity> {
  const response = await fetch(apiPrefix + workRoute + "/internal/identity", {
    headers: sampleHeaders, cache: "no-store", signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new Error("此本机服务没有启用工作库。请先启动已配置工作库的本机服务。");
  const info = await response.json();
  if (!validId(info.id) || typeof info.name !== "string" || !info.name) throw new Error("无法核对工作库身份。");
  return { id: info.id, name: info.name };
}

function safeChange() {
  if (hasUnsavedChanges()) throw new Error("请先保存或处理未保存的输入，再切换工作库。");
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function load(identity: LibraryIdentity, ranking?: string, explicit = false) {
  const found = await identify();
  if (identity.id !== found.id) throw new Error("服务指向另一工作库，已停止连接。请检查目录或返回浏览器模式后重新选择。");
  const [{ SampleLibrary }, { currentExample: example }] = await Promise.all([import("./studio/sample-library"), import("../../shared/catalog/ranking-snapshot-data")]);
  bindLibrary(found.id);
  try {
    const library = await SampleLibrary.join(example, ranking, found, explicit);
    await openCatalog(found.id);
    return library;
  } catch (error) {
    bindLibrary();
    closeCatalog();
    throw error;
  }
}

export function WorkSession({ children }: { children: ReactNode }) {
  const [state, change] = useState<{ library?: SampleLibrary; loading?: boolean; verifying?: boolean; error?: string }>({ loading: true });
  const restoring = useRef(false);
  useEffect(() => {
    if (restoring.current) return;
    restoring.current = true;
    const restore = async () => {
      // Never infer membership from the server. A fresh tab makes no library request.
      const legacy = new URLSearchParams(window.location.search).get("work") === "sample";
      let raw: string | null = null;
      if (!legacy) try { raw = sessionStorage.getItem(key); } catch { /* browser-only, no opt-in possible */ }
      if (!raw) return change({});
      const previous = JSON.parse(raw);
      change({ loading: true, verifying: true });
      const url = new URL(window.location.href);
      const requested = ordinaryStudioRequested(url);
      // A link cannot silently direct an already joined tab to another work.
      // Only the explicit, same-tab Gallery handoff may authorize an exact open.
      let ticket: string | null = null;
      if (requested && validId(requested)) try { ticket = sessionStorage.getItem(matrixHandoffKey); } catch { /* keep normal restore */ }
      if (!requested || !ticket || ticket !== JSON.stringify([previous.id, requested])) {
        change({ library: await load(previous, previous.ranking) });
        return;
      }
      sessionStorage.removeItem(matrixHandoffKey);
      const library = await load(previous, requested, true);
      if (library.startup?.current?.body.kind !== "matrix") throw new Error("未能核实图库副本，请回原工作库查找。");
      url.searchParams.delete("open");
      window.history.replaceState(window.history.state, "", url);
      change({ library });
    };
    void restore().catch(error => change({ error: describe(error) }));
  }, []);
  useEffect(() => {
    const library = state.library;
    if (!library) return;
    return library.subscribe(() => {
      try { sessionStorage.setItem(key, JSON.stringify({ ...library.identity, ranking: library.snapshot().id })); }
      catch { /* the server holds the work; retaining a tab selection is optional */ }
    });
  }, [state.library]);

  async function connect(choice?: LibraryIdentity) {
    safeChange();
    if (!choice) {
      sessionStorage.removeItem(key);
      closeCatalog();
      bindLibrary();
      change({});
      return;
    }
    // The modal prevents inputs from changing while the selected library is loading.
    sessionStorage.getItem(key);
    // A portable copy may designate a work, never a library. Resolve it only
    // after the user explicitly confirms this service's identity.
    const url = new URL(window.location.href);
    const requested = ordinaryStudioRequested(url);
    if (requested !== null && !validId(requested)) throw new Error("无效的作品 ID。请核对启动链接。");
    const library = await load(choice, requested ?? undefined, Boolean(requested));
    try {
      const initial = library.startup?.current;
      if (initial?.body.kind === "matrix") sessionStorage.setItem(matrixSelectionKey(choice.id), initial.id);
      sessionStorage.setItem(key, JSON.stringify({ ...choice, ranking: library.snapshot().id }));
      if (requested) {
        url.searchParams.delete("open");
        window.history.replaceState(window.history.state, "", url);
      }
      change({ library });
    } catch (error) { closeCatalog(); bindLibrary(); throw error; }
  }

  if (state.loading) return <div role="status" aria-label="正在核对储存位置">
    {state.verifying && <span id="workspace-opening" className={ui.startupMessage}>正在核对工作库…</span>}
  </div>;
  if (state.error) return <section className={ui.guard}>
    <p role="alert">{state.error}</p>
    <button type="button" id="work-forget" onClick={() => void connect()}>返回浏览器模式</button>
    <button type="button" onClick={() => location.reload()}>重新连接</button>
  </section>;
  return <SessionContext.Provider key={state.library?.identity.id ?? "browser"} value={{ library: state.library, connect }}>
    {children}
  </SessionContext.Provider>;
}

function Connected({ library, open, showVersion }: { library: SampleLibrary; open: () => void; showVersion: boolean }) {
  const snapshot = useSyncExternalStore(library.subscribe, () => library.snapshot(), () => library.snapshot());
  const label = library.identity.name + (showVersion ? " · v" + snapshot.version : "");
  return <button type="button" className={ui.pill} title={"工作库：" + label} aria-label={"当前工作库：" + label}
    id="work-session" aria-haspopup="dialog" aria-controls="work-selector-dialog" data-library-id={library.identity.id} data-work-id={showVersion ? snapshot.id : undefined} data-version={showVersion ? snapshot.version : undefined}
    onClick={open}><Database size={16} /><span>{label}</span></button>;
}

export function WorkSelector({ showVersion }: { showVersion: boolean }) {
  const session = useContext(SessionContext);
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<LibraryIdentity>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const library = session?.library;
  if (!session) return null;
  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await job(); }
    catch (error) { setError(describe(error)); }
    finally { setBusy(false); }
  }
  function open() {
    dialog.current?.showModal();
    setChoice(library?.identity);
    void run(async () => {
      safeChange();
      if (!library) setChoice(await identify());
    });
  }
  return <>
    {library ? <Connected library={library} open={open} showVersion={showVersion} /> :
      <button className={ui.pill} type="button" aria-label="选择本机工作库" title="选择本机工作库" id="work-connect" aria-haspopup="dialog" aria-controls="work-selector-dialog"
        onClick={open}><Database size={16} /><span>选择工作库</span></button>}
    <dialog id="work-selector-dialog" ref={dialog} className={ui.dialog} aria-labelledby="work-selector-title"
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <h2 id="work-selector-title">{library ? "当前工作库" : "选择本机工作库"}</h2>
      {choice && <p id="work-identity" data-library-id={choice.id}><strong>{choice.name}</strong><br />库 ID：{choice.id}</p>}
      {busy && <p role="status">正在核对工作库…</p>}
      {error ? <p role="alert">{error}</p> : <p>{library ?
        "当前标签页的四个入口使用同一工作库。退出不会删除库中作品。" :
        "仅此标签页加入，四个入口共用。没有单榜时会建立一份内置示例，不会自动导入浏览器旧作。"}</p>}
      <div className={ui.options}>
        <button type="button" className={styles.chipBtn} disabled={busy} onClick={() => dialog.current?.close()}>取消</button>
        {choice && !error && <button type="button" className={styles.presetApplyBtn} id={library ? "work-leave" : "work-join"} disabled={busy}
          onClick={() => void run(() => session.connect(library ? undefined : choice))}>
          {library ? "返回浏览器模式" : "加入此工作库"}
        </button>}
      </div>
    </dialog>
  </>;
}
