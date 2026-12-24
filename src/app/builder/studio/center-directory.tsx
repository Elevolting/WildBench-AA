import { useEffect, useMemo, useState, type RefObject } from "react";
import type { WorkSummary } from "../../../shared/work-library";
import { workMenuCodes } from "../project-menu-labels";
import { readMetadata, type WorkMetadata } from "./work-metadata";
import { WorkFoldersPanel, type FolderFilter } from "./work-folders-panel";
import { useWorkFolders } from "./use-work-folders";
import styles from "./work-hub.module.css";

export const kindNames = { ranking: "单榜", matrix: "矩阵", chart: "图表", asset: "素材" };

type MetadataIndex = { list: WorkSummary[]; rows?: Map<string, WorkMetadata>; issue?: string };

export function useCenterDirectory(library: string, list: WorkSummary[], initialId: string | undefined) {
  const [search, setSearch] = useState("");
  const [trash, setTrash] = useState(false);
  const [selected, select] = useState(initialId ?? "");
  const [order, setOrder] = useState("opened");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const folders = useWorkFolders(library, list);
  const [folderChoice, chooseFolder] = useState<{ epoch: number; value: FolderFilter }>();
  const folderFilter = folderChoice && folderChoice.epoch === folders.epoch ? folderChoice.value : "all";
  function setFolderFilter(value: FolderFilter) {
    if (folders.epoch !== undefined) chooseFolder({ epoch: folders.epoch, value });
  }
  const [index, setIndex] = useState<MetadataIndex>();
  const [receipt, setReceipt] = useState("");
  useEffect(() => {
    if (!library) return;
    const controller = new AbortController();
    readMetadata(library, controller.signal).then(rows => {
      if (controller.signal.aborted) return;
      setIndex({ list, rows });
    }).catch(error => {
      if (controller.signal.aborted) return;
      const reason = error instanceof Error ? error.message : String(error);
      setIndex({ list, issue: "收藏与标签读取失败。" + reason });
    });
    return () => controller.abort();
  }, [library, list]);

  const current = index?.list === list ? index : undefined;
  const rows = current?.rows;
  const edited = !trash && order === "edited";
  const placements = folders.index?.placements;
  const ordered = useMemo(() => list.map(work => {
    const info = rows?.get(work.id);
    const record = !work.trashed && info?.kind === work.kind && info.version === work.version ? info : undefined;
    const terms = [work.title, kindNames[work.kind], work.id, ...(record?.tags ?? [])];
    return { work, record, text: terms.join(" ").normalize("NFC").toLowerCase() };
  }).sort((a, b) => edited ?
    (b.record?.editOrder ?? 0) - (a.record?.editOrder ?? 0) || a.work.id.localeCompare(b.work.id) :
    (b.work.lastOpened ?? "").localeCompare(a.work.lastOpened ?? "") || b.work.updatedAt.localeCompare(a.work.updatedAt)),
  [list, rows, edited]);

  const query = search.trim().normalize("NFC").toLowerCase();
  const filtered = useMemo(() => ordered.filter(({ work, record, text }) => {
    if (work.trashed !== trash || !text.includes(query)) return false;
    if (trash) return true;
    if (favoritesOnly && !record?.favorite) return false;
    if (folderFilter === "all") return true;
    const place = placements?.get(work.id);
    if (!place || place.baseVersion !== work.version || place.kind !== work.kind) return false;
    return folderFilter === "unassigned" ? place.folderId === null : folderFilter === "folder:" + place.folderId;
  }), [ordered, placements, folderFilter, trash, favoritesOnly, query]);

  const options = useMemo(() => {
    const codes = workMenuCodes(filtered.map(({ work }) => work.id));
    return filtered.map(({ work, record }, i) => <option key={work.id} value={work.id}>
      {record?.favorite ? "★ " : ""}{work.title} · {kindNames[work.kind]} · v{work.version} · {codes[i]}
    </option>);
  }, [filtered]);
  // Never turn a filtered, recycled or stale selection into the next work.
  const selection = useMemo(() => {
    const matches = filtered.filter(({ work }) => work.id === selected);
    return matches.length === 1 ? matches[0] : library ? undefined : filtered[0];
  }, [filtered, selected, library]);

  function choose(id: string) {
    select(id);
    setReceipt("");
  }

  function saved(next: WorkMetadata) {
    if (!rows || selection?.record?.id !== next.id) return;
    setIndex({ list, rows: new Map(rows).set(next.id, next) });
    setReceipt("已保存收藏和标签：" + next.id);
  }

  return {
    target: selection?.work, record: selection?.record, options, choose, saved, receipt,
    filtering: !!library && !trash && ((!current && (favoritesOnly || !!query)) ||
      (folderFilter !== "all" && folders.loading)),
    issue: !current ? "正在读取收藏与标签…" : current.issue,
    search, setSearch, trash, setTrash, favoritesOnly, setFavoritesOnly, order, setOrder,
    folderFilter, setFolderFilter, folders,
  };
}

type Directory = ReturnType<typeof useCenterDirectory>;

export function CenterFolders({ view, disabled }: { view: Directory; disabled: boolean }) {
  const { folders, folderFilter, setFolderFilter, target } = view;
  return <WorkFoldersPanel key={folders.epoch} index={folders.index} filter={folderFilter} choose={setFolderFilter}
    target={target} disabled={disabled || folders.busy} reason={folders.reason} pending={folders.pending} abandon={folders.abandon}
    verify={() => void folders.verify()} create={name => void folders.create(name)}
    move={id => { if (target) void folders.move(target, id); }} />;
}

export function CenterDirectory({ library, view, choose, directory, searchInput }: {
  library: string; view: Directory; choose: (id: string) => void;
  directory: RefObject<HTMLSelectElement | null>; searchInput: RefObject<HTMLInputElement | null>;
}) {
  const { target, record, options, receipt, search, setSearch, trash, setTrash,
    order, setOrder, favoritesOnly, setFavoritesOnly } = view;
  return <>
    <div className={`${styles.inline} ${styles.centerInputs}`}>
      <input ref={searchInput} id="center-search" type="search" aria-label="搜索作品" value={search} placeholder={library ? "搜索标题、类型、ID 或标签" : "搜索标题、类型或 ID"}
        onChange={e => { setSearch(e.target.value); choose(""); }} />
      <label><input type="checkbox" id="center-trash-view" checked={trash} onChange={e => { setTrash(e.target.checked); choose(""); }} /> 回收站</label>
      {library && !trash && <>
        <select id="center-order" aria-label="作品排序" value={order} onChange={event => setOrder(event.target.value)}>
          <option value="opened">最近打开</option>
          <option value="edited">最近编辑</option>
        </select>
        <label><input id="center-favorites-only" type="checkbox" checked={favoritesOnly}
          onChange={event => { setFavoritesOnly(event.target.checked); choose(""); }} /> 仅收藏</label>
      </>}
    </div>
    <select id="center-list" ref={directory} aria-label="全部作品" title={target?.title} value={target?.id ?? ""} onChange={e => choose(e.target.value)}>
      {(library || !target) && <option value="">{options.length ? "请选择作品" : "没有匹配的作品"}</option>}
      {options}
    </select>
    {library && !trash && <div role="status" className={styles.selection}>{view.issue || (
      target && target.kind !== "asset" && !record ? "作品已变化，请刷新工作库后重新选择。" :
      receipt || (target ? <details key={target.id}>
        <summary id="center-work-identity">作品 ID · {target.id.slice(-6)}</summary>
        <code id="center-work-id">{target.id}</code>
      </details> : "请选择作品，搜索和排序不会自动打开。"))}</div>}
  </>;
}
