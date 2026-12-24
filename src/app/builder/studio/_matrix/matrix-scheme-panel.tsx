import { readDocumentFile } from "../../../../shared/document-text";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { numericText, parseDecimalNumber } from "../../../../shared/ranking-number";
import { downloadJson } from "../../download-json";
import motion from "../../motion.module.css";
import { retainDialogEntrance } from "../../dialog-entry-motion";
import { warnUntilSaved } from "../../use-unsaved-warning";
import { createSchemeWork, type SchemeSource } from "./create-scheme-work";
import {
  applyMatrixScheme, initialMatrixScheme, matchMatrixScheme, maxSchemeBytes,
  previewMatrixScheme, readMatrixScheme, serializeMatrixScheme, type MatrixScheme,
} from "./matrix-scheme";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import controls from "../../builder.module.css";
import styles from "./matrix-scheme-panel.module.css";

interface Props {
  visuals: MatrixVisuals;
  source: SchemeSource;
  blocked: boolean;
  current: (source: SchemeSource) => boolean;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "无法核对评分方案，请检查后重试。";
}

function check(visuals: MatrixVisuals, form: MatrixScheme, weights: string[]) {
  try {
    const scheme = { ...form, columns: form.columns.map((column, i) => {
      const weight = parseDecimalNumber(numericText(weights[i]));
      if (weight === null) throw new RangeError(column.label + "：请输入完整的权重。");
      return { ...column, weight };
    }) };
    const preview = previewMatrixScheme(visuals.draft, visuals.presentation, scheme);
    if (preview.publication.weightedRows.some(row => row.weightedScore !== null && !Number.isFinite(row.weightedScore))) {
      throw new RangeError("得分超出数值范围，请核对原值和权重。");
    }
    return { scheme, preview };
  } catch (error) {
    return { issue: message(error) };
  }
}

