import { figureTypeRoles, figureTypeWeights, tableDensityPresets, tableNumberLimits, validFigureTypeSize, type FigureFrame, type FigureTableDecoration, type FigureTypeRole, type FigureTypeStyle } from "../../shared/figure-frame";
import { ChoiceSelect } from "./choice-select";
import styles from "./figure-frame-editor.module.css";

export const tableFields = [
  ["rowHeight", "数据行最小高度"], ["headerHeight", "表头最小高度"], ["fontSize", "表格字号"],
  ["lineHeight", "文字行距"], ["paddingY", "单元格上下内边距"], ["paddingX", "单元格左右内边距"],
  ["gap", "格间距"], ["rankGap", "排名与分数间距"], ["logo", "模型图标尺寸"],
] as const;

export type TableNumberField = typeof tableFields[number][0];

type Props = {
  id: string;
  nativeMatrixTable?: boolean;
  draft: Pick<FigureFrame, "table" | "tableType" | "tableDecoration">;
  tableText: Partial<Record<TableNumberField, string>>;
  typeText: Partial<Record<FigureTypeRole, string>>;
  changeDensity: (next: string) => void;
  editTableNumber: (field: TableNumberField, raw: string) => void;
  resetTableNumber: (field: TableNumberField) => void;
  editTypeSize: (role: FigureTypeRole, raw: string) => void;
  changeType: (role: FigureTypeRole, patch: FigureTypeStyle) => void;
  decorateTable: (patch: Partial<FigureTableDecoration>) => void;
};

/** Controlled fields only. Draft and partial inputs, preview and Apply belong to the inspector. */
export function FrameTableAppearanceFields({ id, nativeMatrixTable, draft, tableText, typeText,
  changeDensity, editTableNumber, resetTableNumber, editTypeSize, changeType, decorateTable }: Props) {
  return <>
    <fieldset className={styles.full}>
      <legend>数值表排版</legend>
      <label>表格密度
        <ChoiceSelect id={id + "-table-density"} aria-label="表格密度" value={draft.table?.density ?? ""}
          options={[{ value: "", label: "沿用旧稿外观" }, ...tableDensityPresets.map(p => ({ value: p.id, label: p.label }))]}
          onChange={changeDensity} />
      </label>
      {draft.table && tableFields.filter(([field]) => !nativeMatrixTable || !["gap", "rankGap"].includes(field)).map(([field, label]) => {
        const value = draft.table![field];
        const [min, max] = tableNumberLimits[field];
        return <label key={field}>{label}
          <input aria-label={label} type="number" min={min} max={max} step={1}
            value={tableText[field] ?? value} onChange={event => editTableNumber(field, event.currentTarget.value)} />
          <button type="button" aria-label={label + "复位"} onClick={() => resetTableNumber(field)}>复位</button>
        </label>;
      })}
    </fieldset>
    <fieldset className={styles.full}>
      <legend>表格文字样式</legend>
      <details className={styles.full}>
        <summary>分项字号与字重</summary>
        <p>留空表示沿用当前图表。Studio 原生矩阵没有逐指标名次，只有图库显示该项。</p>
        {figureTypeRoles.filter(role => !nativeMatrixTable || role !== "rank").map(role => {
          const label = { title: "榜单标题", header: "表头", model: "模型名", rank: "名次", value: "数值" }[role];
          const text = typeText[role];
          const invalid = text !== undefined && text !== "" && !validFigureTypeSize(Number(text));
          return <div key={role} className={styles.typeRow}>
            <label>{label}字号
              <input type="number" min={10} max={42} step={1} placeholder="沿用"
                aria-label={label + "字号"} value={text ?? draft.tableType?.[role]?.size ?? ""}
                aria-invalid={invalid || undefined} onChange={event => editTypeSize(role, event.currentTarget.value)} />
            </label>
            <label>{label}字重
              <ChoiceSelect id={id + "-table-weight-" + role} aria-label={label + "字重"} value={draft.tableType?.[role]?.weight?.toString() ?? ""}
                options={[{ value: "", label: "沿用" }, ...figureTypeWeights.map(weight => ({ value: String(weight), label: String(weight) }))]}
                onChange={next => changeType(role, { weight: figureTypeWeights.find(weight => String(weight) === next) })} />
            </label>
            {invalid && <small>字号须为 10 到 42 的整数。</small>}
          </div>;
        })}
      </details>
    </fieldset>
    <fieldset className={styles.full}>
      <legend>表格线与底色</legend>
      <label>格线方向
        <ChoiceSelect id={id + "-table-rules"} aria-label="格线方向" value={draft.tableDecoration?.rules ?? ""}
          options={[{ value: "", label: "沿用原表" }, { value: "none", label: "无格线" }, { value: "rows", label: "仅横线" },
            { value: "columns", label: "仅纵线" }, { value: "both", label: "横线和纵线" }]}
          onChange={value => decorateTable({ rules: value ? value as FigureTableDecoration["rules"] : undefined })} />
      </label>
      {draft.tableDecoration?.rules && draft.tableDecoration.rules !== "none" && <>
        <label>格线粗细
          <ChoiceSelect id={id + "-table-rule-weight"} aria-label="格线粗细" value={String(draft.tableDecoration.weight ?? 1)}
            options={[1, 2, 3, 4].map(n => ({ value: String(n), label: n + " 像素" }))}
            onChange={value => decorateTable({ weight: Number(value) })} />
        </label>
        <label>格线线型
          <ChoiceSelect id={id + "-table-rule-dash"} aria-label="格线线型" value={draft.tableDecoration.dash ?? "solid"}
            options={[{ value: "solid", label: "实线" }, { value: "dashed", label: "虚线" }]}
            onChange={value => decorateTable({ dash: value as FigureTableDecoration["dash"] })} />
        </label>
      </>}
      <label>单元格圆角
        <ChoiceSelect id={id + "-table-cell-radius"} aria-label="单元格圆角" value={String(draft.tableDecoration?.radius ?? "")}
          options={[{ value: "", label: "沿用原表" }, ...[0, 4, 8, 12, 16].map(n => ({ value: String(n), label: n + " 像素" }))]}
          onChange={value => decorateTable({ radius: value === "" ? undefined : Number(value) })} />
      </label>
      <label><input type="checkbox" checked={draft.tableDecoration?.striped === true}
        onChange={event => decorateTable({ striped: event.currentTarget.checked ? true : undefined })} />隔行底色</label>
      <label><input type="checkbox" checked={draft.tableDecoration?.groupFill !== undefined}
        onChange={event => decorateTable({ groupFill: event.currentTarget.checked ? "#694795" : undefined })} />自定分组底色</label>
      {draft.tableDecoration?.groupFill && <label>分组底色
        <input type="color" aria-label="分组底色" value={draft.tableDecoration.groupFill}
          onChange={event => decorateTable({ groupFill: event.currentTarget.value })} />
      </label>}
      <button type="button" onClick={() => decorateTable({ rules: undefined, radius: undefined, striped: undefined, groupFill: undefined })}>复位表格线与底色</button>
      <small>只更改表格外观。隔行底色不会取代指标色阶；分组底色只用于已命名的分组表头。</small>
    </fieldset>
  </>;
}
