import { nativeDisplayFormat } from "./native-unit-display";
import { nativeAxisCaption } from "../figure-frame";
import { bandXAxisLabel } from "./band-x-display";
import type { ChartSpec, HistogramChartSpec } from "./chart-spec";
import type { parseObservationTable } from "./native-observation-table";
import { isNativeObservationSpec, nativeNumericFields, type NativeObservationKind, type NativeObservationSpec } from "./native-observation-order";

export type NativeNumericField=(typeof nativeNumericFields)[NativeObservationKind][number][0];
export type NativeEditorField=NativeNumericField|"breakBefore";

/** Header, accessible cell label and value format travel with the field; the
 * sort menu already uses the same four fixed field lists. */
export function nativeEditorColumns(spec:NativeObservationSpec) {
  return nativeNumericFields[spec.kind].map(([key,label])=>{
    const axis=spec.kind==="area-bubble"&&(key==="x"||key==="y") ? spec[key] :
      spec.kind==="band-line"&&key==="x" ? spec.x : spec.measure;
    const heading=spec.kind==="histogram" ? nativeAxisCaption(axis)+"（空值为缺测）" :
      spec.kind==="area-bubble" ? (key==="area"?"面积":key.toUpperCase())+" · "+nativeAxisCaption(axis) :
      spec.kind==="band-line"&&key==="x" ? "X · "+bandXAxisLabel(axis) : nativeAxisCaption({label,unit:axis.unit});
    return {key,label,heading,format:nativeDisplayFormat(axis),utc:spec.kind==="band-line"&&key==="x"&&axis.format==="date"};
  });
}

function setById<R extends {id:string},K extends keyof R>(rows:readonly R[],id:string,field:K,value:R[K]):R[] {
  return rows.map(row=>row.id===id?{...row,[field]:value}:row);
}
/** Stale input delivered after changing chart type/removing a row must not be
 * redirected to its new neighbour. IDs, not display names or indexes, bind edits.
 * Full document validation still occurs at Apply; a cleared required band X
 * stays an unfinished draft rather than silently becoming zero. */
export function editNativeObservationCell(current:ChartSpec,kind:NativeObservationKind,id:string,
  field:NativeEditorField,value:number|null|boolean,keepExplicitFalse=false):ChartSpec {
  if(!isNativeObservationSpec(current)||current.kind!==kind||!current.rows.some(row=>row.id===id))return current;
  if(field==="breakBefore"){
    if(current.kind!=="band-line"||typeof value!=="boolean")return current;
    return {...current,rows:setById(current.rows,id,field,value||(keepExplicitFalse?false:undefined))};
  }
  if(typeof value==="boolean")return current;
  switch(current.kind){
    case "histogram":if(field==="value")return {...current,rows:setById(current.rows,id,field,value)};break;
    case "bullet":if(field==="actual"||field==="target")return {...current,rows:setById(current.rows,id,field,value)};break;
    case "area-bubble":if(field==="x"||field==="y"||field==="area")return {...current,rows:setById(current.rows,id,field,value)};break;
    case "band-line":
      if(field==="x")return {...current,rows:setById(current.rows,id,field,value??Number.NaN)};
      if(field==="low"||field==="value"||field==="high")return {...current,rows:setById(current.rows,id,field,value)};
  }
  return current;
}

// The editor owns UUID and view-key allocation. These projections only shape
// already-authorized draft rows; nothing here reads a library or persists data.
export function appendBlankNativeRow(s:NativeObservationSpec,ordinal:number,id:string):NativeObservationSpec {
  const identity={id,name:(s.kind==="histogram"?"观测 ":"记录 ")+ordinal,provider:"未指定"};
  switch(s.kind){
    case "band-line":return {...s,rows:[...s.rows,{...identity,x:Number.NaN,low:null,value:null,high:null}]};
    case "area-bubble":return {...s,rows:[...s.rows,{...identity,x:null,y:null,area:null}]};
    case "bullet":return {...s,rows:[...s.rows,{...identity,actual:null,target:null}]};
    case "histogram":return {...s,rows:[...s.rows,{...identity,value:null}]};
  }
}
function acceptedRows<T>(existing:T[],incoming:T[],append:boolean):T[] {
  return append ? [...existing,...incoming] : incoming;
}
export function pasteHistogramRows(s:ChartSpec,incoming:HistogramChartSpec["rows"],append:boolean):ChartSpec {
  return s.kind==="histogram" ? {...s,rows:acceptedRows(s.rows,incoming,append)} : s;
}
type TableRow=ReturnType<typeof parseObservationTable>[number]&{id:string};
export function pasteNativeTableRows(s:ChartSpec,items:readonly TableRow[],append:boolean):ChartSpec {
  switch(s.kind){
    case "band-line": {
      const rows=items.map(({values,...row})=>({...row,x:values[0]!,low:values[1],value:values[2],high:values[3]}));
      return {...s,rows:acceptedRows(s.rows,rows,append)};
    }
    case "bullet": {
      const rows=items.map(({values,...row})=>({...row,actual:values[0],target:values[1]}));
      return {...s,rows:acceptedRows(s.rows,rows,append)};
    }
    case "area-bubble": {
      const rows=items.map(({values,...row})=>({...row,x:values[0],y:values[1],area:values[2]}));
      return {...s,rows:acceptedRows(s.rows,rows,append)};
    }
    default:return s;
  }
}
