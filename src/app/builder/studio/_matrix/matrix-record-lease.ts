import { sameDocumentValue } from "../../../../shared/document-json";
import type { MatrixDraft } from "../../matrix-store";

const stable=(ids:readonly string[]|undefined,length:number):ids is readonly string[]=>Boolean(ids&&ids.length===length&&ids.every(id=>Boolean(id))&&new Set(ids).size===length);
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((id,i)=>id===b[i]);
/** Positional controls may be rendered before another edit moves an item.
 * Even a same-length reorder must not redirect a stale callback to a new row. */
export function matrixEditAxesMatch(before:MatrixDraft,now:MatrixDraft){
  if(before.spec.rows.length!==now.spec.rows.length||before.spec.measures.length!==now.spec.measures.length||!sameDocumentValue(before.spec.measures,now.spec.measures))return false;
  const a=before.rowIds,b=now.rowIds,c=before.columnIds,d=now.columnIds;
  const rows=stable(a,before.spec.rows.length)&&stable(b,now.spec.rows.length)?same(a,b):a===undefined&&b===undefined&&before.spec.rows===now.spec.rows;
  const columns=stable(c,before.spec.measures.length)&&stable(d,now.spec.measures.length)?same(c,d):c===undefined&&d===undefined&&before.spec.measures===now.spec.measures;
  return rows&&columns;
}
export function matrixRecordKey(draft:MatrixDraft,index:number){return stable(draft.rowIds,draft.spec.rows.length)?`row:${draft.rowIds[index]}`:`legacy:${index}`;}
export function captureMatrixRecord(draft:MatrixDraft,index:number,generation:number){
  const row=draft.spec.rows[index];if(!row)throw new TypeError("没有找到所选模型行。");
  return {draft,index,generation,key:matrixRecordKey(draft,index),row,measures:draft.spec.measures};
}
export type MatrixRecordLease=ReturnType<typeof captureMatrixRecord>;
/** A draft form is tied to its original row and columns, not the newest render's
 * index. Keep old input visible on conflict and require explicit discard/reopen. */
export function currentMatrixRecord(lease:MatrixRecordLease,now:MatrixDraft,generation:number){
  if(generation!==lease.generation||!matrixEditAxesMatch(lease.draft,now)||matrixRecordKey(now,lease.index)!==lease.key)return undefined;
  const row=now.spec.rows[lease.index];return row&&sameDocumentValue(row,lease.row)?row:undefined;
}
