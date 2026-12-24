import dynamic from "next/dynamic";
import { workClient } from "./work-client";
import { verifyCopyLibrary } from "./work-draft-copy";
import { pendingChartCreate } from "./center-chart-copy";
import { useCallback, useRef, useState } from "react";
import { useUnsavedWarning } from "../use-unsaved-warning";
import { downloadJson } from "../download-json";
import type { SampleLibrary } from "./sample-library";

const WorkHub = dynamic(() => import("./work-hub").then(mod => mod.WorkHub), { ssr: false });

type HubOpener = { button: HTMLButtonElement; href: string; libraryId?: string };

export function SampleActions({ library, blocked, onError, notify }: {
  library: SampleLibrary; blocked: boolean; onError: (message: string) => void; notify: (message: string) => void;
}) {
  const [hub, setHub] = useState<{
    parent: HTMLElement; explicit?: boolean; initial: Awaited<ReturnType<typeof workClient.directory>>; opener?: HubOpener;
  } | null>(null);
  // During render the join screen's main can still be in the document. Anchor
  // the startup portal only after the Studio button itself has been attached.
  const onMount = useCallback((button: HTMLButtonElement | null) => {
    const parent = button?.closest("main");
    if (parent && library.startup && (!library.identity.id || library.startup.current?.body.kind !== "matrix")) {
      setHub({ parent, initial: library.startup, explicit: true });
    }
  }, [library]);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  useUnsavedWarning(busy);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    onError("");
    try { await work(); }
    catch (issue) { onError(issue instanceof Error ? issue.message : String(issue)); }
    finally { setBusy(false); }
  }
  function closeHub(reason?: "dismiss") {
    const closed = hub;
    setHub(null);
    if (reason !== "dismiss" || !closed?.opener) return;
    const { button, href, libraryId } = closed.opener;
    // The opener was temporarily disabled while the directory loaded. Native
    // dialog restoration may therefore remember BODY rather than that button.
    requestAnimationFrame(() => {
      if (!document.hasFocus() || document.activeElement !== document.body || document.querySelector("dialog:modal") ||
          location.href !== href || !closed.parent.isConnected || !closed.parent.contains(button) ||
          button.disabled || button.closest("[inert]") || !button.getClientRects().length ||
          (libraryId && document.getElementById("work-session")?.dataset.libraryId !== libraryId)) return;
      button.focus({ preventScroll: true });
    });
  }
  return <>
    <button type="button" id="sample-library" aria-haspopup="dialog" aria-expanded={Boolean(hub)} ref={onMount} disabled={busy || blocked} onClick={event => {
      const button = event.currentTarget;
      const parent = button.closest("main");
      const opener = { button, href: location.href, libraryId: library.identity.id };
      if (parent) void run(async () => {
        const id = library.identity.id;
        if (id) verifyCopyLibrary(id);
        const pending = pendingChartCreate(id);
        const initial = await workClient.directory(undefined, id || pending.intent || pending.issue ? "list" : undefined);
        if (id) verifyCopyLibrary(id);
        if (parent.isConnected) setHub({ parent, initial, opener });
      });
    }}>{library.identity.id ? "作品中心 / 迁移" : "工作库"}</button>
    {hub && <WorkHub {...hub} library={library} close={closeHub} />}
    <button type="button" id="sample-refresh" disabled={busy || blocked} onClick={() => run(async () => {
      if (library.identity.id) {
        // A refresh is not a selection. A draft may start while the directory is in flight.
        const { id } = library.snapshot();
        try { await library.refresh(id, "exact"); }
        catch (issue) {
          const reason = issue instanceof Error ? issue.message : String(issue);
          throw new Error(`未刷新单榜（${id}）：${reason}仍显示原榜，请核对后重试。`);
        }
      } else await library.refresh();
      notify("已读取工作库最新版本。");
    })}>{library.identity.id ? "刷新单榜" : "刷新样例"}</button>
    <button type="button" id="sample-export" disabled={busy || blocked} onClick={() => run(async () => {
      const selected = library.snapshot();
      if (library.identity.id) {
        // Exporting must not silently select another board if this one disappeared.
        try { await library.refresh(selected.id, "exact"); }
        catch (issue) {
          const reason = issue instanceof Error ? issue.message : String(issue);
          throw new Error(`未导出目标单榜（${selected.id}）：${reason}请核对原榜或重新选择目标。`);
        }
      } else await library.refresh();
      const current = library.snapshot();
      if (current.id !== selected.id || current.version !== selected.version) {
        throw new Error("工作库已更新，请核对后再次导出。");
      }
      downloadJson(JSON.stringify(current, null, 2), current.id + "-v" + current.version + ".json");
    })}>导出快照</button>
    <button type="button" id="sample-import" disabled={busy || blocked} onClick={() => input.current?.click()}>{library.identity.id ? "导入快照" : "导入样例快照"}</button>
    <input type="file" hidden id="sample-file" accept=".json,application/json" ref={input} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file || blocked || busy) return;
      void run(async () => {
        if (file.size > 32 * 1024 * 1024) throw new Error("样例快照超过 32 MiB。");
        const field = input.current;
        const result = await library.importSnapshotFile(file, () => !!field?.isConnected && input.current === field);
        notify(result);
      });
    }} />
  </>;
}
