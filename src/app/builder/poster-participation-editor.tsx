import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Pencil, Search, X } from "lucide-react";
import { formatValue, type ChartMeasure, type MetricRow } from "../../shared/charts/chart-spec";
import { parseMatrixCellEdit, type NewMatrixParticipant } from "./matrix-store";
import { ModelCapsuleContent } from "./model-capsule-editor";
import { ModelLibraryPicker } from "./model-library-picker";
import type { ModelIdentity } from "../../shared/catalog/model-preset-entries";
import { ProviderCapsuleField } from "./provider-capsule-picker";
import styles from "./model-library.module.css";
import motion from "./motion.module.css";
import { retainDialogEntrance } from "./dialog-entry-motion";

const fieldPrefix = "studio-matrix-poster-participants";
const pageSize = 12;

interface PosterParticipationEditorProps {
  measure: ChartMeasure;
  metricIndex: number;
  rows: readonly MetricRow[];
  selected: readonly number[] | undefined;
  onClose: () => void;
  onChange: (selected: readonly number[] | null) => Promise<boolean>;
  onAdd: (participant: NewMatrixParticipant) => Promise<boolean>;
  onScoreChange: (row: number, score: number | null) => Promise<boolean>;
}

function readScore(form: HTMLFormElement, format: ChartMeasure["format"]): { value: number | null } | { error: string } {
  const field = form.elements.namedItem("score");
  if (!(field instanceof HTMLInputElement)) throw new TypeError("参评对象表单缺少分数字段。");
  try {
    return { value: parseMatrixCellEdit(field.value, format) };
  } catch (issue) {
    if (!(issue instanceof TypeError || issue instanceof RangeError)) throw issue;
    field.focus();
    return { error: issue.message };
  }
}

function sameIdentity(left: ModelIdentity, right: ModelIdentity): boolean {
  return left.name.trim().toLowerCase() === right.name.trim().toLowerCase()
    && left.provider.trim().toLowerCase() === right.provider.trim().toLowerCase();
}

