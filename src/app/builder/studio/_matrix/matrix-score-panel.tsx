import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { formatExactValue } from "../../../../shared/charts/chart-spec";
import motion from "../../motion.module.css";
import { retainDialogEntrance } from "../../dialog-entry-motion";
import type { WeightedRowResult } from "../../weighted-ranking";
import { matrixScoreBreakdown } from "./matrix-score-breakdown";
import { MatrixWeightPanel } from "./matrix-weight-panel";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import controls from "../../builder.module.css";
import styles from "./matrix-score-panel.module.css";

type Slot = "primary" | "secondary";
type Choice = { opening: number; publication: MatrixVisuals["publication"]; primary: WeightedRowResult; secondary: WeightedRowResult | null };

function rowId({ draft, publication }: MatrixVisuals, target: WeightedRowResult) {
  const source = publication.visibleIndices[target.originalIndex];
  return draft.rowIds?.[source] ?? "source-" + source;
}

function points(value: number) {
  if (!Number.isFinite(value)) return "超出数值范围";
  const rounded = Number(value.toPrecision(8));
  return rounded === value ? String(value) : "≈" + rounded;
}

const reasons = {
  metadata: "统计信息，不计分",
  "zero-weight": "权重为零，不计分",
  incomplete: "记录不全，本行不计分",
  missing: "本项不计分",
};

function ScoreCard({ visuals, target, slot }: { visuals: MatrixVisuals; target: WeightedRowResult; slot: Slot }) {
  const { publication, previewLabels, visibleParticipation, draft } = visuals;
  const { measured, possible, weightedScore, originalIndex } = target;
  const result = matrixScoreBreakdown(publication, target);
  if (!result) return <p role="status">榜单已变更，请重新打开。</p>;
  return <section className={styles.card} data-score-slot={slot} data-row-id={rowId(visuals, target)}
    data-counted-weight={result.countedWeight}>
    <div className={styles.summary}>
      <h3>{previewLabels[originalIndex]}</h3>
      <strong data-score-total={weightedScore ?? ""} title={weightedScore?.toString()}>
        {weightedScore === null ? "未计分" : points(weightedScore)}
      </strong>
      <p>已测 / 计分项 <span data-score-coverage={measured + "/" + possible}>{measured}/{possible}</span>
        {weightedScore !== null && <> · 本行权重和 {result.countedWeight}</>}</p>
      {weightedScore === null && <p>{!possible ? "没有正权重计分项" : !measured ? "没有实测值" : "仅计完整记录"}</p>}
    </div>
    <ul>{result.columns.map(({ index, raw, weight, state, range, normalized, contribution }) => {
      const measure = publication.previewSpec.measures[index];
      const roster = visibleParticipation[index];
      const excluded = target.notEntered?.includes(index) === true;
      const id = draft.columnIds?.[index] ?? "column-" + index;
      return <li key={id} data-column-id={id} data-column-index={index} data-measure-state={state}
        data-raw={raw ?? ""} data-weight={weight} data-normalized={normalized ?? ""}
        data-range-min={range?.min} data-range-max={range?.max} data-contribution={contribution ?? ""}>
        <h4>{measure.label}</h4>
        <p>原值 {excluded ? "未参评" : raw === null ? "缺测" : formatExactValue(raw, measure.format)}
          {state !== "metadata" && (measure.better === "higher" ? " · 越高越好" : " · 越低越好")}</p>
        {range && <p>归一化范围 {formatExactValue(range.min, measure.format)} 至 {formatExactValue(range.max, measure.format)}
          {range.min === range.max && " · 同值列按满分计"}</p>}
        {!range && publication.isNormalizedWeighted && weight > 0 && <p>无可用归一化范围</p>}
        {state === "scored" && contribution !== null ? <>
          <p>{normalized === null ? "原值直算" : "归一化 " + points(normalized)}
            {" · 权重 "}{weight} / {result.countedWeight}</p>
          <strong title={String(contribution)}>贡献 {points(contribution)}</strong>
        </> : state !== "scored" && <p>{reasons[state]}</p>}
        {roster && !roster.includes(originalIndex) && <p data-roster-excluded="true">
          {excluded ? "未参评 · 不计入综合分及归一范围" : "分项图未参评 · 不改变综合分计算"}
        </p>}
      </li>;
    })}</ul>
  </section>;
}