function guard(event: KeyboardEvent<HTMLButtonElement>) {
  if ((event.key === "Enter" || event.key === " ") &&
      (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
}

function editing() {
  return !!document.activeElement?.closest("input, textarea, [contenteditable=true], [role=textbox]");
}

function protect(event: MouseEvent<HTMLButtonElement>) {
  if (editing()) event.preventDefault();
}

function points(value: number) {
  const rounded = Number(value.toPrecision(8));
  return rounded === value ? String(value) : "≈" + rounded;
}

type Selection = { opening: number; source: SchemeSource; draft: MatrixVisuals["draft"]; initial: MatrixScheme };
type Result = Awaited<ReturnType<typeof createSchemeWork>>;

export function MatrixSchemePanel({ visuals, source, blocked, current }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Native close events may arrive after this same dialog is reopened.
  // Scope temporary controls to the confirmed open, not the DOM lifetime.
  const opening = useRef(0);
  const releaseEntrance = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => () => releaseEntrance.current?.(), []);
  const trigger = useRef<HTMLButtonElement>(null);
  const [choice, select] = useState<Selection | null>(null);
  const [notice, warn] = useState("");
  const busy = useRef(false);
  const active = !blocked && choice && choice.draft === visuals.draft && choice.source.library === source.library &&
    choice.source.id === source.id && choice.source.version === source.version && choice.source.raw === source.raw ? choice : null;
  useLayoutEffect(() => {
    if (!active) dialog.current?.close();
  }, [active]);

  function open(event: MouseEvent<HTMLButtonElement>) {
    if (blocked || event.detail > 1 || !dialog.current || dialog.current.open) return;
    if (editing()) return warn("请先结束原矩阵的输入。");
    if (!current(source)) return warn("请先核对原矩阵的保存状态。");
    try {
      const initial = initialMatrixScheme(visuals.draft, "新评分方案");
      warn("");
      event.currentTarget.focus({ preventScroll: true });
      dialog.current.showModal();
      select({ opening: ++opening.current, initial, source, draft: visuals.draft });
      releaseEntrance.current?.();
      releaseEntrance.current = retainDialogEntrance(dialog.current);
    } catch (error) { warn(message(error)); }
  }

  return <>
    <button type="button" id="studio-scheme-open" className={controls.iconBtn} data-export-exclude="true"
      disabled={blocked} aria-haspopup="dialog" ref={trigger} onPointerDown={protect} onMouseDown={protect}
      title={blocked ? "请先保存原矩阵并核对待稿" : "试算并另建矩阵，不改原稿"} onKeyDown={guard} onClick={open}>评分方案</button>
    {notice && <small role="status">{notice}</small>}
    <dialog ref={dialog} id="studio-scheme-dialog" className={styles.panel + " " + motion.dialogEnter}
      data-export-exclude="true" aria-labelledby="studio-scheme-title"
      onCancel={event => { if (busy.current) event.preventDefault(); }}
      onClose={event => {
        if (event.currentTarget.open) return;
        releaseEntrance.current?.();
        releaseEntrance.current = undefined;
        select(null);
        if (active && document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
      }}>
      <header>
        <h2 id="studio-scheme-title">评分方案</h2>
        <button type="button" id="studio-scheme-close" onKeyDown={guard}
          onClick={() => { if (!busy.current) dialog.current?.close(); }}>关闭</button>
      </header>
      {active && <SchemeEditor key={active.opening} selection={active} visuals={visuals} setBusy={value => { busy.current = value; }}
        isCurrent={() => !!dialog.current?.open && current(active.source)} />}
    </dialog>
  </>;
}

function SchemeEditor({ selection, visuals, setBusy, isCurrent }: {
  selection: Selection; visuals: MatrixVisuals; setBusy: (value: boolean) => void; isCurrent: () => boolean;
}) {
  const { initial, draft, source } = selection;
  const [form, setForm] = useState(initial);
  const [weights, setWeights] = useState(() => initial.columns.map(c => String(c.weight)));
  const [issue, setIssue] = useState("");
  const [receipt, setReceipt] = useState("");
  const [pending, setPending] = useState("");
  const [result, setResult] = useState<Result>();
  const live = useRef(false);
  const lock = useRef(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const checked = check(visuals, form, weights);
  const preview = issue ? undefined : checked.preview;
  const error = issue || checked.issue;

  function edit(next: MatrixScheme, values = weights) {
    setIssue("");
    setReceipt("");
    setResult(undefined);
    setForm(next);
    setWeights(values);
  }
  function valid() {
    return live.current && isCurrent();
  }
  async function run(kind: "import" | "create", action: () => Promise<void>) {
    if (lock.current || !valid()) return;
    // The request can outlive the dialog. Only its own finally releases this guard.
    const stopWarning = kind === "create" ? warnUntilSaved() : undefined;
    lock.current = true;
    setBusy(true);
    setReceipt("");
    setPending(kind === "create" ? "正在核对原稿和新作品，请稍候…" : "正在核对方案…");
    setResult(undefined);
    try {
      await action();
    } catch (error) {
      if (live.current) {
        if (kind === "create") setReceipt(message(error));
        else setIssue("未应用导入文件，保留原输入。" + message(error));
      }
    } finally {
      stopWarning?.();
      lock.current = false;
      setBusy(false);
      if (live.current) setPending("");
    }
  }
  function load(file: File) {
    void run("import", async () => {
      if (file.size > maxSchemeBytes) throw new RangeError("评分方案不能超过 64 KiB。");
      const text = await readDocumentFile(file);
      const scheme = matchMatrixScheme(draft, readMatrixScheme(text));
      if (valid()) edit(scheme, scheme.columns.map(column => String(column.weight)));
    });
  }
  function create(event: MouseEvent<HTMLButtonElement>) {
    const { scheme } = checked;
    if (!scheme || !preview || result || event.detail > 1) return;
    void run("create", async () => {
      const target = await createSchemeWork(source, applyMatrixScheme(draft, scheme), valid);
      if (valid()) setResult(target);
    });
  }

  return <>
    <div className={styles.body} aria-busy={!!pending}>
      <p>{draft.spec.title} · v{source.version}。在「基准与权重」中定义维度。此处只试算，关闭即放弃临时设置。</p>
      <fieldset disabled={!!pending}>
        <label>方案名<input id="studio-scheme-name" maxLength={100} value={form.name}
          onChange={event => edit({ ...form, name: event.currentTarget.value })} /></label>
        <label>导入方案 JSON<input type="file" accept=".json,application/json" id="studio-scheme-import"
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) load(file);
          }} /></label>
        <label className={styles.toggle}><input id="studio-scheme-complete" type="checkbox" checked={form.completeOnly}
          onChange={event => edit({ ...form, completeOnly: event.currentTarget.checked })} />仅完整记录计分</label>
        {form.columns.map((column, i) => {
          const view = preview?.columns[i];
          const range = view?.range;
          return <section key={column.id} data-scheme-column={i} data-column-id={column.id}
            data-range-min={range?.min} data-range-max={range?.max} data-measured={view?.measured}
            data-possible={view?.possible} data-counted={view?.counted}>
            <h3>{column.label} · {column.unit ?? (column.format === "usd" ? "USD" : column.format === "percent" ? "%" : "数值")}</h3>
            {column.role === "score" ? <div className={styles.line}>
              <label>方向<select id={"studio-scheme-direction-" + i} aria-label={column.label + "方向"} value={column.better}
                onChange={event => {
                  const better = event.currentTarget.value === "lower" ? "lower" : "higher";
                  edit({ ...form, columns: form.columns.map((c, j) => j === i ? { ...c, better } : c) });
                }}>
                <option value="higher">越高越好</option><option value="lower">越低越好</option>
              </select></label>
              <label>权重<input id={"studio-scheme-weight-" + i} aria-label={column.label + "权重"}
                type="text" inputMode="decimal" value={weights[i]}
                onChange={event => edit(form, weights.map((v, j) => j === i ? event.currentTarget.value : v))} /></label>
            </div> : <p>统计信息，不计分</p>}
            {view && <p>已测 {view.measured}/{view.possible} · 计入 {view.counted}
              {range ? " · 原值范围 " + range.min + " 至 " + range.max : " · 无计分范围"}</p>}
          </section>;
        })}
      </fieldset>
      {preview && <section>
        <h3>试算 · {preview.publication.isNormalizedWeighted ? "归一化 0–100" : "原值直算"} · 已计分 {preview.publication.rankedRows.length}/{preview.publication.weightedRows.length}</h3>
        {preview.publication.weightedRows.map(({ originalIndex, weightedScore, measured, possible }) =>
          <p key={originalIndex} data-scheme-row-id={draft.rowIds?.[preview.publication.visibleIndices[originalIndex]]}
            data-score={weightedScore ?? ""} data-measured={measured} data-possible={possible}>
            {visuals.previewLabels[originalIndex]} · <strong>{weightedScore === null ? "未计分" : points(weightedScore)}</strong> · 覆盖 {measured}/{possible}
          </p>)}
      </section>}
      <p>方案文件不含行数据。新作品会复制原矩阵的全部行（含隐藏行），保留原稿。相同原版本与方案只建一次。</p>
    </div>
    <footer>
      {pending ? <p role="status">{pending}</p> : (error || receipt) ? <p role="alert" id="studio-scheme-issue">{error || receipt}</p> :
        result && <p role="status" id="studio-scheme-result" data-work-id={result.id} data-version={result.version}>
          已核对新作品 {result.id} · v{result.version}。{result.sourceChanged && "原矩阵已被更新或移出目录。"}关闭后请刷新矩阵目录。
        </p>}
      <div className={styles.actions}>
        <button id="studio-scheme-export" type="button" onKeyDown={guard} disabled={!!pending || !preview}
          onClick={event => {
            if (checked.scheme && preview && valid() && event.detail < 2) downloadJson(serializeMatrixScheme(checked.scheme), "matrix-scheme.json");
          }}>导出方案</button>
        {!draft.rowIds && <span>无行标识，仅支持导出方案</span>}
        <button id="studio-scheme-create" type="button" onKeyDown={guard}
          disabled={!!pending || !preview || !!result || !draft.rowIds} onClick={create}>{receipt ? "核对并重试" : "另建矩阵"}</button>
      </div>
    </footer>
  </>;
}
