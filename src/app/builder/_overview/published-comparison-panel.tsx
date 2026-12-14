import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { RankingDataset } from "../../../shared/ranking";
import { useJoinedLibrary } from "../work-session";
import { hasIdentityChange, hasMeasurementEdit } from "../../../shared/score-measurement";
import { serviceLabel } from "../_leaderboards/ranking-filters-data";
import { comparisonLimit, comparisonOptions, comparisonScope, comparisonSlots, readComparison,
  type ComparisonOption } from "./published-comparison";
import type { PublishedModel } from "./ranking-overview-data";
import styles from "./published-comparison-panel.module.css";

interface Props {
  dataset: RankingDataset;
  rows: readonly PublishedModel[];
  busy: boolean;
}
interface Loaded {
  rows: Props["rows"];
  dataset: RankingDataset;
  options: ComparisonOption[];
  raw: string | null;
  tokens: string[];
}

function guard(event: KeyboardEvent<HTMLButtonElement>) {
  if ((event.key === "Enter" || event.key === " ") &&
      (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
}

function label(row: PublishedModel) {
  const record = row.originalMeasurement?.evaluation;
  return [serviceLabel(row), row.provider, record?.reasoningEffort, record?.datasetVersion, record?.date]
    .filter(Boolean).join(" · ");
}

function Values({ row, dataset }: { row: PublishedModel; dataset: RankingDataset }) {
  const origin = row.originalMeasurement;
  const record = origin?.evaluation;
  const edited = hasIdentityChange(row) || hasMeasurementEdit(row);
  return <>
    <h4>{row.name}</h4>
    <p>{[row.provider, row.endpoint, row.serviceTier].filter(Boolean).join(" · ")}</p>
    {record && <p>原测 · {record.modelVersion}{record.reasoningEffort && " · " + record.reasoningEffort}</p>}
    <strong>{dataset.metric}：{row.score}</strong>
    {(dataset.costLabel || row.cost !== null) && <p>{dataset.costLabel ?? "副轴"}：{row.cost ?? "缺测"}</p>}
    {edited && origin && <p>当前记录有修改 · 原测 {origin.score}</p>}
    {record && <p>{record.dataset} · {record.datasetVersion} · {record.task} · {record.date}</p>}
    <p>来源：{origin?.source ?? dataset.source}</p>
  </>;
}

function Picks({ rows, dataset, busy, scope }: Props & { scope: string }) {
  const picker = useRef<HTMLSelectElement>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [selected, setSelected] = useState("");
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    comparisonOptions(scope, dataset, rows).then(options => {
      if (!active) return;
      const raw = localStorage.getItem(scope);
      const tokens = readComparison(raw);
      setLoaded({ rows, dataset, options, tokens, raw });
      setFailed(false);
      setSelected("");
      setNotice("");
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [scope, dataset, rows]);
  if (failed) return <p role="status">无法核对本机对比记录，请检查浏览器存储。原记录未修改。</p>;
  if (!loaded || loaded.rows !== rows || loaded.dataset !== dataset) return <p role="status">正在核对模型身份…</p>;

  const { options, tokens } = loaded;
  const slots = comparisonSlots(options, tokens);
  const missing = slots.filter(item => !item.row).length;
  const full = tokens.length >= comparisonLimit;
  const labels = options.map(item => label(item.row));
  const counts = new Map<string, number>();
  for (const name of labels) counts.set(name, (counts.get(name) ?? 0) + 1);
  const chosen = options.find(item => item.token === selected && !tokens.includes(selected));

  function commit(current: Loaded, next: string[]) {
    if (busy) return;
    try {
      if (localStorage.getItem(scope) !== current.raw) {
        setNotice("其他页面已更新选择，请收起后重开。");
        return;
      }
      const raw = JSON.stringify(next);
      localStorage.setItem(scope, raw);
      setLoaded({ ...current, raw, tokens: next });
      setSelected("");
      setNotice("");
      picker.current?.focus({ preventScroll: true });
    } catch {
      setNotice("本机存储不可用，本次选择未更改。");
    }
  }

  return <>
    <div className={styles.controls}>
      <select ref={picker} id="builder-multi-picker" aria-label="选择要比较的配置" disabled={busy}
        value={selected} onChange={event => setSelected(event.currentTarget.value)}>
        <option value="">从当前名单选择</option>
        {options.map(({ token, row }, index) => <option key={token} data-row-id={row.rowId}
          value={token} disabled={tokens.includes(token)}>
          {labels[index]}{(counts.get(labels[index]) ?? 0) > 1 && row.rowId && " · " + row.rowId}
        </option>)}
      </select>
      <button type="button" id="builder-multi-add" disabled={busy || !chosen || full} onKeyDown={guard}
        onClick={event => { if (event.detail < 2 && chosen && !full) commit(loaded, [...tokens, chosen.token]); }}>加入</button>
    </div>
    <p role="status" id="builder-multi-status">
      已选 {tokens.length}/{comparisonLimit} · {full ? "已达上限，请先移除一项。" :
        tokens.length < 2 ? "至少选择两项。" : "按选择顺序并排显示，不计算跨口径差值。"}
      {missing > 0 && <> {missing} 项不在当前名单或身份已变，保留原位。</>}
      {options.length !== rows.length && " 已排除隐藏或无法唯一识别的项。"}
      {notice && " " + notice}
    </p>
    <ol className={styles.items} id="builder-multi-items">
      {slots.map(({ token, row }, index) => <li key={token} data-slot={index + 1} data-token={token}
        data-state={row ? "ok" : "missing"} data-row-id={row?.rowId}>
        <div><span>第 {index + 1} 项</span>
          <button type="button" disabled={busy} aria-label={"移除第 " + (index + 1) + " 项"} onKeyDown={guard}
            onClick={event => { if (event.detail < 2) commit(loaded, tokens.filter(id => id !== token)); }}>移除</button>
        </div>
        {row ? <Values row={row} dataset={dataset} /> : <p>缺项 · 请核对筛选条件或原配置。</p>}
      </li>)}
    </ol>
  </>;
}

export function PublishedComparisonPanel({ boardId, shared, ...props }: Props & { boardId: string; shared: boolean }) {
  const library = useJoinedLibrary();
  const scope = comparisonScope(library?.identity.id ?? null, boardId, shared);
  const [open, setOpen] = useState(false);
  return <section data-export-exclude="true" className={styles.panel} aria-label="同屏比较">
    <button type="button" id="builder-multi-toggle" aria-expanded={open} aria-controls="builder-multi-panel"
      onClick={event => { if (event.detail < 2) setOpen(!open); }} onKeyDown={guard}>
      {open ? "收起同屏比较" : "同屏比较 · 2–8 项"}
    </button>
    <div hidden={!open} id="builder-multi-panel">
      <p>按榜单保留在本浏览器，不写入作品。</p>
      {open && <Picks key={scope} {...props} scope={scope} />}
    </div>
  </section>;
}
