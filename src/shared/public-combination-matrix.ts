import type {ChartMeasure} from "./charts/chart-spec";
import {readPublicMeasurements,type PublicMeasurement} from "./matrix-public-sources";
import {assertRegisteredMeasureUnit} from "./matrix-import";
import {exactPublicationObject as exact,publicationIssue as invalid,publicationText as text,readPublicComposition,type PublicComposition} from "./public-participant";

/** Public value states concern this column's roster, not a claim about an independent experiment. */
export type PublicMatrixCell={state:"registered"|"missing"|"not-entered";value:number|null;rank:number|null};
export interface CombinationMatrixRow {id:string;name:string;provider:string;composition:PublicComposition|null;variant:number|null;cells:PublicMatrixCell[]}
export interface CombinationMatrixColumn {id:string;label:string;unit:string|null;displayUnit:string|null;format:ChartMeasure["format"];better:ChartMeasure["better"];
  role:NonNullable<ChartMeasure["role"]>;weight:number;enteredCount:number;registeredCount:number}
export interface CombinationMatrixPublication {schema:6;kind:"matrix";mode:"raw-cells";title:string;rowOrder:"authored"|"frozen-display";
  valueBasis:"author-registered-not-independently-verified";columns:CombinationMatrixColumn[];rows:CombinationMatrixRow[];pk:{left:string;right:string}|null;
  sourcePolicy:"none"|"eligible-public-citations";citations:PublicMeasurement[]}
