"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, X } from "lucide-react";
import { readDocumentJson } from "../../../shared/document-json";
import { object } from "../../../shared/work-library";
import { legacyFixtures } from "../../../shared/work-fixtures";
import type { LegacyEntry, LegacyPlan } from "../../../shared/work-items";
import { catalogState, refreshCatalog } from "../joined-catalog";
import { useUnsavedWarning } from "../use-unsaved-warning";
import { downloadJson } from "../download-json";
import { workClient, WorkConflict } from "./work-client";
import { PackPanel } from "./pack-panel";
import { WorkCenter } from "./work-center";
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

export function WorkHub({ library, close, parent, initial }: {
  library: SampleLibrary; close: () => void; parent: HTMLElement;
  initial: Awaited<ReturnType<typeof workClient.directory>>;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [location, setLocation] = useState("");
  const [rankings, setRankings] = useState(initial.rankings);
  const abort = useRef<AbortController | null>(null);
  const [progress, report] = useState("");
  const [items, setItems] = useState(initial.items);
  const [batches, setBatches] = useState(initial.batches);
  const [active, setActive] = useState(initial.current);
  const [batchId, setBatchId] = useState("");
  const [ack, setAck] = useState(false);
  const [source, setSource] = useState(library.identity.id ? "" : "Chromium-A");
  const [input, setInput] = useState<{ name: string; entries: LegacyEntry[]; file?: File; text?: string }>(() =>
    library.identity.id ? { name: "未选择迁移包", entries: [] } : { name: "内置混合样例", entries: legacyFixtures() });
  const [preview, setPreview] = useState<LegacyPlan | null>(null);
  const [feedback, setFeedback] = useState("");
  const [dirty, setDirty] = useState(false);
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
  async function refresh(id = active?.id, ranking?: string, removedBatch?: string) {
    const result = await workClient.directory(id);
    setActive(result.current);
    setBatches(result.batches);
    setItems(result.items);
    setRankings(result.rankings);
    setAck(false);
    setPreview(null);
    await library.refresh(ranking);
    if (library.identity.id) await refreshCatalog(removedBatch && catalogState()?.batch === removedBatch ? "" : undefined);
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
    if (!busy && !dirty) close();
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
        <button type="button" onClick={() => run(async () => { await refresh(); return "已刷新工作库。"; })}
          id="work-refresh" disabled={dirty || busy}>刷新</button>
        <button type="button" id="work-close" aria-label="关闭工作库" disabled={busy} onClick={dismiss}><X size={16} /></button>
      </header>
      <div className={styles.layout}>
        <div className={styles.side}>
          <fieldset disabled={busy || dirty} className={styles.fields}>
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
          {batch && <fieldset disabled={busy || dirty} className={styles.fields}>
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
          <PackPanel disabled={dirty || busy} onImport={async text => {
            await library.importSample(text);
            await refresh();
          }} />
        </div>
        <section className={styles.main}>
          <WorkCenter initialId={initial.current?.id} list={[...rankings, ...items]} disabled={busy || dirty} run={run} refresh={refresh} close={close} />
          <h3>矩阵、图表与素材</h3>
          {active ? <>
            <select id="work-items" aria-label="工作库作品" disabled={busy || dirty} value={active.id}
              onChange={e => {
                const id = e.target.value;
                setActive(null);
                void run(async () => {
                  const item = items.find(it => it.id === id)!;
                  const next = await workClient.read(id);
                  await workClient.recent(item);
                  setActive(next);
                  return "";
                });
              }}>
              {items.filter(item => !item.trashed).map(item => <option value={item.id} key={item.id}>
                {item.kind === "ranking" ? "单榜" : kinds[item.kind]} · {item.title} · v{item.version} · {item.id.slice(-6)}
              </option>)}
            </select>
            <WorkEditor key={active.id + ":" + active.version} item={active} run={run} busy={busy} dirty={dirty} change={setDirty}
              copy={text => run(async () => {
                const saved = await workClient.save({ ...active, id: crypto.randomUUID(), version: 0 }, text);
                setDirty(false);
                await refresh(saved.id);
                return "已另存副本。";
              })}
              save={text => run(async () => {
                const saved = await workClient.save(active, text);
                setActive(saved);
                setItems(items.map(item => item.id === saved.id ? { ...item, version: saved.version, title: workTitle(saved) } : item));
                setDirty(false);
                return "已保存至 v" + saved.version + "。";
              })} />
          </> : <p>选择左侧的迁移包，预览并确认迁入后，即可编辑作品。</p>}
        </section>
      </div>
      <footer id="work-feedback" role="status">{busy ? progress ?
        <span>{progress} <button type="button" id="legacy-pause" onClick={() => abort.current?.abort()}>暂停</button></span>
        : "处理中…" : feedback || (dirty ? "本次输入尚未保存。" : library.identity.id ? "当前工作库：" + library.identity.name : "仅用于隔离样例。")}</footer>
    </dialog>, parent,
  );
}
