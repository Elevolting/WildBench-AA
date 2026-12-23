import {sameDocumentValue, type JsonObject, type JsonValue} from "../document-json";

type Field = JsonValue | undefined;
type Axis = "measure" | "x" | "y";
type Channel = {axis:Axis; label:string; values:readonly string[]};
const channels = {
  histogram: [{axis:"measure",label:"直方图观测与分箱边界",values:["value"]}],
  bullet: [{axis:"measure",label:"子弹图实际值、目标与区段界线",values:["actual","target"]}],
  "area-bubble": [{axis:"x",label:"气泡 X",values:["x"]},{axis:"y",label:"气泡 Y",values:["y"]},
    {axis:"measure",label:"气泡面积",values:["area"]}],
  "band-line": [{axis:"x",label:"区间带 X",values:["x"]},{axis:"measure",label:"区间带纵值",values:["low","value","high"]}],
} as const satisfies Record<string, readonly Channel[]>;

function object(v:Field):v is JsonObject {return v!==null && typeof v==="object" && !Array.isArray(v);}
function supported(k:Field):k is keyof typeof channels {return typeof k==="string" && Object.hasOwn(channels,k);}
function unit(doc:JsonObject,axis:Axis) {const m=doc[axis];return object(m)?m.unit:undefined;}

// The three inputs have already passed normalizeDocument("chart", …). Compare
// facts by observation ID, not name, row order or a display label. A row with no
// recorded number in this channel adds no quantity; a true zero certainly does.
function quantities(doc:JsonObject,fields:readonly string[]) {
  if(!Array.isArray(doc.rows))throw new TypeError("图表观测无效。");
  const byId=new Map<string,Field[]>();
  for(const row of doc.rows){
    if(!object(row)||typeof row.id!=="string")throw new TypeError("图表观测标识无效。");
    const values=fields.map(key=>row[key]);
    if(values.some(value=>value!==null))byId.set(row.id,values);
  }
  return byId;
}
function rangeValues(doc:JsonObject):Field {
  if(doc.kind==="histogram")return doc.edges;
  if(doc.kind!=="bullet")return undefined;
  if(!Array.isArray(doc.bands))throw new TypeError("图表区段无效。");
  return doc.bands.map(b=>{if(!object(b)||typeof b.low!=="number"||typeof b.high!=="number")throw new TypeError("图表区段界线无效。");return [b.low,b.high];});
}
function changed(a:JsonObject,b:JsonObject,fields:readonly string[]) {
  if(!sameDocumentValue(rangeValues(a),rangeValues(b)))return true;
  const old=quantities(a,fields),next=quantities(b,fields);
  return old.size!==next.size || [...old].some(([id,values])=>!sameDocumentValue(values,next.get(id)));
}

function hasQuantity(doc:JsonObject,ch:Channel) {
  const bounds=ch.axis==="measure"?rangeValues(doc):undefined;
  return (Array.isArray(bounds) && bounds.length>0) || quantities(doc,ch.values).size>0;
}

/** A normal chart merge may commute a title edit and a peer's data edit. Do not
 * commute numbers authored on one registered unit with a different unit. This
 * covers only the four native observation kinds and never converts data. */
export function nativeObservationUnitConflict(base:Field,mine:Field,head:Field):string|null {
  if(!object(base)||!object(mine)||!object(head))return null;
  const b=base.kind,m=mine.kind,h=head.kind;
  if(!supported(b)||!supported(m)||!supported(h))return null;
  if(b!==m || b!==h){
    // Advanced JSON can replace the kind on the same saved work. The same
    // property may represent a completely different quantity after replacement.
    if(m===h){
      for(const ch of channels[m]){
        if(unit(mine,ch.axis)!==unit(head,ch.axis) && (hasQuantity(mine,ch)||hasQuantity(head,ch)))return ch.label+"（换型）";
      }
      return null;
    }
    if(m!==b && h!==b)return null; // two different replacements: ordinary kind conflict
    const [kept,next]=m===b?[mine,head]:[head,mine];
    const replaced:readonly Channel[]=channels[m===b?h:m];
    for(const {axis} of channels[b]){
      const peer=unit(kept,axis);
      if(peer===unit(base,axis))continue;
      const target=replaced.find(ch=>ch.axis===axis);
      // If the whole axis was removed, mergeFields already rejects delete vs edit.
      if(target && unit(next,axis)!==peer && hasQuantity(next,target))return target.label+"（换型）";
    }
    return null;
  }
  for(const {axis,label,values} of channels[b]){
    const original=unit(base,axis),myUnit=unit(mine,axis),latest=unit(head,axis);
    if(myUnit===latest)continue;
    if((myUnit!==original && changed(base,head,values)) || (latest!==original && changed(base,mine,values)))return label;
  }
  return null;
}
