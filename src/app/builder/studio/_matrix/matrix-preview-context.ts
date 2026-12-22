import { nativeMatrixFigureColumnKey } from "../../../../shared/figure-frame";
import type { MatrixDraft } from "../../../../shared/matrix-document";
import type { MatrixPresentation } from "../../../../shared/matrix-presentation";
import { matrixTableColumns } from "./matrix-table-emphasis";

export type MatrixPreviewPropertiesTarget={kind:"table"}|{kind:"canvas"}|{kind:"column";columnId:string};
export type MatrixPreviewProperties = {
  selected?:MatrixPreviewPropertiesTarget;
  open:(target:MatrixPreviewPropertiesTarget,trigger:HTMLButtonElement)=>void;
};
export type MatrixFrameContextFocus={kind:"table"}|{kind:"canvas"}|{kind:"column";rankKey:string};

export const matrixCanvasTapSlop = 8;
export function matrixCanvasTapStayed(start:{id:number;x:number;y:number}, end:{id:number;x:number;y:number}) {
  return start.id===end.id&&Math.hypot(start.x-end.x,start.y-end.y)<=matrixCanvasTapSlop;
}

export function matrixPreviewPropertyScope(draft:MatrixDraft,presentation:MatrixPresentation,target:MatrixPreviewPropertiesTarget):
  {label:string;focus:MatrixFrameContextFocus}|null {
  if(presentation.viewMode!=="table"||draft.spec.kind!=="matrix"||draft.intervalTransfer||draft.boxTransfer||
    !draft.columnIds?.length||draft.columnIds.length!==draft.spec.measures.length||new Set(draft.columnIds).size!==draft.columnIds.length){
    return null;
  }
  if(target.kind==="table")return {label:"整张数值表",focus:{kind:"table"}};
  if(target.kind==="canvas")return {label:"成品画布",focus:{kind:"canvas"}};
  const index=draft.columnIds.indexOf(target.columnId);
  const {visible}=matrixTableColumns(draft.spec.measures,draft.columnIds,presentation.figureStyle?.frame);
  if(index<0||!visible.includes(index))return null;
  const measure=draft.spec.measures[index], rankKey=nativeMatrixFigureColumnKey(target.columnId,measure);
  return rankKey?{label:measure.label,focus:{kind:"column",rankKey}}:null;
}
