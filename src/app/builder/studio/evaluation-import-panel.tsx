import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { previewEvaluationImport, type EvaluationMapping, type EvaluationTable } from "../../../shared/evaluation-import";
import { possibleEvaluationAdditions } from "../../../shared/evaluation-quantities";
import { matchEvaluationRows, unresolved, type EvaluationMatch } from "../../../shared/evaluation-match";
import type { WorkSnapshot, WorkSummary } from "../../../shared/work-library";
import { EvaluationBatchPanel } from "./evaluation-batch-panel";
import type { HistoryReceipt } from "./work-history-client";
import { EvaluationQuantities } from "./evaluation-quantities";
import { readEvaluationTarget } from "./evaluation-target";
import { joinedHeaders } from "../work-session-headers";
import { readEvaluationFile } from "./evaluation-file";
import panel from "./work-history-panel.module.css";
import styles from "./evaluation-import-panel.module.css";

const columns = [
  ["modelId", "模型标识", true], ["endpoint", "端点", false], ["effort", "推理档位", false],
  ["score", "得分", true], ["latencyMs", "耗时（原值）", true], ["source", "来源", true],
] as const;
type Rows = ReturnType<typeof previewEvaluationImport>;
const pageSize = 30;

function Preview({ rows, matches, candidates, added, toggle }: {
  rows: Rows; matches?: EvaluationMatch[]; candidates?: Set<string>; added: Set<string>; toggle: (id: string) => void;
}) {
  const [page, setPage] = useState(0);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => { region.current?.focus(); }, []);
  const first = page * pageSize;
  const last = Math.min(first + pageSize, rows.length);
  return <>
    <p role="status">只读预览 · 共 {rows.length} 条，显示第 {first + 1}–{last} 条。
      {matches && <>命中 {matches.filter(item => item.status === "matched").length} 条，拟新增 {added.size} 条。</>}</p>
    <div ref={region} className={styles.sheet} role="region" aria-label="预览表，可左右滚动" tabIndex={0}>
      <table id="evaluation-result">
        <caption>评测记录 · 原文件顺序</caption>
        <thead><tr>{matches && <th scope="col">目标行</th>}{columns.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
        <tbody>{rows.slice(first, last).map((row, i) => <tr key={first + i} data-record={first + i + 1}
          data-match={matches?.[first + i].status} data-row-id={matches?.[first + i].rowId}>
          {matches && <td data-field="match">{candidates?.has(row.modelId) ?
            <label><input type="checkbox" data-add-id={row.modelId} checked={added.has(row.modelId)}
              onChange={() => toggle(row.modelId)} /> 预览新增 <bdi>{row.modelId}</bdi></label> :
            matchLabel(matches[first + i])}</td>}
          {columns.map(([key]) => <td key={key} data-field={key}>
            {row[key] ?? (key === "endpoint" || key === "effort" ? "未映射" : matches ? "空值（见下方状态）" : "缺测")}
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>
    {rows.length > pageSize && <div className={panel.controls}>
      <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>上一页</button>
      <button type="button" disabled={last >= rows.length} onClick={() => setPage(page + 1)}>下一页</button>
    </div>}
  </>;
}

function matchLabel(match: EvaluationMatch) {
  return match.status === "matched" ? <>已匹配 · <bdi>{match.rowId}</bdi></> :
    <>待核对 · {unresolved[match.status]}</>;
}

type Source = EvaluationTable & { fileDigest: string };
type PanelProps = { library: string; list: WorkSummary[] };

function TargetPreview({ library, list, rows, table, mapping }: PanelProps & {
  rows: Rows; table: Source; mapping: EvaluationMapping;
}) {
  const [selected, setSelected] = useState("");
  const [added, setAdded] = useState<Set<string>>(() => new Set());
  const [work, setWork] = useState<WorkSnapshot>();
  const [issue, setIssue] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const matches = useMemo(() => work && matchEvaluationRows(rows, work.body.dataset.models), [rows, work]);

  const candidates = useMemo(() => work && possibleEvaluationAdditions(rows, work.body.dataset.models), [rows, work]);
  const choices = useMemo(() => rows.flatMap(row => added.has(row.modelId) && row.endpoint && row.effort ?
    [{ rowId: row.modelId, endpoint: row.endpoint, effort: row.effort }] : []), [rows, added]);

  function toggle(id: string) {
    setAdded(previous => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  async function select(id: string) {
    request.current?.abort();
    setSelected(id);
    setAdded(new Set());
    setWork(undefined);
    setIssue("");
    if (!id) return;
    const found = list.filter(item => item.id === id);
    if (found.length !== 1) return setIssue("作品 ID 有歧义，请刷新目录。");
    const controller = new AbortController();
    request.current = controller;
    try {
      const snapshot = await readEvaluationTarget(library, found[0], controller.signal);
      if (!controller.signal.aborted && joinedHeaders()["X-WildBench-Library"] === library) setWork(snapshot);
    } catch {
      if (!controller.signal.aborted) setIssue("无法核实这份单榜及版本。请检查工作库和目录后重新选择。");
    }
  }

  return <>
    <div className={styles.mapping}>
      <label htmlFor="evaluation-target">核对目标单榜
        <select id="evaluation-target" value={selected} onChange={event => void select(event.target.value)}>
          <option value="">仅预览文件</option>
          {list.map(item => <option key={item.id} value={item.id}>
            {item.id} · v{item.version} · {item.title}
          </option>)}
        </select>
      </label>
    </div>
    <p>请用目标单榜的行 ID 作为模型标识，并映射端点和推理档位。不会按名称、版本号或行序补选。</p>
    {issue ? <p role="alert" id="evaluation-target-error">{issue}</p> :
      selected && <p role="status" id="evaluation-target-status">{work ?
        work.body.dataset.title + " · " + work.id + " · v" + work.version : "正在核对目标版本…"}</p>}
    {!!candidates?.size && <p>未见的行 ID 仅能逐条勾选预览新增。请先核实文件中的端点与推理档位。</p>}
    <Preview rows={rows} matches={matches} candidates={candidates} added={added} toggle={toggle} />
    <EvaluationQuantities key={JSON.stringify([selected, work?.version, ...added])}
      target={list.find(item => item.id === selected)} choices={choices} library={library} rows={rows} work={work} matches={matches} table={table} mapping={mapping} />
  </>;
}

/** File contents stay in memory. A chosen target uses GET only; no recent-open update. */
export function EvaluationImportPanel({ library, list, locked, afterRecovery }: PanelProps & {
  locked: boolean;
  afterRecovery: (work: WorkSummary, receipt: HistoryReceipt) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<symbol | null>(null);
  const [name, setName] = useState("");
  const [reading, setReading] = useState(false);
  const [issue, setIssue] = useState("");
  const [table, setTable] = useState<Source>();
  const [mapping, setMapping] = useState<EvaluationMapping>({});
  const [rows, setRows] = useState<Rows>();
  const [generation, setGeneration] = useState(0);
  const targets = list.filter(item => item.kind === "ranking" && item.trashed === false);
  const previewKey = JSON.stringify([generation, ...targets.map(item => [item.id, item.version])]);
  const joined = useCallback(() => !!library && joinedHeaders()["X-WildBench-Library"] === library, [library]);

  const reset = useCallback(() => {
    request.current = null;
    setReading(false);
    setName("");
    setTable(undefined);
    setMapping({});
    setRows(undefined);
    setIssue("");
    if (input.current) input.current.value = "";
  }, []);

  const cancel = useCallback(() => {
    reset();
    setOpen(false);
    modal.current?.close();
    trigger.current?.focus({ preventScroll: true });
  }, [reset]);

  useEffect(() => {
    const leave = () => { if (modal.current?.open) cancel(); };
    const check = () => { if (!joined()) leave(); };
    window.addEventListener("pagehide", leave);
    window.addEventListener("focus", check);
    return () => {
      request.current = null;
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("focus", check);
    };
  }, [cancel, joined]);

  async function choose(file?: File) {
    reset();
    if (!modal.current?.open || !joined()) return cancel();
    if (!file) return;
    const token = Symbol();
    request.current = token;
    const current = () => request.current === token && !!modal.current?.open && joined();
    setName(file.name);
    setReading(true);
    try {
      const parsed = await readEvaluationFile(file, current);
      if (parsed && current()) setTable(parsed);
    } catch (error) {
      if (current()) setIssue(error instanceof Error ? error.message : "文件读取失败，请重新选择。");
    } finally {
      if (request.current === token) {
        request.current = null;
        setReading(false);
        if (!joined()) cancel();
      }
    }
  }

  function preview() {
    if (!modal.current?.open || !joined()) return cancel();
    if (!table || request.current) return;
    setRows(undefined);
    setIssue("");
    try {
      setRows(previewEvaluationImport(table, mapping));
      setGeneration(previous => previous + 1);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "请核对所选字段。");
    }
  }

  return <>
    <button type="button" ref={trigger} id="center-evaluation-import" aria-haspopup="dialog" onClick={event => {
      if (event.detail > 1 || !joined() || modal.current?.open) return;
      reset();
      setOpen(true);
      modal.current?.showModal();
      input.current?.focus({ preventScroll: true });
    }}>外部评测 · CSV / JSON 批量更新</button>
    <dialog ref={modal} className={panel.panel} id="evaluation-dialog" aria-labelledby="evaluation-heading"
      aria-describedby="evaluation-policy" data-export-exclude="true"
      onCancel={event => {
        event.stopPropagation();
        if (event.target === event.currentTarget) { event.preventDefault(); if (!writing) cancel(); }
      }}
      onKeyDownCapture={event => {
        if ((event.key === "Enter" || event.key === " ") && (event.repeat || event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229)) { event.preventDefault(); event.stopPropagation(); }
      }}>
      <div className={panel.top}>
        <h2 id="evaluation-heading">外部评测 · 预检与批次</h2>
        <button type="button" id="evaluation-cancel" disabled={writing} onClick={cancel}>关闭并清空预览</button>
      </div>
      <div className={panel.content}>
        <p id="evaluation-policy">预览只在本页读取文件，不打开来源链接，不写入。更换文件会保留已加入批次的选择；关闭清空未提交项，不撤回已提交操作。</p>
        <label htmlFor="evaluation-file">选择 CSV 或 JSON 文件</label>
        <input ref={input} className={styles.file} id="evaluation-file" disabled={writing} type="file" accept=".csv,.json"
          aria-describedby="evaluation-help" onChange={event => void choose(event.currentTarget.files?.[0])} />
        <p id="evaluation-help">UTF-8，最多 1 MiB、2,000 条、64 列。CSV 首行是列名；JSON 使用扁平对象数组。</p>
        {name && <p id="evaluation-filename" role="status">{name} · {reading ? "读取中…" :
          table ? table.rows.length + " 条，请逐列选择映射。" : "未读取"}</p>}
        {table && <>
          <div className={styles.mapping}>
            {columns.map(([field, label, required]) => <label key={field} htmlFor={"evaluation-map-" + field}>
              {label}（{required ? "必选" : "可选"}）
              <select id={"evaluation-map-" + field} disabled={writing} aria-required={required} value={mapping[field] ?? ""}
                onChange={event => {
                  if (!joined()) return cancel();
                  setMapping({ ...mapping, [field]: event.target.value });
                  setRows(undefined);
                  setIssue("");
                }}>
                <option value="">{required ? "请选择列" : "不映射"}</option>
                {table.headings.map((column, index) => <option key={column} value={column}>{index + 1} · {column}</option>)}
              </select>
            </label>)}
          </div>
          <p>预览保留原值；请在预览下方声明原单位、方向和参评状态。未映射状态时，CSV 空数值、JSON null 视为缺测；0 是有效数值。</p>
          {table.format === "json" && <p>JSON 行号按记录从 1 计，列号按字段首次出现的顺序计。</p>}
        </>}
        {open && <EvaluationBatchPanel library={library} list={targets} locked={locked} writing={setWriting}
          afterRecovery={afterRecovery} clearPreview={reset}>
        {rows && table && <TargetPreview key={previewKey} table={table} mapping={mapping} rows={rows} library={library} list={targets} />}
        </EvaluationBatchPanel>}
      </div>
      <div className={panel.bottom}>
        {issue && <p role="alert" id="evaluation-error">{issue}</p>}
        <button type="button" id="evaluation-preview" disabled={!table || reading || writing}
          onClick={event => { if (event.detail < 2) preview(); }}>预览映射结果</button>
      </div>
    </dialog>
  </>;
}