function guardKey(event: KeyboardEvent<HTMLButtonElement>) {
  if ((event.key === "Enter" || event.key === " ") &&
      (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
}

function editing() {
  return !!document.activeElement?.closest("input, textarea, [contenteditable=true], [role=textbox]");
}

export function MatrixScorePanel({ visuals, children }: { visuals: MatrixVisuals; children: ReactNode }) {
  const { publication, previewLabels } = visuals;
  const { weightedRows, completeOnly, isNormalizedWeighted } = publication;
  const dialog = useRef<HTMLDialogElement>(null);
  // Native close events may arrive after this same dialog is reopened.
  // Scope temporary controls to the confirmed open, not the DOM lifetime.
  const opening = useRef(0);
  const releaseEntrance = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => () => releaseEntrance.current?.(), []);
  const trigger = useRef<HTMLButtonElement>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [notice, setNotice] = useState(false);
  const current = choice?.publication === publication ? choice : null;
  // A new publication (even with identical labels) invalidates this view.
  useLayoutEffect(() => {
    if (!current) dialog.current?.close();
  }, [current]);

  // Several matrix fields commit on blur. A read-only action must not trigger it.
  function protect(event: MouseEvent<HTMLButtonElement>) {
    if (editing()) event.preventDefault();
  }
  function open(event: MouseEvent<HTMLButtonElement>) {
    if (event.detail > 1 || !weightedRows.length || !dialog.current || dialog.current.open) return;
    if (editing()) { setNotice(true); return; }
    setNotice(false);
    event.currentTarget.focus({ preventScroll: true });
    dialog.current.showModal();
    setChoice({ opening: ++opening.current, publication, primary: weightedRows[0], secondary: null });
    releaseEntrance.current?.();
    releaseEntrance.current = retainDialogEntrance(dialog.current);
  }
  function picker(slot: Slot) {
    if (!current) return null;
    const selected = current[slot];
    return <label>{slot === "primary" ? "查看模型" : "同榜对照"}
      <select id={"studio-matrix-score-" + slot} value={selected ? rowId(visuals, selected) : ""}
        onChange={event => {
          const value = event.currentTarget.value;
          const next = weightedRows.find(row => rowId(visuals, row) === value);
          if (slot === "primary" && next && next !== current.secondary) setChoice({ ...current, primary: next });
          if (slot === "secondary" && next !== current.primary && (next || !value)) {
            setChoice({ ...current, secondary: next ?? null });
          }
        }}>
        {slot === "secondary" && <option value="">不对照</option>}
        {weightedRows.map(row => <option key={rowId(visuals, row)} value={rowId(visuals, row)}
          disabled={row === (slot === "primary" ? current.secondary : current.primary)}>
          {previewLabels[row.originalIndex]}
        </option>)}
      </select>
    </label>;
  }

  return <div className={styles.toolbar} data-export-exclude="true">
    {children}
    {weightedRows.length > 0 && <button type="button" id="studio-matrix-score-open" className={controls.iconBtn}
      ref={trigger} aria-haspopup="dialog" onPointerDown={protect} onMouseDown={protect}
      onKeyDown={guardKey} onClick={open}>综合分拆解</button>}
    {notice && <small role="status">请先结束当前输入，再查看综合分。</small>}
    <dialog ref={dialog} id="studio-matrix-score-dialog" className={styles.panel + " " + motion.dialogEnter}
      aria-labelledby="studio-matrix-score-heading" onClose={event => {
        if (event.currentTarget.open) return;
        releaseEntrance.current?.();
        releaseEntrance.current = undefined;
        setChoice(null);
        if (current && document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
      }}>
      <header>
        <h2 id="studio-matrix-score-heading">综合分拆解</h2>
        <button id="studio-matrix-score-close" type="button" aria-label="关闭综合分拆解"
          onKeyDown={guardKey} onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button>
      </header>
      {current && <div key={current.opening} className={styles.body}>
        <div className={styles.controls}>{picker("primary")}{picker("secondary")}</div>
        <p className={styles.caption}>当前预览 · {weightedRows.length} 个可见模型 · {completeOnly ? "仅完整记录计分" : "每行按实测项分配权重"}</p>
        <p className={styles.caption}>{isNormalizedWeighted
          ? "按计分行逐列归一化至 0–100。原值不变时，增减模型也可能改变归一化范围和综合分。"
          : "按原值加权，不做归一化。"}选择对照不改变计分范围。</p>
        <p className={styles.caption}>单项贡献 = {isNormalizedWeighted ? "归一化分" : "原值"} × 单项权重 ÷ 本行权重和。</p>
        <MatrixWeightPanel visuals={visuals} primary={current.primary} secondary={current.secondary} />
        <div className={styles.cards} aria-live="polite">
          <ScoreCard visuals={visuals} target={current.primary} slot="primary" />
          {current.secondary && <ScoreCard visuals={visuals} target={current.secondary} slot="secondary" />}
        </div>
      </div>}
    </dialog>
  </div>;
}
