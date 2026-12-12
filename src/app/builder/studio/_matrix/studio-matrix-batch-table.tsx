import { Trash2 } from "lucide-react";
import { onBoardAction } from "../../board-action";
import type { MetricRow } from "../../chart-library/chart-spec";
import { MatrixCellInput, MatrixColorInput, MatrixProviderInput, MatrixTextInput } from "./studio-matrix-inputs";
import type { MatrixVisuals } from "./studio-matrix-visuals";
import { StudioColumnHeader, StudioRowVisibility } from "../../studio-table-controls";
import styles from "../../builder.module.css";
import motion from "../../motion.module.css";

interface BatchActions {
  editMeasureLabel: (index: number, label: string) => string | null;
  currentProvider: (row: number) => string | undefined;
  updateRow: (row: number, patch: Partial<MetricRow>) => Promise<boolean>;
  setRowColor: (row: number, value: string | null) => Promise<boolean>;
  updateCellValue: (metric: number, row: number, score: number | null) => Promise<boolean>;
  removeRow: (index: number) => Promise<void>;
}

export function MatrixBatchTable({ visuals, colorKey, actions }: {
  visuals: MatrixVisuals;
  colorKey: string;
  actions: BatchActions;
}) {
  const { draft: { spec, appearance: { rowColorOverrides } }, rowColors, baseRowColors } = visuals;
  const { editMeasureLabel, currentProvider, updateRow, setRowColor, updateCellValue, removeRow } = actions;
  return (
    <div id="studio-matrix-batch-table" className={`${styles.editorTableWrap} ${motion.detailReveal}`}>
      <table className={styles.editorTable}>
        <thead>
          <tr>
            <th style={{ width: 32 }} scope="col">显示</th>
            <th style={{ minWidth: 175, width: 185 }}>模型 / 对象</th>
            <th style={{ minWidth: 112 }}>厂商</th>
            <th style={{ width: 44, minWidth: 44 }}>配色</th>
            {spec.measures.map((m, idx) => (
              <th key={idx} style={{ minWidth: 78 }} scope="col">
                <StudioColumnHeader id={`studio-matrix-benchmark-header-${idx}`} label={`第 ${idx + 1} 列基准名`}
                  value={m.label} maxLength={60} onEdit={label => editMeasureLabel(idx, label)} />
              </th>
            ))}
            <th style={{ width: 40 }}>删</th>
          </tr>
        </thead>
        <tbody>
          {spec.rows.map((row, rIdx) => (
            <tr key={rIdx} data-studio-row-hidden={row.hidden || undefined}>
              <td style={{ textAlign: "center" }}>
                <StudioRowVisibility testId={`studio-matrix-model-visibility-${rIdx}`} name={row.name}
                  hidden={Boolean(row.hidden)} onToggle={() => updateRow(rIdx, { hidden: row.hidden ? undefined : true })} />
              </td>
              <td>
                <MatrixTextInput maxLength={120} id={`studio-matrix-model-name-${rIdx}`} label={`第 ${rIdx + 1} 行模型名称`}
                  value={row.name} onCommit={(name) => updateRow(rIdx, { name })} />
              </td>
              <td>
                <MatrixProviderInput index={rIdx} value={row.provider} onCommit={provider => {
                  if (provider !== currentProvider(rIdx)) void updateRow(rIdx, { provider, group: provider });
                }} />
              </td>
              <td>
                <MatrixColorInput key={colorKey} rowIndex={rIdx} name={row.name}
                  color={rowColors[rIdx]} baseColor={baseRowColors[rIdx]} hasOverride={rowColorOverrides[`row-${rIdx}`] !== undefined}
                  onCommit={value => setRowColor(rIdx, value)} />
              </td>
              {spec.measures.map((measure, cIdx) => (
                <td key={cIdx}>
                  <MatrixCellInput
                    id={`studio-matrix-score-${rIdx}-${cIdx}`}
                    label={`第 ${rIdx + 1} 行 ${measure.label}`}
                    value={row.values[cIdx]}
                    format={measure.format}
                    onCommit={(next) => updateCellValue(cIdx, rIdx, next)}
                  />
                </td>
              ))}
              <td style={{ textAlign: "center" }}>
                <button type="button" id={`studio-matrix-remove-row-${rIdx}`} className={`${styles.chipBtn} ${styles.dangerBtn}`} onClick={onBoardAction(() => void removeRow(rIdx))} aria-label={`删除 ${row.name}`}>
                  <Trash2 size={13} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
