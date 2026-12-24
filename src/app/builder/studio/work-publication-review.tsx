import { readDocumentFile } from "../../../shared/document-text";
import { useRef, useState } from "react";
import { apiPrefix } from "../../../shared/import-api";
import type { PublicationRecord } from "../../../shared/matrix-publication-snapshot";
import { readOfflineReview, type OfflineReview } from "../../../shared/offline-review";
import { planReview, type ReviewChoice, type ReviewState } from "../../../shared/review-plan";
import { itemsRoute } from "../../../shared/work-items";
import { validId, workRoute } from "../../../shared/work-library";
import { joinedHeaders } from "../work-session-headers";
import { hasUnsavedChanges, warnUntilSaved } from "../use-unsaved-warning";
import styles from "./work-history-panel.module.css";

type Props = {
  record: PublicationRecord;
  active: () => boolean;
  lock: (value: boolean) => void;
};

const labels: Record<ReviewChoice["status"], string> = {
  ready: "可接收", accepted: "已接收，不重复导入", conflict: "同一批注 ID 内容不同",
  missing: "现稿缺行，不替代", changed: "行身份已变化", unknown: "不在本期名单中",
};

function verify(state: ReviewState, record: PublicationRecord) {
  if (!state || state.library !== record.library || state.id !== record.id || state.kind !== record.snapshot.kind ||
      state.digest !== record.digest || state.version !== record.version || !Number.isSafeInteger(state.head) ||
      state.head < record.version || !Array.isArray(state.rows) || !Array.isArray(state.accepted)) {
    throw new Error("无法核实所选作品和发布快照。");
  }
  const ids = new Set(record.snapshot.rows.map(row => row.id));
  for (const row of state.rows) {
    if (!ids.delete(row.rowId) || !["ready", "changed", "missing"].includes(row.status) || typeof row.label !== "string") {
      throw new Error("发布行核对失败，请重新选择原作品。");
    }
  }
  if (ids.size) throw new Error("未能核对完整发布名单。");
  return state;
}

