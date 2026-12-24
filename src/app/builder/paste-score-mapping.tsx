import { useLayoutEffect, useRef, useState } from "react";
import type { PasteNumberFormat, PasteScoreColumn } from "../../shared/ranking-import";
import type { SortDirection } from "./model-ranking";
import fieldStyles from "./editor-fields.module.css";

export type PasteErrorField = "input" | "score-column" | "score-column-direction";

export function usePasteError(prefix: "editor" | "studio") {
  const [error, setError] = useState<{ message: string; field: PasteErrorField } | null>(null);
  const trigger = useRef<Element | null>(null);
  const id = `${prefix}-paste-error`;
  useLayoutEffect(() => {
    if (!error || (document.activeElement !== document.body && document.activeElement !== trigger.current)) return;
    document.getElementById(`${prefix}-paste-${error.field}`)?.focus();
  }, [error, prefix]);
  return {
    id,
    message: error?.message,
    errorFor: (field: PasteErrorField) => error?.field === field ? id : undefined,
    begin: () => { trigger.current = document.activeElement; setError(null); },
    show: (message: string, field: PasteErrorField) => setError({ message, field }),
    clear: () => setError(null),
  };
}

interface MappingScope {
  boardId: string;
  text: string;
  format: PasteNumberFormat;
  metric: string;
}

interface ScoreMapping {
  columns: PasteScoreColumn[];
  selected: number | null;
  direction: SortDirection | null;
  sourceCostLabel: string | null;
  fixedColumn?: true;
}

export function usePasteScoreMapping(scope: MappingScope) {
  const [request, setRequest] = useState<{ scope: MappingScope; mapping: ScoreMapping } | null>(null);
  const mapping = request?.scope.boardId === scope.boardId && request.scope.text === scope.text &&
    request.scope.format === scope.format && request.scope.metric === scope.metric ? request.mapping : null;
  return {
    mapping,
    ask: (columns: PasteScoreColumn[], sourceCostLabel: string | null) =>
      setRequest({ scope, mapping: { columns, selected: null, direction: null, sourceCostLabel } }),
    askDirection: (column: PasteScoreColumn, sourceCostLabel: string | null) =>
      setRequest({ scope, mapping: { columns: [column], selected: column.index, direction: null, sourceCostLabel, fixedColumn: true } }),
    choose: (selected: number | null) => {
      if (mapping) setRequest({ scope, mapping: { ...mapping, selected, direction: null } });
    },
    chooseDirection: (direction: SortDirection | null) => {
      if (mapping) setRequest({ scope, mapping: { ...mapping, direction } });
    },
    reset: () => setRequest(null),
  };
}

function columnLabel({ index, label }: PasteScoreColumn): string {
  return `第 ${index + 1} 列「${label}」`;
}

export function PasteScoreMappingField({ id, mapping, currentDirection, currentCostLabel, scoreSuffix, columnError, directionError, onChange, onDirection }: {
  id: string;
  mapping: ScoreMapping;
  currentDirection: SortDirection;
  currentCostLabel: string;
  scoreSuffix: string;
  columnError: string | undefined;
  directionError: string | undefined;
  onChange: (selected: number | null) => void;
  onDirection: (direction: SortDirection | null) => void;
}) {
  const source = mapping.columns.find(({ index }) => index === mapping.selected);
  const ignored = source ? mapping.columns.filter(({ index }) => index !== source.index) : [];
  return <div>
    {!mapping.fixedColumn && <label className={fieldStyles.field}>
      源分数列
      <select id={id} value={mapping.selected ?? ""} aria-invalid={columnError ? true : undefined}
        aria-describedby={columnError ? `${columnError} ${id}-details` : `${id}-details`}
        onChange={event => onChange(event.target.value === "" ? null : Number(event.target.value))}>
        <option value="">请选择源分数列</option>
        {mapping.columns.map(column => <option key={column.index} value={column.index}>{columnLabel(column)}</option>)}
      </select>
    </label>}
    <div id={`${id}-details`} aria-live="polite">
      {source ? <>
        <p>覆盖后，榜单指标将使用「{source.label}」。</p>
        <label className={fieldStyles.field}>
          新指标的优选方向
          <select id={`${id}-direction`} value={mapping.direction ?? ""} aria-invalid={directionError ? true : undefined}
            aria-describedby={directionError} onChange={event => {
            const direction = event.target.value;
            onDirection(direction === "asc" || direction === "desc" ? direction : null);
          }}>
            <option value="">请选择优选方向</option>
            <option value="desc">数值越高越好</option>
            <option value="asc">数值越低越好</option>
          </select>
        </label>
        <p>原榜优选方向为{currentDirection === "asc" ? "数值越低越好" : "数值越高越好"}。</p>
        {mapping.sourceCostLabel ? <p>副指标使用源列「{mapping.sourceCostLabel}」。</p>
          : <p>源表没有副指标，副指标值留空，不沿用原榜副指标「{currentCostLabel}」的单位。</p>}
        {scoreSuffix.trim() && <p>覆盖后清除原分数显示后缀「{scoreSuffix.trim()}」。</p>}
        {ignored.length > 0 && <ul>{ignored.map(column => <li key={column.index}>{columnLabel(column)}不导入。</li>)}</ul>}
      </> : <p>选择用作分数的源列后，可以查看将采用的指标名称。</p>}
    </div>
  </div>;
}
