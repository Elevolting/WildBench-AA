import type {ChartMeasure} from "./charts/chart-spec";
import {figureColumnVisualOrder,figureVisibleColumnIndices,nativeMatrixFigureColumnKey,type FigureFrame} from "./figure-frame";

export function matrixTableColumns(measures: readonly ChartMeasure[], ids?: readonly string[], frame?: FigureFrame) {
  const keys = measures.map((measure, index) => nativeMatrixFigureColumnKey(ids?.[index], measure));
  const byKey = new Map(frame?.rankColumns?.map(item => [item.key, item]));
  const options = keys.map(key => key ? byKey.get(key) : undefined);
  const included = new Set(figureVisibleColumnIndices(options));
  const visible = figureColumnVisualOrder(keys, frame?.rankOrder).filter(index => included.has(index));
  return { keys, options, visible };
}

