import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { joinedHeaders } from "../work-session-headers";
import { legacyFixtures } from "../../../shared/work-fixtures";
import { itemsRoute, normalizeDocument, readPortable, type Item } from "../../../shared/work-items";
import { workRoute, type WorkSnapshot, type WorkSummary } from "../../../shared/work-library";
import { downloadJson } from "../download-json";
import { workClient, WorkConflict, request } from "./work-client";
import styles from "./work-hub.module.css";

const kindNames = { ranking: "单榜", matrix: "矩阵", chart: "图表", asset: "素材" };
type Kind = keyof typeof kindNames;
type Entry = WorkSnapshot | Item;
type History = Awaited<ReturnType<typeof workClient.history>>["versions"];

async function fetchVersion(work: WorkSummary): Promise<Entry> {
  const path = work.kind === "ranking" ? workRoute : itemsRoute;
  const value = await request<Entry>(path + "/" + work.id);
  if (value.version !== work.version) throw new WorkConflict("原作品已经变化，请刷新后再操作。");
  return value;
}

async function write({ body, id, version }: Entry, title?: string) {
  const single = "dataset" in body;
  const path = single ? workRoute : itemsRoute;
  if (single) {
    if (title) body.dataset.title = title;
    body.updatedAt = new Date().toISOString();
  } else {
    const data = JSON.parse(body.document);
    if (title) {
      if (body.kind === "asset") data.alias = title;
      else if (body.kind === "matrix") data.spec.title = title;
      else data.title = title;
    }
    body.document = normalizeDocument(body.kind, JSON.stringify(data));
  }
  return request(path + "/" + id, { body: { ...body, id }, baseVersion: version, operationId: crypto.randomUUID() }, "PUT");
}

function create(kind: Kind): Entry {
  const id = crypto.randomUUID();
  const samples = legacyFixtures();
  if (kind === "ranking") {
    const body = JSON.parse(samples[0].raw).boards[0];
    body.dataset.models = [{ rowId: crypto.randomUUID(), name: "模型 1", provider: "自建", score: 0, cost: null, publicApi: null }];
    return { body, version: 0, id };
  }
  const text = kind === "matrix" ? samples[2].raw : kind === "chart" ? JSON.parse(samples[3].raw).document :
    JSON.stringify({ name: "自建厂商", color: "#7c3aed", logo: null });
  return { body: { id, kind, document: normalizeDocument(kind, text) }, version: 0, id };
}

// Do not fetch arbitrary URLs in a restored file. Only permit the same built-in artwork paths as readModelArtwork.
async function portable(entry: Entry) {
  async function inline(src: string) {
    if (!src.startsWith("/img/builder-providers/")) return src;
    const url = new URL(src, location.origin);
    if (url.origin !== location.origin || !url.pathname.startsWith("/img/builder-providers/")) throw new TypeError("图标路径无效。");
    const response = await fetch(url, { redirect: "error" });
    const blob = await response.blob();
    if (!response.ok || !blob.type.startsWith("image/")) throw new Error("无法嵌入图标：" + src);
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob.slice(0, blob.size, blob.type.split(";")[0]));
    });
  }
  const item = entry.body;
  const doc = "document" in item ? JSON.parse(item.document) : item;
  if (Array.isArray(doc.artwork?.logos)) doc.artwork.logos = await Promise.all(doc.artwork.logos.map(inline));
  if (typeof doc.logo === "string") doc.logo = await inline(doc.logo);
  if ("document" in item) item.document = JSON.stringify(doc);
  const text = JSON.stringify(entry);
  if (new Blob([text]).size > 32 * 1024 * 1024 - 256) throw new Error("便携文件超过上限，请改用整库备份。");
  downloadJson(text, entry.id + "-portable.json");
}

