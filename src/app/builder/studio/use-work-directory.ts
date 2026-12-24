import { useMemo, useState, type RefObject } from "react";
import type { Item } from "../../../shared/work-items";
import type { WorkSummary } from "../../../shared/work-library";
import { catalogState, refreshCatalog } from "../joined-catalog";
import { activeWork } from "../work-attempt";
import { joinedHeaders, pinWorkCenterView, pinWorkVisit } from "../work-session-headers";
import { pendingChartCreate } from "./center-chart-copy";
import { ordinaryCenterItem } from "./center-studio-open";
import { useMigrationReview } from "./migration-panel";
import type { SampleLibrary } from "./sample-library";
import { workClient, WorkConflict } from "./work-client";
import { verifyCopyDirectory } from "./work-draft-copy";
import { workTitle } from "./work-editor";
import type { HistoryReceipt } from "./work-history-client";

export type WorkDirectory = Awaited<ReturnType<typeof workClient.directory>>;
type Selection = { state: "open"; item: Item } | { state: "empty" } | { state: "unresolved"; id?: string };
type Props = {
  library: SampleLibrary;
  modal: RefObject<HTMLDialogElement | null>;
  initial: WorkDirectory;
  explicit?: boolean;
};

function initialSelection({ library, initial, explicit }: Props): Selection {
  if (!explicit && library.identity.id) {
    const pending = pendingChartCreate(library.identity.id);
    if (pending.intent || pending.issue) return { state: "unresolved" };
  }
  const item = ordinaryCenterItem(initial.current);
  return item ? { state: "open", item } : { state: "empty" };
}

/** Keep unresolved opens distinct from an empty library. Refreshing an unresolved
 * creation must not implicitly open the first available item. */
export function useWorkDirectory(props: Props) {
  const { library, modal, initial } = props;
  const [canvasBinding] = useState(() => pinWorkCenterView(library.identity.id));
  const [checkVisit] = useState(() => pinWorkVisit(library.identity.id || undefined));
  const [rankings, setRankings] = useState(initial.rankings);
  const [items, setItems] = useState(initial.items);
  const directory = useMemo(() => [...rankings, ...items], [rankings, items]);
  const migration = useMigrationReview(initial.batches);
  const [selection, select] = useState<Selection>(() => initialSelection(props));
  const active = selection.state === "open" ? selection.item : null;

  function setActive(item: Item) {
    checkVisit();
    select({ state: "open", item });
  }
  function defer(id: string) {
    select({ state: "unresolved", id });
  }

  async function refresh(requested?: string, ranking?: string, removedBatch?: string) {
    checkVisit();
    const id = requested ?? active?.id;
    if (library.identity.id) {
      const result = await workClient.directory(id, id ? "exact" : "list");
      await applyDirectory(result, ranking, removedBatch);
    } else if (!id && selection.state === "unresolved") {
      const result = await workClient.directory(selection.id, selection.id ? "exact" : "list");
      await applyDirectory({ ...result, current: null }, ranking, removedBatch);
    } else await applyDirectory(await workClient.directory(id), ranking, removedBatch);
  }

  // Private handoff confirmation can complete while a different editor is open.
  // Refresh the summaries only; never adopt a body or replace the active editor.
  async function refreshPrivateHandoff(id: string, stillCurrent: () => boolean) {
    const libraryId = library.identity.id, dialog = modal.current;
    const check = () => stillCurrent() && !!dialog?.open && modal.current === dialog && canvasBinding() &&
      joinedHeaders()["X-WildBench-Library"] === libraryId;
    if (!check()) return false;
    const result = await workClient.directory(undefined, "list");
    if (!check()) return false;
    if (!activeWork(result.items, id, "matrix")) throw new WorkConflict("交接回执已核，但目录中的目标有变化，请只读刷新核对。");
    setItems(result.items);
    return true;
  }

  async function applyDirectory(result: WorkDirectory, ranking?: string, removedBatch?: string) {
    checkVisit();
    const current = ordinaryCenterItem(result.current);
    if (current) setActive(current);
    else select(prior => prior.state === "unresolved" ? prior : { state: "empty" });
    migration.replace(result.batches);
    setItems(result.items);
    setRankings(result.rankings);
    await library.refresh(ranking);
    checkVisit();
    if (library.identity.id) await refreshCatalog(removedBatch && catalogState()?.batch === removedBatch ? "" : undefined);
  }

  async function afterBatch(target: WorkSummary, receipt: HistoryReceipt) {
    checkVisit();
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
      checkVisit();
      if (!library.identity.id || joinedHeaders()["X-WildBench-Library"] !== library.identity.id ||
          id !== receipt.id || receipt.version !== target.version + 1) throw new WorkConflict("请回原工作库核对。");
    };
    verify();
    if (kind !== "ranking" && active?.id === id) {
      defer(id);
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
    const found = activeWork(list, id, kind);
    if (!found || found.version < receipt.head) {
      throw new WorkConflict("作品已变化，请刷新。");
    }
    if (kind === "ranking") {
      if (library.snapshot().id === id) await library.refresh(id, { ifBehind: receipt.head });
      verify();
      setRankings(result.rankings);
    } else {
      if (active?.id === id) {
        if (!result.current || result.current.body.kind !== kind || result.current.version !== found.version) {
          throw new WorkConflict("作品已变化，请刷新。");
        }
        setActive(result.current);
      }
      if (kind === "matrix") setItems(result.items);
    }
  }
  async function acceptMatrix(saved: Item, check: () => void) {
    const libraryId = library.identity.id;
    checkVisit();
    const result = await workClient.directory(saved.id, "exact");
    checkVisit();
    check();
    verifyCopyDirectory(libraryId, saved, result);
    const { current } = result;
    if (!current || current.body.kind !== "matrix" || current.version !== 1 || saved.version !== 1 ||
        !modal.current?.open) throw new WorkConflict("矩阵已变化，请回原工作库核对。");
    setItems(result.items);
    setActive(current);
  }

  function acceptCenterChart(saved: Item, rows: WorkSummary[]) {
    checkVisit();
    setItems(rows);
    setActive(saved);
  }
  // A newly created asset is not a request to open the first catalog row.
  // Verify the exact active target before changing either editor or selection.
  async function acceptAsset(saved: Item) {
    checkVisit();
    const result = await workClient.directory(saved.id, "exact");
    checkVisit();
    if (result.current?.version !== saved.version || result.current.body.kind !== "asset" ||
        result.current.body.document !== saved.body.document || !modal.current?.isConnected) {
      throw new WorkConflict("素材已变化或不在活动目录中。请回原工作库核对。");
    }
    setItems(result.items);
    setActive(result.current);
  }
  function acceptEdit(saved: Item) {
    setActive(saved);
    setItems(previous => previous.map(row => row.id === saved.id ? { ...row, version: saved.version, title: workTitle(saved) } : row));
    return "已保存至 v" + saved.version + "。";
  }

  return { active, directory, items, migration, canvasBinding, checkVisit, unresolved: selection.state === "unresolved",
    setItems, setRankings, setActive, defer, refresh, applyDirectory, refreshPrivateHandoff,
    afterBatch, afterRecovery, acceptMatrix, acceptCenterChart, acceptAsset, acceptEdit };
}
