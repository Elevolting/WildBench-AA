import { parseBandDateInput } from "../../../shared/charts/chart-date-input";
import type { Dispatch, SetStateAction } from "react";
import { type nativeEditorColumns, editNativeObservationCell, type NativeEditorField } from "../../../shared/charts/native-observation-edit";
import type { NativeObservationSpec } from "../../../shared/charts/native-observation-order";
import type { ChartSpec } from "../../../shared/charts/chart-spec";
import { DateField, NumericTextInput } from "./chart-edit-inputs";

type Columns=ReturnType<typeof nativeEditorColumns>;
export function NativeObservationHeaders({spec,columns}:{spec:NativeObservationSpec;columns:Columns}) {
  return <>{columns.map(c=><th key={c.key} scope="col">{c.heading}</th>)}
    {spec.kind==="band-line"&&<th scope="col" data-break-before-heading>此前断开</th>}</>;
}

export function NativeObservationCells({spec,index,columns,setDraft,breakOff}:{spec:NativeObservationSpec;index:number;columns:Columns;setDraft:Dispatch<SetStateAction<ChartSpec>>;breakOff?:(id:string)=>boolean|null}) {
  const row=spec.rows[index],prefix=`第 ${index+1} 行`;
  const update=(field:NativeEditorField,value:number|null|boolean)=>setDraft(current=>editNativeObservationCell(current,spec.kind,row.id,field,value));
  return <>{columns.map(({key,label,format,utc})=>{
    // The keys above are fixed by this exact spec kind, not supplied by a document.
    const value:unknown=Reflect.get(row,key);
    if(value!==null && typeof value!=="number")throw new TypeError("当前图型并无此数字段。");
    const change=(v:number|null)=>update(key,v);
    return <td key={key}>{utc?<DateField required parseInput={parseBandDateInput} label={prefix+label} value={value} onChange={change}/>:
      <NumericTextInput label={prefix+label} format={format} value={value} onChange={change}/>}</td>;
  })}
  {spec.kind==="band-line" && <td><input type="checkbox" aria-label={prefix+"此前断开"} checked={spec.rows[index].breakBefore===true}
    onChange={event=>{
      const checked=event.target.checked;
      setDraft(current=>{
        const explicit=breakOff?.(row.id);
        return explicit===null?current:editNativeObservationCell(current,"band-line",row.id,"breakBefore",checked,explicit===true);
      });
    }}/></td>}</>;
}
