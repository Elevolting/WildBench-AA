import { useRef, useState } from "react";
import { Download } from "lucide-react";
import { readDocumentJson } from "../../../shared/document-json";
import { legacyFixtures } from "../../../shared/work-fixtures";
import type { Batch, LegacyEntry, LegacyPlan } from "../../../shared/work-items";
import { object } from "../../../shared/work-library";
import { downloadJson } from "../download-json";
import { workClient } from "./work-client";
import styles from "./work-hub.module.css";

const statusText = { new: "新增", duplicate: "已存在", damaged: "保留原件", conflict: "来源冲突" };
type Packet = { name: string; entries: LegacyEntry[]; file?: File; text?: string };
const emptyPacket: Packet = { name: "未选择迁移包", entries: [] };
const examplePacket = (): Packet => ({ name: "内置混合样例", entries: legacyFixtures() });

// File.text() replaces malformed UTF-8 with U+FFFD. That would make a
// downloaded “original” differ from the input without warning. Keep the BOM
// for exact re-read comparisons; readDocumentJson handles it at parse time.
async function readLegacyText(file: File) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (cause) {
    throw new Error("迁移包不是有效的 UTF-8。未导入，请保留原件并检查文件编码。", { cause });
  }
}

/** Directory replacement invalidates both the plan and the selected rollback consent. */
export function useMigrationReview(initial: Batch[]) {
  const [batches, setBatches] = useState(initial);
  const [preview, setPreview] = useState<LegacyPlan | null>(null);
  const [acknowledged, acknowledge] = useState("");
  const [progress, report] = useState("");
  const transfer = useRef<AbortController | null>(null);

  function replace(next: Batch[]) {
    setBatches(next);
    setPreview(null);
    acknowledge("");
  }

  async function inspect(input: Parameters<typeof workClient.preview>[0], checkVisit: () => void) {
    const controller = new AbortController();
    transfer.current = controller;
    const { signal } = controller;
    try {
      checkVisit();
      const plan = await workClient.preview(input, { signal, report });
      signal.throwIfAborted();
      checkVisit();
      setPreview(plan);
      return "预览完成，未写入工作库。";
    } catch (cause) {
      if (!signal.aborted) throw cause;
      return "已暂停。使用相同来源与原件重新预览即可续传。";
    } finally {
      transfer.current = null;
      report("");
    }
  }

  return { batches, replace, preview, clear: () => setPreview(null), inspect,
    acknowledged, acknowledge, progress, pause: () => transfer.current?.abort() };
}

type Props = {
  libraryId: string;
  disabled: boolean;
  review: ReturnType<typeof useMigrationReview>;
  run: (action: () => Promise<string>) => Promise<void>;
  checkVisit: () => void;
  refresh: (removedBatch?: string) => Promise<void>;
};

