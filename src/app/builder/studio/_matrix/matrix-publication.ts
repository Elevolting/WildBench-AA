import { matrixTableColumns } from "../../../../shared/matrix-paper-columns";
import { matrixPublication } from "../../../../shared/matrix-scoring";
import { matrixToMarkdown } from "../../markdown-export";
import type { MatrixPresentation } from "../../../../shared/matrix-presentation";
import type { MatrixDraft } from "../../matrix-store";

export { matrixPublication };

/** An archived copy can share current values, never the archive or a comparison with unselected rows.
 * Resolve authored indices before projecting rows or removing hidden columns. */
export function handoffMarkdownScope(draft: MatrixDraft, presentation: MatrixPresentation) {
  if (!draft.privateHandoff) return undefined;
  const selected = draft.spec.selection === undefined ? undefined : new Set(draft.spec.selection);
  const rows = draft.spec.rows.flatMap((row, i) => !row.hidden && (selected === undefined || selected.has(i)) ? [i] : []);
  const { visible, options } = matrixTableColumns(draft.spec.measures, draft.columnIds, presentation.figureStyle?.frame);
  const columns = visible.filter(i => !options[i]?.hidden);
  const issue = !rows.length ? "没有可复制的可见行；请核对行选择和隐藏设置。"
    : !columns.length ? "所有指标列均已隐藏；请先显示要复制的列。" : undefined;
  const label = `私有交接 Markdown · ${selected === undefined ? "全部可见" : "已选且可见"} ${rows.length} 行 / ${columns.length} 列 · 按录入顺序，仅复制当前原值，不附综合分、增益或原来源档案。`;
  return { rows, columns, issue, label };
}

export function publishedMatrixMarkdown(draft: MatrixDraft, presentation: MatrixPresentation): string {
  const scope = handoffMarkdownScope(draft, presentation);
  if (scope) {
    if (scope.issue) throw new TypeError(scope.issue);
    const { spec, appearance } = draft;
    const rows = scope.rows.map(i => {
      const notEntered: number[] = [];
      const values = scope.columns.map((column, j) => {
        if (appearance.participation[column]?.includes(i) !== false) return spec.rows[i].values[column];
        notEntered.push(j);
        return null;
      });
      return { row: { ...spec.rows[i], values }, originalIndex: i, notEntered, weightedScore: null, measured: 0, possible: 0 };
    });
    // Do not copy author-entered source text/URL, descriptions or archive pointers into a scoped value table.
    const current = { ...spec, description: "", source: "私有交接作者档案：当前副本登记原值，未连接原库或独立实测。", referenceUrl: "#",
      rows: rows.map(r => r.row), measures: scope.columns.map(i => spec.measures[i]) };
    return matrixToMarkdown(current, rows, false, "number", spec.rows, true);
  }
  const { previewSpec, publishedRows, displayAverage, weightedFormat } = matrixPublication(draft, presentation);
  const exported = { ...previewSpec, rows: publishedRows.map(item => item.row) };
  if (!draft.spec.rows.some(row=>row.participant)) {
    return matrixToMarkdown(exported, publishedRows, displayAverage || presentation.viewMode === "weighted-bar", weightedFormat, draft.spec.rows);
  }
  const {visible,options}=matrixTableColumns(exported.measures,draft.columnIds,presentation.figureStyle?.frame);
  const columns=visible.filter(i=>!options[i]?.hidden);
  if(!columns.length)throw new TypeError("全部指标列已隐藏，未复制 Markdown；请先显示要分享的列。");
  const hasHidden=columns.length!==exported.measures.length;
  const safeRows=publishedRows.map(item=>({ ...item, row:{...item.row,values:columns.map(i=>item.row.values[i])},
    notEntered:columns.flatMap((i,j)=>item.notEntered?.includes(i)?[j]:[]) }));
  const safeSpec={...exported, measures:columns.map(i=>exported.measures[i]),rows:safeRows.map(item=>item.row)};
  return matrixToMarkdown(safeSpec,safeRows,!hasHidden&&(displayAverage||presentation.viewMode==="weighted-bar"),weightedFormat,draft.spec.rows)+
    "\n\n组合稿仅按各列参评名单计分；未参评不计入归一范围或综合分。"+(hasHidden?"本次仅复制可见原值列，不附综合分。":"");
}
