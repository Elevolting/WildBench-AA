import { useRef, useState } from "react";
import { apiPrefix } from "../../../shared/import-api";
import { readLibraryUsage, type LibraryUsage } from "../../../shared/library-usage";
import { workRoute } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import styles from "./work-history-panel.module.css";

function bytes(value: number) {
  if (value < 1024) return value + " B";
  const unit = value < 1024 ** 2 ? 1 : value < 1024 ** 3 ? 2 : 3;
  return (value / (1024 ** unit)).toFixed(2) + ["", " KiB", " MiB", " GiB"][unit];
}

function StorageReport({ usage }: { usage: LibraryUsage }) {
  function value(key: keyof LibraryUsage) {
    const amount = usage[key];
    return <strong data-usage={key} data-value={amount ?? ""}>
      {amount === null ? "当前系统未提供" : key.endsWith("Bytes") ? bytes(amount) : amount}
    </strong>;
  }
  return <div id="library-usage-report">
    <section>
      <h3>工作库</h3>
      <p>作品 {value("works")} 件（含回收站 {value("trashed")} 件） · 版本 {value("revisions")} 个 · 发布快照 {value("publications")} 份</p>
      <p>主库逻辑大小 {value("databaseBytes")}（{value("pageCount")} 页 × {value("pageSize")} B），其中空闲页 {value("freePageBytes")}。</p>
      <p>主库文件长度 {value("fileBytes")} · 文件系统已分配 {value("allocatedBytes")}</p>
      <p>不含日志、暂存和备份。空闲页可被新数据复用，不代表已经释放到磁盘。</p>
    </section>
    <section>
      <h3>素材复用</h3>
      <p>按内容去重后 {value("uniqueImages")} 份 · 原始图像 {value("rawBytes")} · 版本引用 {value("references")} 次</p>
      <p>其中 {value("duplicateImages")} 份被多次引用，重复引用 {value("repeatReferences")} 次，对应原始数据 {value("repeatedRawBytes")}。</p>
      <p>同一作品的同一版本重复使用一张图只计一次。复用量按图片原始字节估算，不是可清理空间。</p>
    </section>
    <section>
      <h3>仍需保留的素材</h3>
      <p>在用 {value("activeImages")} 份 · 当前仅回收站引用 {value("trashOnlyImages")} 份 ·
        仅历史版本引用 {value("historyOnlyImages")} 份（{value("historyOnlyBytes")}） · 无版本引用 {value("unreferencedImages")} 份</p>
      <p>历史版本引用 {value("historyReferences")} 次，其中可能包含已发布版本。发布原稿引用 {value("publicationReferences")} 次，不代表发布包携带图片。</p>
      <p>此处只统计，不清理。即使当前作品已换图，历史版本仍可能需要旧图。</p>
    </section>
    <section>
      <h3>备份与恢复</h3>
      <p>使用运行包的备份工具保留整个工作库。发布包不能替代工作库备份。</p>
      <p>恢复请另选尚不存在的新目录。重新加入恢复库，核对作品最新版本、历史素材和发布快照后再继续编辑。</p>
    </section>
  </div>;
}

export function WorkMaintenance({ library }: { library: string }) {
  const modal = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const request = useRef<symbol | null>(null);
  const [usage, setUsage] = useState<LibraryUsage>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");

  function close() {
    request.current = null;
    modal.current?.close();
    setUsage(undefined);
    setIssue("");
    setBusy(false);
    if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
  }
  async function refresh() {
    if (!modal.current?.open || request.current) return;
    const token = Symbol();
    request.current = token;
    const active = () => request.current === token && modal.current?.open;
    setBusy(true);
    setUsage(undefined);
    setIssue("");
    try {
      const headers = joinedHeaders();
      if (!library || headers["X-WildBench-Library"] !== library) throw new Error();
      const result = await fetch(apiPrefix + workRoute + "/internal/usage", {
        headers, cache: "no-store", signal: AbortSignal.timeout(10000),
      });
      if (!result.ok) throw new Error();
      const body = await result.json();
      if (!active()) return;
      if (body?.library !== library || joinedHeaders()["X-WildBench-Library"] !== library) throw new Error();
      setUsage(readLibraryUsage(body.usage));
    } catch {
      if (active()) setIssue("未能核对本库统计。请确认已加入原工作库后重试。");
    } finally {
      if (active()) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return <>
    <button type="button" id="center-maintenance" ref={trigger} aria-haspopup="dialog"
      onKeyDown={event => {
        if ((event.key === "Enter" || event.key === " ") &&
            (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
      }} onClick={event => {
        if (event.detail > 1 || !modal.current || modal.current.open) return;
        modal.current.showModal();
        void refresh();
      }}>库体积与备份</button>
    <dialog id="library-usage-dialog" ref={modal} className={styles.panel} aria-labelledby="library-usage-title"
      data-export-exclude="true" onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onKeyDownCapture={event => {
        if ((event.key === "Enter" || event.key === " ") &&
            (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
      }}>
      <div className={styles.top}>
        <h2 id="library-usage-title">库体积与备份</h2>
        <button type="button" id="library-usage-close" onClick={close}>关闭</button>
      </div>
      <div className={styles.content}>
        {busy && <p role="status">正在核对当前工作库…</p>}
        {issue && <p role="alert">{issue}</p>}
        {usage && <StorageReport usage={usage} />}
      </div>
      <div className={styles.bottom}>
        <button type="button" id="library-usage-refresh" disabled={busy} onClick={event => {
          if (event.detail < 2) void refresh();
        }}>刷新统计</button>
      </div>
    </dialog>
  </>;
}