export function PosterParticipationEditor({ measure, metricIndex, rows, selected, onClose, onChange, onAdd, onScoreChange }: PosterParticipationEditorProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [requestedPage, setRequestedPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [identity, setIdentity] = useState<ModelIdentity>({ name: "", provider: "" });
  const [editingScoreRow, setEditingScoreRow] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const selectedRows = new Set(selected ?? rows.map((_, index) => index));
  const normalizedQuery = query.trim().toLowerCase();
  const candidates = rows.map((row, index) => ({ row, index })).filter(({ row }) =>
    `${row.name} ${row.provider}`.toLowerCase().includes(normalizedQuery));
  const pages = Math.max(1, Math.ceil(candidates.length / pageSize));
  const page = Math.min(requestedPage, pages - 1);
  const visibleCandidates = candidates.slice(page * pageSize, (page + 1) * pageSize);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const releaseEntrance = retainDialogEntrance(dialog);
    dialog.showModal();
    return () => { releaseEntrance(); dialog.close(); };
  }, []);

  function updateQuery(search: string) {
    setQuery(search);
    setRequestedPage(0);
  }

  async function save(action: string, commit: () => Promise<boolean>) {
    setPending(true);
    setError("");
    try {
      const saved = await commit();
      if (!saved) setError(`${action}失败。请重试，或关闭此窗口查看工作台的错误详情。`);
      return saved;
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function toggle(index: number, checked: boolean) {
    const next = rows.flatMap((_, rowIndex) =>
      (rowIndex === index ? checked : selectedRows.has(rowIndex)) ? [rowIndex] : []);
    if (await save("保存参评名单", () => onChange(next)) && !checked && editingScoreRow === index) setEditingScoreRow(null);
  }

  function selectPreset(preset: ModelIdentity) {
    const matches = rows.flatMap((row, index) => sameIdentity(row, preset) ? [index] : []);
    if (matches.length) {
      setAdding(false);
      updateQuery(preset.name);
      if (matches.length === 1 && !selectedRows.has(matches[0])) void toggle(matches[0], true);
      return;
    }
    setError("");
    setIdentity({ name: preset.name, provider: preset.provider });
    setAdding(true);
  }

  async function addParticipant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const name = String(values.get("name") ?? "").trim();
    const provider = String(values.get("provider") ?? "").trim();
    const score = readScore(form, measure.format);
    if ("error" in score || !name || !provider) {
      setError("error" in score ? score.error : "请填写模型 / Agent 名称和厂商。");
      return;
    }
    const duplicate = rows.findIndex(row => sameIdentity(row, { name, provider }));
    if (duplicate >= 0) {
      updateQuery(rows[duplicate].name);
      setAdding(false);
      setError(`「${rows[duplicate].name}」已在矩阵中。${selectedRows.has(duplicate) ? "已有条目可直接改分。" : "请在下方勾选已有条目，再录入分数。"}`);
      return;
    }
    if (await save("新建参评对象", () => onAdd({ name, provider, score: score.value }))) {
      setIdentity({ name: "", provider: "" });
      setAdding(false);
      updateQuery(name);
    }
  }

  async function editScore(event: FormEvent<HTMLFormElement>, index: number) {
    event.preventDefault();
    const score = readScore(event.currentTarget, measure.format);
    if ("error" in score) {
      setError(score.error);
      return;
    }
    if (await save("保存本领域分数", () => onScoreChange(index, score.value))) setEditingScoreRow(null);
  }

  const rosterStatus = selected === undefined ? "默认全部" : selected.length === 0 ? "空名单" : "指定名单";
  const scoreLabel = measure.format === "date" ? "日期" : measure.format === "percent" ? "分数（%）" : measure.format === "usd" ? "分数（USD）" : "分数";
  const scoreType = measure.format === "date" ? "date" : "number";

  return createPortal(<dialog ref={dialogRef} id={`${fieldPrefix}-dialog`} data-export-exclude="true" className={`${styles.dialog} ${styles.posterParticipation} ${motion.dialogEnter}`}
    aria-labelledby={`${fieldPrefix}-title`} onCancel={event => { event.preventDefault(); if (!pending) onClose(); }}>
    <header className={styles.header}>
      <div>
        <h2 id={`${fieldPrefix}-title`}>{measure.label} · 参评对象</h2>
        <small aria-live="polite">{rosterStatus} · {selectedRows.size} 项</small>
      </div>
      <button id={`${fieldPrefix}-close`} type="button" className={styles.close} disabled={pending} aria-label="关闭参评名单" onClick={onClose}><X size={20} /></button>
    </header>
    <div className={styles.filters}>
      <label className={styles.search}>
        <Search size={17} aria-hidden="true" />
        <input id={`${fieldPrefix}-search`} type="search" value={query} aria-label="搜索模型 / Agent 或厂商"
          placeholder="搜索名称或厂商" onChange={event => updateQuery(event.target.value)} autoFocus />
      </label>
      <button id={`${fieldPrefix}-all`} className={styles.customToggle} type="button" disabled={pending || selected === undefined}
        onClick={() => save("恢复默认名单", () => onChange(null))}>默认全部</button>
      <button id={`${fieldPrefix}-none`} className={styles.customToggle} type="button" disabled={pending || selected?.length === 0}
        onClick={async () => { if (await save("清空参评名单", () => onChange([]))) setEditingScoreRow(null); }}>清空名单</button>
      <button id={`${fieldPrefix}-new`} className={styles.customToggle} type="button" aria-expanded={adding} disabled={pending}
        onClick={() => setAdding(!adding)}>新建模型 / Agent</button>
      <button id={`${fieldPrefix}-library`} className={styles.customToggle} type="button" disabled={pending}
        onClick={() => setLibraryOpen(true)}>从模型 / Agent 库添加</button>
    </div>
    <div className={styles.results} aria-busy={pending}>
      {error && <p id={`${fieldPrefix}-error`} className={styles.error} role="alert">{error}</p>}
      {adding && <form className={styles.customForm} onSubmit={addParticipant}>
        <label htmlFor={`${fieldPrefix}-name`}>模型 / Agent 名称</label>
        <input id={`${fieldPrefix}-name`} name="name" value={identity.name} onChange={event => setIdentity({ ...identity, name: event.target.value })} required maxLength={120} disabled={pending} />
        <label htmlFor={`${fieldPrefix}-provider`}>厂商</label>
        <ProviderCapsuleField id={`${fieldPrefix}-provider`} name="provider" value={identity.provider}
          onChange={provider => setIdentity(current => ({ ...current, provider }))} required maxLength={60} disabled={pending} />
        <label htmlFor={`${fieldPrefix}-score`}>{scoreLabel}（选填）</label>
        <input id={`${fieldPrefix}-score`} name="score" type={scoreType}
          step={scoreType === "date" ? undefined : "any"} disabled={pending} />
        <div className={styles.controls}>
          <button id={`${fieldPrefix}-add`} className={styles.customToggle} type="submit" disabled={pending}>新建并仅加入此领域</button>
        </div>
      </form>}
      {candidates.length ? <section className={styles.section} aria-label="已有参评对象">
        <h3>已有模型 / Agent</h3>
        {pages > 1 && <nav className={styles.controls} aria-label="参评对象分页">
          <button id={`${fieldPrefix}-previous`} type="button" disabled={pending || page === 0} onClick={() => setRequestedPage(page - 1)}>上一页</button>
          <span id={`${fieldPrefix}-page`} aria-live="polite">第 {page + 1} / {pages} 页 · {candidates.length} 项</span>
          <button id={`${fieldPrefix}-next`} type="button" disabled={pending || page + 1 >= pages} onClick={() => setRequestedPage(page + 1)}>下一页</button>
        </nav>}
        <ul>{visibleCandidates.map(({ row, index }) => {
          const score = row.values[metricIndex];
          const checked = selectedRows.has(index);
          const editing = checked && editingScoreRow === index;
          const scoreText = score == null ? "未测" : formatValue(score, measure.format);
          return <li key={index} className={styles.modelItem} style={{ flexDirection: "column" }}>
            <div className={styles.model}>
              <input id={`${fieldPrefix}-row-${index}`} type="checkbox" disabled={pending} checked={checked}
                aria-label={`${row.name} · ${row.provider}`} onChange={event => toggle(index, event.target.checked)} />
              <label htmlFor={`${fieldPrefix}-row-${index}`}>
                <ModelCapsuleContent name={row.name} provider={row.provider} showProvider />
              </label>
              {checked ? <button type="button" id={`${fieldPrefix}-edit-score-${index}`} aria-expanded={editing} disabled={pending}
                aria-label={`${row.name} · ${scoreLabel} ${scoreText}，编辑当前领域分数`}
                style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, cursor: "pointer" }}
                onClick={() => { setError(""); setEditingScoreRow(editing ? null : index); }}>
                {scoreText}<Pencil size={12} aria-hidden="true" />
              </button> : null}
            </div>
            {editing && <form className={styles.customForm} onSubmit={event => editScore(event, index)}>
              <label htmlFor={`${fieldPrefix}-score-input-${index}`}>{scoreLabel}（留空为未测）</label>
              <input id={`${fieldPrefix}-score-input-${index}`} name="score" type={scoreType} autoFocus disabled={pending}
                step={scoreType === "date" ? undefined : "any"}
                defaultValue={score == null ? "" : scoreType === "date" ? new Date(score).toISOString().split("T")[0] : score} />
              <div className={styles.controls}>
                <button id={`${fieldPrefix}-score-cancel-${index}`} type="button" disabled={pending} onClick={() => setEditingScoreRow(null)}>取消</button>
                <button id={`${fieldPrefix}-score-save-${index}`} className={styles.customToggle} type="submit" disabled={pending}>保存</button>
              </div>
            </form>}
          </li>;
        })}</ul>
      </section> : <p className={styles.empty} role="status">{normalizedQuery ? "未找到匹配的对象。" : "还没有可选的参评对象。"}</p>}
    </div>
    {libraryOpen && <ModelLibraryPicker mode="matrix" onAdd={selectPreset} onClose={() => setLibraryOpen(false)} />}
  </dialog>, document.body);
}