export function PublicationReview({ record, active, lock }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const op = useRef<symbol | null>(null);
  const [busy, setBusy] = useState<"read" | "write" | "">("");
  const [state, setState] = useState<ReviewState>();
  const [file, setFile] = useState<OfflineReview>();
  const [selected, setSelected] = useState<string[]>([]);
  const [ack, setAck] = useState(false);
  const [message, setMessage] = useState("");
  const choices = file && state ? planReview(state, file) : [];
  const { library, id, version, digest, snapshot } = record;
  const path = apiPrefix + (snapshot.kind === "ranking" ? workRoute : itemsRoute) +
    "/" + id + "/publications/" + version + "/reviews";

  function current(key: symbol) {
    return active() && op.current === key && validId(id) && joinedHeaders()["X-WildBench-Library"] === library;
  }
  function reset() {
    op.current = null;
    setFile(undefined);
    setState(undefined);
    setBusy("");
    setSelected([]);
    setAck(false);
    setMessage("");
    if (fileInput.current) fileInput.current.value = "";
  }
  async function read(key: symbol) {
    if (!current(key)) throw new Error("请回原作品重新核对。");
    const result = await fetch(path, { headers: joinedHeaders(), cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!result.ok) throw new Error("无法读取当前版本与审阅记录。");
    const data: ReviewState = await result.json();
    return verify(data, record);
  }

  async function preview(input?: File) {
    if (busy === "write") return;
    reset();
    const key = Symbol();
    op.current = key;
    setBusy("read");
    try {
      let review: OfflineReview | undefined;
      if (input) {
        if (input.size > 512 * 1024) throw new RangeError("批注文件不能超过 512 KiB。");
        const text = await readDocumentFile(input);
        review = readOfflineReview(JSON.parse(text));
        if (review.snapshotSha256 !== digest || review.version !== version) {
          throw new Error("批注的快照摘要或发布版本与当前选择不符，未导入。");
        }
      }
      const result = await read(key);
      if (!current(key)) return;
      if (review) planReview(result, review);
      setState(result);
      setFile(review);
      setMessage(review ? "仅预览，未写入。请逐条核对并选择。" : "本期已接收 " + result.accepted.length + " 条批注。");
    } catch (error) {
      if (current(key)) setMessage(error instanceof Error && !(error instanceof SyntaxError)
        ? error.message : "无法读取批注，请检查 UTF-8 JSON 文件。");
    } finally {
      if (op.current === key) { op.current = null; setBusy(""); }
    }
  }

  async function apply() {
    if (busy || op.current || !file || !state || !ack || !selected.length || !active()) return;
    if (hasUnsavedChanges()) return setMessage("请先处理未保存的编辑，再确认批注。");
    const subset = readOfflineReview({ ...file, annotations: file.annotations.filter(note => selected.includes(note.id)) });
    if (planReview(state, subset).some(note => note.status !== "ready")) return;
    const key = Symbol();
    op.current = key;
    if (!current(key)) { op.current = null; return; }
    const release = warnUntilSaved();
    lock(true);
    setBusy("write");
    setAck(false);
    setMessage("");
    try {
      // No automatic POST retry. A lost acknowledgement is reconciled by a
      // GET against the very same work, version, digest and selected note IDs.
      const response = await fetch(path, { method: "POST", headers: { ...joinedHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ library, id, baseVersion: state.head, review: subset }),
        cache: "no-store", signal: AbortSignal.timeout(15000) }).catch(() => null);
      if (!current(key)) return;
      if (response && response.status >= 400 && response.status < 500) {
        setFile(undefined);
        setState(undefined);
        setMessage(response.status === 409 ? "现稿版本或批注已变，旧确认失效。请重新预览。" : "未接收，请核对所选作品与批注。");
        return;
      }
      const result = await read(key);
      if (!current(key)) return;
      const accepted = planReview(result, subset);
      if (accepted.some(item => item.status !== "accepted")) throw new Error("未核实");
      setState(result);
      setMessage("回读已接收 " + accepted.length + " 条，当前作品 v" + result.head + "。关闭后请刷新作品目录。");
    } catch {
      if (current(key)) {
        setState(undefined);
        setFile(undefined);
        setMessage("尚未核实接收结果。请查询本期已接收批注，再决定是否重试。");
      }
    } finally {
      release();
      lock(false);
      if (op.current === key) { op.current = null; setSelected([]); setBusy(""); }
    }
  }

  return <section id="publication-review" aria-label="导入离线批注">
    <h3>导入离线批注 · 发布 v{version}</h3>
    <p>工作库 {library} · 作品 {id}</p>
    <p>同一份公开快照可能有不同副本。批注只带快照摘要和版本，请核对当前作品 ID。接收只新增批注修订，不改成绩。</p>
    <label>选择批注 JSON <input type="file" id="publication-review-file" ref={fileInput} accept=".json,application/json"
      style={{ maxWidth: "100%" }} disabled={busy === "write"} onChange={event => {
        const next = event.target.files?.[0];
        if (next) void preview(next);
      }} /></label>
    <div className={styles.controls}>
      <button type="button" id="publication-review-history" disabled={!!busy} onClick={() => void preview()}>查询本期已接收批注</button>
      <button type="button" id="publication-review-cancel" disabled={busy === "write"} onClick={() => {
        reset(); fileInput.current?.focus();
      }}>取消预览</button>
    </div>
    <p role="status" id="publication-review-feedback">{busy === "write" ? "正在接收并核对…" : busy ? "正在核对…" : message}</p>
    {state && <p>快照 v{version} · 现稿 v{state.head}{state.head !== version && " · 版本不同，请核对现稿变更。"}</p>}
    {state && !file && state.accepted.map(note => <div key={note.id} data-history-note={note.id}>
      <strong>v{note.revision} · {note.rowId} · {note.id}</strong><p style={{ whiteSpace: "pre-wrap" }}>{note.text}</p>
    </div>)}
    {state && file && <>
      {choices.map(note => <div key={note.id} data-review-id={note.id} data-review-status={note.status}>
        <label><input type="checkbox" data-review-select={note.id} checked={selected.includes(note.id)}
          disabled={!!busy || note.status !== "ready"} onChange={event => {
            setSelected(event.target.checked ? [...selected, note.id] : selected.filter(x => x !== note.id));
            setAck(false);
          }} /> {note.label} · {note.rowId} · {labels[note.status]}</label>
        <p style={{ whiteSpace: "pre-wrap" }}>{note.text}</p>
      </div>)}
      <p>接收批注需要库格式 10 或更高。低于 10 时，确认接收会升级；请先整库备份，旧程序可能无法打开升级后的库。</p>
      <label><input type="checkbox" id="publication-review-ack" checked={ack} disabled={!!busy || !selected.length}
        onChange={e => setAck(e.target.checked)} /> 已核对当前目标和差异，保留 v{state.head}，另建修订</label>
      <div className={styles.controls}><button id="publication-review-apply" type="button" disabled={!ack || !!busy || !selected.length}
        onClick={event => { if (event.detail < 2) void apply(); }}>确认接收 {selected.length} 条批注</button></div>
    </>}
  </section>;
}