export const matrixValueBasis="author-registered-not-independently-verified" as const;
const natural=(x:unknown,cap:number,min=0):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=min&&x<=cap;
const neutral=(x:unknown,p:"p"|"c"):x is string=>typeof x==="string"&&/^[pc][1-9]\d{0,2}$/.test(x)&&x[0]===p&&Number(x.slice(1))<=(p==="p"?200:64);
const number=(x:unknown)=>{if(typeof x!=="number"||!Number.isFinite(x)||Math.abs(x)>1e15)return invalid();return x===0?0:x;};
function cell(x:unknown):PublicMatrixCell{
  if(!exact(x,["state","value","rank"])||x.state!=="registered"&&x.state!=="missing"&&x.state!=="not-entered")return invalid();
  if(x.state!=="registered"){if(x.value!==null||x.rank!==null)return invalid();return {state:x.state,value:null,rank:null};}
  if(x.rank!==null&&!natural(x.rank,200,1))return invalid();return {state:x.state,value:number(x.value),rank:x.rank};
}
function column(x:unknown):CombinationMatrixColumn{
  if(!exact(x,["id","label","unit","displayUnit","format","better","role","weight","enteredCount","registeredCount"])||!neutral(x.id,"c")||
    x.format!=="number"&&x.format!=="usd"&&x.format!=="percent"&&x.format!=="date"||x.better!=="higher"&&x.better!=="lower"||
    x.role!=="score"&&x.role!=="uncertainty"&&x.role!=="sample-count"||typeof x.weight!=="number"||!Number.isFinite(x.weight)||x.weight<0||x.weight>100||
    x.role!=="score"&&x.weight!==0||
    !natural(x.enteredCount,200)||!natural(x.registeredCount,x.enteredCount))return invalid();
  const label=text(x.label,120),unit=x.unit===null?null:text(x.unit,32);
  const displayUnit=x.displayUnit===null?null:text(x.displayUnit,32);
  assertRegisteredMeasureUnit(label,unit??undefined);
  if(displayUnit!==null){if(unit!==null?displayUnit!==unit:!/^(?:ms|s|μs|µs|毫秒|秒|分钟|小时|%|USD)$/iu.test(displayUnit))return invalid();
    assertRegisteredMeasureUnit(label,displayUnit);}
  return {id:x.id,label,unit,displayUnit,format:x.format,better:x.better,
    role:x.role,weight:x.weight,enteredCount:x.enteredCount,registeredCount:x.registeredCount};
}
function row(x:unknown,width:number):CombinationMatrixRow{
  if(!exact(x,["id","name","provider","composition","variant","cells"])||!neutral(x.id,"p")||!Array.isArray(x.cells)||x.cells.length!==width||
    x.variant!==null&&(!natural(x.variant,200,1)||x.composition===null))return invalid();
  return {id:x.id,name:text(x.name,120),provider:text(x.provider,60),composition:x.composition===null?null:readPublicComposition(x.composition),
    variant:x.variant,cells:Array.from(x.cells,cell)};
}
/** Competition rank within one visible score column only; no mean, weights, source lookup or conversion. */
export function rawCellSummary(rows:readonly CombinationMatrixRow[],j:number,col:Pick<CombinationMatrixColumn,"role"|"better">){
  const entered=rows.filter(r=>r.cells[j].state!=="not-entered").length;
  const values=rows.flatMap(r=>r.cells[j].state==="registered"?[r.cells[j].value!]:[]);
  const ranks=new Map<number,number>();if(col.role==="score"){
    values.sort((a,b)=>col.better==="lower"?a-b:b-a);values.forEach((value,i)=>{if(!ranks.has(value))ranks.set(value,i+1);});
  }
  return {entered,registered:values.length,ranks};
}
export function recomputeCombinationMatrix(input:unknown):CombinationMatrixPublication {
  if(!exact(input,["schema","kind","mode","title","rowOrder","valueBasis","columns","rows","pk","sourcePolicy","citations"])||input.schema!==6||
    input.kind!=="matrix"||input.mode!=="raw-cells"||input.rowOrder!=="authored"&&input.rowOrder!=="frozen-display"||input.valueBasis!==matrixValueBasis||
    input.sourcePolicy!=="none"&&input.sourcePolicy!=="eligible-public-citations"||!Array.isArray(input.columns)||!input.columns.length||input.columns.length>64||
    !Array.isArray(input.rows)||!input.rows.length||input.rows.length>200)return invalid();
  const columns=Array.from(input.columns,column),rows=Array.from(input.rows,x=>row(x,columns.length));
  const ri=new Map(rows.map((r,i)=>[r.id,i])),ci=new Map(columns.map((c,j)=>[c.id,j]));
  if(ri.size!==rows.length||ci.size!==columns.length||!rows.some(r=>r.composition))return invalid();
  if(input.rowOrder==="authored"&&rows.some((r,i)=>i>0&&Number(r.id.slice(1))<=Number(rows[i-1].id.slice(1))))return invalid();
  for(const [j,c] of columns.entries()){
    const check=rawCellSummary(rows,j,c);if(c.enteredCount!==check.entered||c.registeredCount!==check.registered)return invalid();
    for(const r of rows){const x=r.cells[j];if(x.rank!==(x.state==="registered"?check.ranks.get(x.value!)??null:null))return invalid();}
  }
  let pk:CombinationMatrixPublication["pk"]=null;if(input.pk!==null){
    const pair=input.pk;if(!exact(pair,["left","right"])||!neutral(pair.left,"p")||!neutral(pair.right,"p")||pair.left===pair.right||
      !ri.has(pair.left)||!ri.has(pair.right))return invalid();pk={left:pair.left,right:pair.right};
  }
  const citations=readPublicMeasurements(input.citations,rows.map(r=>r.id),columns.map(c=>c.id));
  if(citations.length&&input.sourcePolicy==="none")return invalid();
  let last=-1;for(const cite of citations){const i=ri.get(cite.rowId)!,j=ci.get(cite.columnId)!,at=i*columns.length+j;
    if(at<=last||rows[i].composition||rows[i].cells[j].state!=="registered"||columns[j].role!=="score"||columns[j].weight<=0)return invalid();last=at;}
  return {schema:6,kind:"matrix",mode:"raw-cells",title:text(input.title,100),rowOrder:input.rowOrder,valueBasis:matrixValueBasis,columns,rows,pk,sourcePolicy:input.sourcePolicy,citations};
}
export function combinationMatrixBody(value:unknown):string{return JSON.stringify(recomputeCombinationMatrix(value));}
export function decodeCombinationMatrix(wire:string):CombinationMatrixPublication{
  if(typeof wire!=="string"||wire.length>4*1024*1024)return invalid();
  const snap=recomputeCombinationMatrix(JSON.parse(wire));if(JSON.stringify(snap)!==wire)return invalid();return snap;
}