export function MigrationPanel({ libraryId, disabled, review, run, checkVisit, refresh }: Props) {
  const { preview, clear, batches, acknowledge, acknowledged } = review;
  const [batchId, setBatchId] = useState("");
  const [location, setLocation] = useState("");
  const [source, setSource] = useState(libraryId ? "" : "Chromium-A");
  const [input, setInput] = useState<Packet>(() => libraryId ? emptyPacket : examplePacket());
  const batch = batches.find(b => b.batchId === batchId) ?? batches[0];
  const sourceId = location ? source.trim() + " @ " + location : source;
  const canCommit = preview && preview.rows.some(r => r.status !== "duplicate") && !preview.rows.some(r => r.status === "conflict");

  function select(packet: Packet, origin: string) {
    clear();
    setInput(packet);
    setLocation("");
    setSource(origin);
  }

  async function read(file: File) {
    select(emptyPacket, "");
    if (file.size > 32 * 1024 * 1024) throw new Error("迁移包超过 32 MiB，请分包。");
    const text = await readLegacyText(file);
    const value = readDocumentJson(text);
    if (!object(value) || !Array.isArray(value.entries) || !value.entries.length) throw new TypeError("请选择包含 entries 的迁移包。");
    const entries = value.entries.map(entry => {
      if (!object(entry) || typeof entry.key !== "string" || typeof entry.raw !== "string") throw new TypeError("原件需包含 key 和 raw。");
      return { key: entry.key, raw: entry.raw };
    });
    checkVisit();
    const origin = typeof value.source === "string" && value.source.trim() ? value.source : "";
    select({ name: file.name, entries, file, text }, origin);
    return libraryId ? "已读取迁移包。请核对来源后预览。" : "已读取样例包。请核对来源后预览。";
  }

  async function sourceData() {
    if (input.file) {
      let text: string;
      try { text = await readLegacyText(input.file); }
      catch (cause) {
        clear();
        throw new Error("原件已变化或无法重读，请重新选择并预览。" + String(cause), { cause });
      }
      if (text !== input.text) {
        clear();
        throw new Error("原件已变化，请重新选择并预览。");
      }
    }
    checkVisit();
    return { source: sourceId, entries: input.entries };
  }

  async function inspect() {
    clear();
    return review.inspect(await sourceData(), checkVisit);
  }

  async function commit() {
    if (!preview || !canCommit) throw new Error("请先预览并解决来源冲突。");
    const result = await workClient.commit(await sourceData(), preview.planId);
    checkVisit();
    clear();
    acknowledge("");
    setBatchId(result.batchId);
    try { await refresh(); }
    catch (cause) {
      throw new Error(`批次 ${result.batchId} 已提交，目录刷新失败。请刷新核对后再操作。${String(cause)}`, { cause });
    }
    if (result.rolledBack) return "此批已回退，请重新预览。";
    return libraryId ? "迁入成功。可在作品中心打开单榜、矩阵和图表，在模型卡库的来源列表选择迁移批次。" : "已迁入样例。单榜可在工作台左上角切换。";
  }

  return <>
    <fieldset disabled={disabled} className={styles.fields}>
      <h3>迁入旧版作品</h3>
      <p>每个浏览器配置使用不同来源名。只读取选中的迁移包，不扫描本站数据。</p>
      <label>来源标识<input id="legacy-source" maxLength={120} value={source}
        onChange={e => { setSource(e.target.value); clear(); }} /></label>
      <label>来源地址<select id="legacy-origin" value={location} onChange={e => {
        setLocation(e.target.value); clear();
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
        <label className={styles.upload}>选择迁移包<input className="sr-only" type="file" id="legacy-file" accept=".json" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void run(() => read(file));
        }} /></label>
        <button type="button" id="legacy-use-example" onClick={() => run(async () => {
          select(examplePacket(), "Chromium-A");
          return "";
        })}>使用内置样例</button>
      </div>
      <div className={styles.inline}>
        <button type="button" id="legacy-preview" disabled={!source.trim() || !input.entries.length} onClick={() => run(inspect)}>预览</button>
        <button type="button" id="legacy-commit" disabled={!canCommit} onClick={() => run(commit)}>确认迁入</button>
      </div>
      {preview && <p>{sourceId} · {preview.rows.length} 项 · 重名会分开保存</p>}
      {preview && <ul id="legacy-plan">{preview.rows.map(row => <li key={row.key} data-status={row.status}>
        <strong>{statusText[row.status]}</strong> {row.title} {row.sameTitle && "（重名）"} {row.key} · {row.bytes} B
        {row.reason && <p>{row.reason}</p>}
      </li>)}</ul>}
    </fieldset>
    {batch && <fieldset disabled={disabled} className={styles.fields}>
      <h3>迁移记录</h3>
      <select aria-label="迁移批次" id="legacy-batch" value={batch.batchId} onChange={e => { setBatchId(e.target.value); acknowledge(""); }}>
        {batches.map(b => <option key={b.batchId} value={b.batchId}>{b.source} · {b.createdAt.slice(0, 19)} UTC {b.rolledBack ? "已回退" : ""}</option>)}
      </select>
      <button type="button" id="legacy-raw" onClick={() => run(async () => {
        const raw = await workClient.raw(batch.batchId);
        checkVisit();
        downloadJson(JSON.stringify(raw, null, 2), "raw-" + batch.batchId + ".json");
        return "已下载批次原文。";
      })}><Download size={15} /> 下载原件</button>
      {batch.rows.filter(row => row.status === "damaged").map(row => <button key={row.key} type="button" onClick={() => run(async () => {
        const entry = (await workClient.raw(batch.batchId)).records.find(r => r.key === row.key);
        checkVisit();
        if (!entry) throw new Error("未找到对应原件。");
        downloadJson(JSON.stringify(entry.raw), "damaged-string.json");
        return "已下载损坏原件的 JSON 字符串，解码一次可还原原文。";
      })}>单独下载坏件 · {row.key}</button>)}
      {!batch.rolledBack && <>
        <label><input type="checkbox" id="rollback-ack" checked={acknowledged === batch.batchId} onChange={e => acknowledge(e.target.checked ? batch.batchId : "")} /> 仅撤回此批新增作品，保留原件</label>
        <button type="button" id="legacy-rollback" disabled={acknowledged !== batch.batchId} onClick={() => run(async () => {
          acknowledge("");
          await workClient.rollback(batch.batchId);
          clear();
          checkVisit();
          try { await refresh(batch.batchId); }
          catch (cause) {
            throw new Error("此批已回退，目录刷新失败。请刷新核对。" + String(cause), { cause });
          }
          return "已回退此批，原件仍可下载。";
        })}>回退此批</button>
      </>}
    </fieldset>}
  </>;
}
