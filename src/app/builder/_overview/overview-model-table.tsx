import { memo } from "react";
import { ArrowDownWideNarrow, GripVertical, Plus, RotateCcw, Trash2 } from "lucide-react";
import { onBoardAction } from "../board-action";
import type { EditableRow } from "./editable-ranking-rows";
import { rankingFieldColor } from "../_leaderboards/ranking-artwork";
import { useModelColors } from "../model-colors";
import type { LabelField } from "../_leaderboards/model-label-drafts";
import { ModelLabelEditor } from "../model-label-editor";
import { ProviderCapsuleField } from "../provider-capsule-picker";
import { sameRankingValue } from "../ranking-merge";
import { useRankingDrag } from "../ranking-reorder";
import type { OverviewEditor } from "./use-overview-editor";
import styles from "../builder.module.css";
import scoreStyles from "../score-chart.module.css";
import fieldStyles from "../editor-fields.module.css";

interface RowProps {
  previous: string | undefined;
  next: string | undefined;
  drag: ReturnType<typeof useRankingDrag>;
  saving: boolean;
  moveRows: OverviewEditor["moveRows"];
  removeRow: OverviewEditor["removeRow"];
  index: number;
  row: EditableRow;
  field: LabelField;
  providerColor: string | undefined;
  artwork: OverviewEditor["artwork"];
  customEfforts: readonly string[];
  updateRow: OverviewEditor["updateRow"];
}

const OverviewRow = memo(function OverviewRow({
  row, index, field, customEfforts, updateRow, providerColor, artwork,
  previous, next, drag, saving, moveRows, removeRow,
}: RowProps) {
  const { colors: modelColors } = useModelColors();
  return (
    <tr {...drag.rowProps(row.id)}>
      <td><button type="button" className={scoreStyles.rankingReorderHandle} {...drag.handleProps(row.id)} disabled={saving || (!previous && !next)}
        id={`editor-move-row-${index}`} aria-label={`拖动第 ${index + 1} 行，或按方向键移动`}
        onKeyDown={event => {
          const target = event.key === "ArrowUp" ? previous : event.key === "ArrowDown" ? next : undefined;
          if (!target) return;
          event.preventDefault();
          moveRows(row.id, target);
        }}><GripVertical size={15} aria-hidden="true" /></button></td>
      <td>
        <ModelLabelEditor
          customEfforts={customEfforts}
          field={field}
          rowNumber={index + 1}
          nameTestId={`editor-model-name-${index}`}
          effortTestId={`editor-model-effort-${index}`}
          onCommit={(name) => updateRow(row.id, { name })}
        />
      </td>
      <td>
        <ProviderCapsuleField id={`editor-model-provider-${index}`} ariaLabel="厂商"
          value={row.provider} maxLength={60} compact onChange={provider => updateRow(row.id, { provider })} />
      </td>
      <td>
        <input type="color" id={`editor-model-color-${index}`}
          aria-label={`第 ${index + 1} 行模型颜色`}
          value={rankingFieldColor(row, artwork, modelColors, providerColor)}
          onChange={(event) => updateRow(row.id, { customColor: event.currentTarget.value })}
          style={{ width: 26, height: 24, padding: 1, cursor: "pointer" }} />
        {row.customColor !== undefined && (
          <button type="button" id={`editor-reset-model-color-${index}`} className={styles.chipBtn}
            aria-label={`重置第 ${index + 1} 行模型颜色`}
            onClick={() => updateRow(row.id, { customColor: undefined })}>
            <RotateCcw size={12} />
          </button>
        )}
      </td>
      <td>
        <input
          type="text"
          inputMode="decimal"
          id={`editor-model-score-${index}`}
          aria-label="分数"
          value={row.score}
          onChange={(event) => updateRow(row.id, { score: event.target.value })}
        />
      </td>
      <td>
        <input
          type="text"
          id={`editor-model-cost-${index}`}
          aria-labelledby="editor-secondary-column"
          value={row.cost}
          onChange={(event) => updateRow(row.id, { cost: event.target.value })}
          placeholder="留空为无"
        />
      </td>
      <td>
        <select
          aria-label="API 状态"
          value={row.publicApi}
          onChange={(event) => updateRow(row.id, { publicApi: event.target.value as EditableRow["publicApi"] })}
        >
          <option value="true">公开 API</option>
          <option value="false">无公开 API</option>
          <option value="null">未标注</option>
        </select>
      </td>
      <td style={{ textAlign: "center" }}>
        <input
          type="checkbox"
          aria-label="精选"
          checked={Boolean(row.featured)}
          onChange={(event) => updateRow(row.id, { featured: event.target.checked })}
        />
      </td>
      <td style={{ textAlign: "center" }}>
        <button type="button" className={`${styles.chipBtn} ${styles.dangerBtn}`} id={`editor-remove-row-${index}`} onClick={onBoardAction(() => removeRow(row.id))} aria-label={`删除 ${row.name || "该行"}`}>
          <Trash2 size={13} />
        </button>
      </td>
    </tr>
  );
}, sameRankingValue);

export function OverviewModelTable({ editor }: { editor: OverviewEditor }) {
  const { rows, sortRowsByScore, addRow, resetRowColors, saving, moveRows, customEfforts,
    labels, updateRow, colors, removeRow, metadata: { sortDirection, costLabel } } = editor;
  const drag = useRankingDrag(saving ? undefined : moveRows);

  return (
    <section className={fieldStyles.editorSection}>
      <h3>
        <span>模型数据表（共 {rows.length} 条）</span>
        <span className={fieldStyles.toolRow}>
          {rows.some(({ customColor }) => customColor !== undefined) && (
            <button type="button" id="editor-reset-model-colors" className={styles.chipBtn}
              onClick={resetRowColors}>
              <RotateCcw size={14} /> 重置本榜行色
            </button>
          )}
          <button type="button" id="editor-sort-score" className={styles.chipBtn} onClick={sortRowsByScore}>
            <ArrowDownWideNarrow size={14} /> {sortDirection === "asc" ? "按数值升序" : "按数值降序"}
          </button>
          <button type="button" id="editor-add-row" className={styles.chipBtn} onClick={onBoardAction(addRow)}>
            <Plus size={14} /> 添加模型
          </button>
        </span>
      </h3>
      <div className={fieldStyles.editorTableWrap}>
        <table className={fieldStyles.editorTable} data-ranking-drag-zone>
          <thead>
            <tr>
              <th style={{ width: 32 }}>序</th>
              <th style={{ width: "25%" }}>名称 / 思考档位</th>
              <th style={{ width: "18%" }}>厂商（自动匹配配色/Logo）</th>
              <th style={{ width: "8%" }}>行色</th>
              <th style={{ width: "13%" }}>分数</th>
              <th id="editor-secondary-column" style={{ width: "13%" }}>{costLabel.trim() || "每任务成本（USD）"}</th>
              <th style={{ width: "13%" }}>API 状态</th>
              <th style={{ width: "5%" }}>精选</th>
              <th style={{ width: "5%" }}>删</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <OverviewRow key={row.id} row={row} index={index} field={labels.field(row.id, row.name)}
                previous={rows[index - 1]?.id} next={rows[index + 1]?.id} drag={drag} saving={saving}
                moveRows={moveRows} removeRow={removeRow} providerColor={colors[row.provider]} artwork={editor.artwork}
                customEfforts={customEfforts} updateRow={updateRow} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
