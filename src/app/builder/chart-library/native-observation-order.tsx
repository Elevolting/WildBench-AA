import { useState } from "react";
import { observationOrder, orderFields, type NativeObservationSpec } from "../../../shared/charts/native-observation-order";
import b from "../builder.module.css";
import fieldStyles from "../editor-fields.module.css";

export function NativeObservationOrder({spec,apply}:{spec:NativeObservationSpec;apply:(order:number[])=>boolean}) {
  const [field,setField]=useState("name"), [desc,setDesc]=useState(false);
  const [before,setBefore]=useState<readonly string[]>([]), [note,setNote]=useState("");
  const ids=spec.rows.map(row=>row.id), index=new Map(ids.map((id,i)=>[id,i]));
  const canUndo=before.length>0 && before.length===ids.length && before.every(id=>index.has(id)) && before.some((id,i)=>id!==ids[i]);
  function sort() {
    const order=observationOrder(spec,field,desc);
    if(order.every((i,j)=>i===j)) {setNote("当前已是这一顺序，没有修改草稿。");return;}
    if(!apply(order)) {setNote("请先处理尚未应用的粘贴或无效输入。");return;}
    setBefore(ids);setNote("仅调整草稿行序；同值保持原顺序，缺测在末尾。");
  }
  function undo() {
    if(!canUndo)return;
    if(!apply(before.map(id=>index.get(id)!))) {setNote("请先处理尚未应用的粘贴或无效输入。");return;}
    setBefore([]);setNote("已还原此次排序前的行序；数值与其他编辑不变。");
  }
  return <fieldset className={fieldStyles.editorSection}><legend>原观测排序</legend>
    <div className={fieldStyles.fieldGrid}><label className={fieldStyles.field}>排序字段<select value={field} onChange={e=>setField(e.currentTarget.value)}>
      {orderFields(spec).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label className={fieldStyles.field}>排序方向<select value={desc?"desc":"asc"} onChange={e=>setDesc(e.currentTarget.value==="desc")}>
        <option value="asc">升序</option><option value="desc">降序</option></select></label></div>
    <div className={fieldStyles.nativePasteActions}>
      <button className={b.chipBtn} type="button" disabled={ids.length<2} onClick={sort}>排列当前草稿</button>
      <button className={b.chipBtn} type="button" disabled={!canUndo} onClick={undo}>撤销此次排序</button>
    </div>
    <p>同值不乱序，缺测最后；保留每条稳定标识。取消编辑不会保存这次排序。</p>
    {note && <p role="status">{note}</p>}
  </fieldset>;
}
