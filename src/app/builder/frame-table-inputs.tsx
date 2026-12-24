import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { figureTablePreset, validFigureTypeSize, validTableNumber, type FigureFrame, type FigureTypeRole,
  type FigureTypeStyle, type FigureTable, type FigureTableDecoration, type FigureRowEmphasis } from "../../shared/figure-frame";
import { ChoiceSelect } from "./choice-select";
import { updateFrameType, updateFrameDecoration, updateFrameEmphasis, updateFrameField } from "./figure-frame-draft";
import { tableFields, type TableNumberField } from "./frame-table-appearance-fields";
import styles from "./figure-frame-editor.module.css";

type Update = Dispatch<SetStateAction<FigureFrame>>;

/** Keep incomplete input text separate from the last renderable table values. */
export function useFrameTableInputs(setDraft: Update) {
  const [tableText, setTableText] = useState<Partial<Record<TableNumberField, string>>>({});
  const [typeText, setTypeText] = useState<Partial<Record<FigureTypeRole, string>>>({});
  function changeDensity(next: string) {
    setTableText({});
    setDraft(prior => {
      if (next) return { ...prior, table: figureTablePreset(next as FigureTable["density"]) };
      const { table: _table, ...frame } = prior;
      void _table;
      return frame;
    });
  }

  function editTableNumber(field: TableNumberField, raw: string) {
    setTableText(prior => ({ ...prior, [field]: raw }));
    if (raw !== "" && validTableNumber(field, Number(raw))) {
      setDraft(prior => prior.table ? { ...prior, table: { ...prior.table, [field]: Number(raw) } } : prior);
    }
  }

  function resetTableNumber(field: TableNumberField) {
    setTableText(prior => ({ ...prior, [field]: undefined }));
    setDraft(prior => prior.table ? { ...prior, table: { ...prior.table, [field]: figureTablePreset(prior.table.density)[field] } } : prior);
  }

  function editTypeSize(role: FigureTypeRole, raw: string) {
    setTypeText(prior => ({ ...prior, [role]: raw }));
    if (raw === "" || validFigureTypeSize(Number(raw))) changeType(role, { size: raw ? Number(raw) : undefined });
  }

  function changeType(role: FigureTypeRole, patch: FigureTypeStyle) {
    setDraft(prior => updateFrameType(prior, role, patch));
  }

  function decorateTable(patch: Partial<FigureTableDecoration>) {
    setDraft(prior => updateFrameDecoration(prior, patch));
  }

  const valid = Object.values(typeText).every(raw => raw === "" || validFigureTypeSize(Number(raw))) &&
    tableFields.every(([field]) => tableText[field] === undefined ||
      (tableText[field] !== "" && validTableNumber(field, Number(tableText[field]))));
  return { valid, clear: () => { setTableText({}); setTypeText({}); },
    fields: { tableText, typeText, changeDensity, editTableNumber, resetTableNumber, editTypeSize, changeType, decorateTable } };
}

type Props = { id: string; draft: FigureFrame; setDraft: Update };
type Row = { key: string; label: string };

function uniqueRows(rows: readonly Row[]) {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.key, (counts.get(row.key) ?? 0) + 1);
  return rows.filter(row => counts.get(row.key) === 1);
}

export function FrameRowEmphasis({ id, draft, setDraft, tableRows }: Props & { tableRows: readonly Row[] }) {
  const [emphasisKey, setEmphasisKey] = useState("");
  const uniqueTableRows = useMemo(() => uniqueRows(tableRows), [tableRows]);
  const activeEmphasisKey = uniqueTableRows.some(row => row.key === emphasisKey) ? emphasisKey : "";
  const activeEmphasis = draft.rowEmphasis?.find(row => row.key === activeEmphasisKey);
  function changeEmphasis(flag?: Exclude<keyof FigureRowEmphasis, "key">, enabled?: boolean) {
    if (!activeEmphasisKey) return;
    setDraft(prior => updateFrameEmphasis(prior, activeEmphasisKey, flag, enabled));
  }

  return <fieldset className={styles.full}>
    <legend>指定模型行强调</legend>
    <label>强调哪一行
      <ChoiceSelect id={id + "-table-emphasis-row"} aria-label="强调哪一行" value={activeEmphasisKey}
        options={[{ value: "", label: "请选择模型行" }, ...uniqueTableRows.map(row => ({ value: row.key, label: row.label }))]}
        onChange={setEmphasisKey} />
    </label>
    {uniqueTableRows.length < tableRows.length && <small>未列出身份不唯一的模型，避免把样式绑到错误的行。</small>}
    {!tableRows.length && <small>此表还没有可用的稳定行身份。</small>}
    {activeEmphasisKey && <>
      {([["bold", "加粗本行"], ["outline", "描边本行"], ["highlight", "高亮本行"]] as const).map(([flag, label]) =>
        <label key={flag}><input type="checkbox" checked={activeEmphasis?.[flag] === true}
          onChange={event => changeEmphasis(flag, event.currentTarget.checked)} />{label}</label>)}
      {activeEmphasis && <button type="button" onClick={() => changeEmphasis()}>复位此行样式</button>}
    </>}
    <small>只改这件作品的外观，重排不换行，不随个人预设复制。</small>
  </fieldset>;
}

export function FrameRankTint({ id, draft, setDraft }: Props) {
  function applyTint(value: NonNullable<FigureFrame["rankTint"]>) {
    setDraft(prior => updateFrameField(prior, "rankTint", value));
  }
  return <fieldset className={styles.full}>
    <legend>数值表颜色</legend>
    <label>排名着色
      <ChoiceSelect id={id + "-rank-tint"} aria-label="排名着色" value={draft.rankTint?.mode ?? ""}
        options={[{ value: "", label: "沿用原版色阶" }, { value: "scale", label: "自定色阶" },
          { value: "top", label: "仅前三名" }, { value: "off", label: "不着色" }]}
        onChange={next => {
          if (next === "scale" || next === "top") applyTint({ mode: next,
            color: draft.rankTint && draft.rankTint.mode !== "off" ? draft.rankTint.color : "#694795" });
          else if (next === "off") applyTint({ mode: "off" });
          else setDraft(prior => { const { rankTint: _tint, ...rest } = prior; void _tint; return rest; });
        }} />
    </label>
    {draft.rankTint && draft.rankTint.mode !== "off" && <label>排名色
      <input type="color" aria-label="排名色" value={draft.rankTint.color} onChange={event => {
        const tint = draft.rankTint;
        if (tint && tint.mode !== "off") applyTint({ ...tint, color: event.currentTarget.value });
      }} />
    </label>}
    <p>仅按原名次上色，有效零仍可着色，缺测始终不着色。并列第三名一并着色。</p>
  </fieldset>;
}
