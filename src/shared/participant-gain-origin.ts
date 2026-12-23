import {readGainClaim,type GainClaim} from "./participant-gain";
import {sameFixedPin} from "./participant-fixed-side";
import {sameDocumentValue} from "./document-json";
export interface GainOrigin{schema:1;copyId:string;originalTitle:string;copyRows:[string,string];copyColumn:string;baseline:GainClaim;combination:GainClaim}
const bad=()=>new TypeError("增益作品必须保留两条明确的原记录、声明口径及独立行列；不会把现稿当作新实测。");
export function readGainOrigin(raw:unknown):GainOrigin{
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw bad();
  const r=raw as Record<string,unknown>,fields=["schema","copyId","originalTitle","copyRows","copyColumn","baseline","combination"];
  if(Object.keys(r).length!==fields.length||fields.some(k=>!Object.hasOwn(r,k))||r.schema!==1||typeof r.copyId!=="string"||
    !/^gain-[0-9a-f]{64}$/.test(r.copyId)||!Array.isArray(r.copyRows)||r.copyRows.length!==2||typeof r.originalTitle!=="string"||
    !r.originalTitle||r.originalTitle!==r.originalTitle.trim()||r.originalTitle.length>120||/\p{Cc}/u.test(r.originalTitle))throw bad();
  const p="gc-"+r.copyId.slice(5,29)+"-",ids:[string,string]=[p+"base",p+"combo"];
  if(r.copyRows[0]!==ids[0]||r.copyRows[1]!==ids[1]||r.copyColumn!==p+"metric")throw bad();
  const left=readGainClaim(r.baseline),right=readGainClaim(r.combination);
  if(!sameFixedPin(left.record.source,right.record.source)||left.record.entrant===right.record.entrant||
    left.record.row===right.record.row&&left.record.column===right.record.column&&left.record.run===right.record.run)throw bad();
  return {schema:1,copyId:r.copyId,originalTitle:r.originalTitle,copyRows:ids,copyColumn:r.copyColumn,baseline:left,combination:right};
}
export function gainOriginOf(text:unknown):GainOrigin|undefined{
  if(typeof text!=="string"||!text.includes("gainOrigin")&&!/"version"\s*:\s*6\b/.test(text))return undefined;
  const o=JSON.parse(text);if(!o||typeof o!=="object"||Array.isArray(o)||(!Object.hasOwn(o,"gainOrigin")&&o.version!==6))return undefined;
  if(o.version!==6||!Object.hasOwn(o,"gainOrigin"))throw bad();return readGainOrigin(o.gainOrigin);
}
export function unchangedGainOrigin(a?:GainOrigin,b?:GainOrigin){if(!sameDocumentValue(a,b))throw new TypeError("原实测声明及来源映射不可在既有增益作品上替换。编辑副本不会重测；请从原记录另建新的比较。");}