export function WorkCenter({ initialId, list, busy, dirty, run, refresh, openItem }: {
  openItem: (target: WorkSummary, failed?: () => void) => Promise<string>;
  initialId?: string; list: WorkSummary[]; busy: boolean; dirty: boolean;
  run: (action: () => Promise<string>) => Promise<void>;
  refresh: (id?: string) => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [trash, setTrash] = useState(false);
  const [selected, select] = useState(initialId ?? "");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("ranking");
  const [history, setHistory] = useState<{ id: string; version: number; values: History }>();
  const filtered = list.filter(row => row.trashed === trash &&
    (row.title + " " + kindNames[row.kind] + " " + row.id).toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => (b.lastOpened ?? "").localeCompare(a.lastOpened ?? "") || b.updatedAt.localeCompare(a.updatedAt));
  const target = filtered.find(row => row.id === selected) ?? filtered[0];
  const disabled = busy || dirty;
  const searchInput = useRef<HTMLInputElement>(null);
  const resumeSearch = useRef<(() => void) | null>(null);

  // A failed open can leave the same button pointing to a different work.
  // Consume this failure once, after the fieldset has been enabled again.
  useLayoutEffect(() => {
    if (busy) return;
    const resume = resumeSearch.current;
    resumeSearch.current = null;
    if (!dirty && !trash) resume?.();
  });

  function open(event: MouseEvent<HTMLButtonElement>) {
    resumeSearch.current = null;
    const field = searchInput.current;
    const dialog = event.currentTarget.closest("dialog:modal");
    const library = joinedHeaders()["X-WildBench-Library"];
    if (target.kind === "ranking" || event.detail !== 0 || document.activeElement !== event.currentTarget ||
        !document.hasFocus() || !field || !dialog || !library) return run(() => openItem(target));
    const { value, selectionStart, selectionEnd, selectionDirection } = field;
    return run(() => openItem(target, () => {
      resumeSearch.current = () => {
        if (joinedHeaders()["X-WildBench-Library"] !== library || !document.hasFocus() ||
            document.visibilityState !== "visible" || document.activeElement !== document.body ||
            field !== searchInput.current || !field.isConnected || field.closest("dialog:modal") !== dialog ||
            field.matches(":disabled") || field.closest("[inert]") || !field.getClientRects().length || field.value !== value) return;
        field.focus();
        if (selectionStart !== null && selectionEnd !== null) {
          field.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? "none");
        }
      };
    }));
  }

  async function show(id: string) {
    await refresh(id);
    setTrash(false);
    select(id);
    setSearch("");
    setName("");
  }
  return <fieldset className={styles.fields} disabled={disabled}>
    <h3>作品中心 · 最近打开优先</h3>
    <div className={styles.inline}>
      <select aria-label="新建类型" id="center-kind" value={kind} onChange={e => setKind(e.target.value as Kind)}>
        {Object.entries(kindNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <input id="center-title" aria-label="作品名称" maxLength={120} placeholder="新建、复制或重命名" value={name} onChange={e => setName(e.target.value)} />
      <button id="center-create" type="button" disabled={!name.trim()} onClick={() => run(async () => {
        const entry = create(kind);
        await write(entry, name.trim());
        await show(entry.id);
        return "已从示例模板新建，打开后可以继续编辑。";
      })}>从模板新建</button>
      <label className={styles.upload}>导入为副本<input hidden type="file" id="center-file" accept=".json" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void run(async () => {
          if (file.size > 32 * 1024 * 1024) throw new Error("请使用 32 MiB 以内的便携作品。");
          const input = readPortable(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
          const id = crypto.randomUUID();
          await write({ ...input, id, version: 0 });
          await show(id);
          return "已导入独立副本，未覆盖旧稿。";
        });
      }} /></label>
    </div>
    <div className={styles.inline}>
      <input ref={searchInput} id="center-search" type="search" aria-label="搜索作品" value={search} placeholder="搜索标题、类型或 ID"
        onChange={e => { setSearch(e.target.value); select(""); }} />
      <label><input type="checkbox" id="center-trash-view" checked={trash} onChange={e => { setTrash(e.target.checked); select(""); }} /> 回收站</label>
      <span>{filtered.length} 项</span>
    </div>
    {target && <>
      <select id="center-list" aria-label="全部作品" value={target.id} onChange={e => select(e.target.value)}>
        {filtered.map(row => <option key={row.id} value={row.id}>{kindNames[row.kind]} · {row.title} · v{row.version} · {row.id.slice(-6)}</option>)}
      </select>
      <div className={styles.inline}>
        {!trash && <>
          <button type="button" id="center-open" onClick={open}>打开</button>
          <button type="button" id="center-copy" onClick={() => run(async () => {
            const id = crypto.randomUUID();
            await write({ ...await fetchVersion(target), id, version: 0 }, name.trim() || target.title + " 副本");
            await show(id);
            return "已另存为独立作品。";
          })}>复制</button>
          <button type="button" id="center-rename" disabled={!name.trim()} onClick={() => run(async () => {
            await write(await fetchVersion(target), name.trim());
            await show(target.id);
            return "已重命名。";
          })}>重命名</button>
          <button type="button" id="center-portable" onClick={() => run(async () => {
            await portable(await fetchVersion(target));
            return "已生成便携 JSON，包含当前版本及内嵌素材，不含历史。";
          })}>便携 JSON</button>
          <button type="button" id="center-history" onClick={() => run(async () => {
            const { versions } = await workClient.history(target);
            setHistory({ id: target.id, version: target.version, values: versions });
            return "选择一个历史版本，恢复会另建新版本。";
          })}>历史</button>
        </>}
        <button type="button" id="center-trash" disabled={target.id === "default-example"} onClick={() => run(async () => {
          await workClient.trash(target);
          await refresh();
          return trash ? "已还原。" : "已移入回收站。";
        })}>{trash ? "还原" : "移入回收站"}</button>
      </div>
      {!trash && history?.id === target.id && history.version === target.version && <div className={styles.inline}>
        {history.values.map(v => <button key={v.version} type="button" id={"center-version-" + v.version}
          disabled={target.version === v.version} onClick={() => run(async () => {
            await workClient.recover(target, v.version);
            await show(target.id);
            return "已从 v" + v.version + " 恢复为新版本。";
          })}>恢复 v{v.version} · {v.bytes} B</button>)}
      </div>}
    </>}
  </fieldset>;
}
