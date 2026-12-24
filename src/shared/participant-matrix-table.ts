import { readChartMeasures, type MetricRow } from "./charts/chart-spec";
import type { MatrixDraft, MatrixParticipation } from "./matrix-document";
import type { WeightedRowResult } from "./matrix-scoring";
import { matrixIds, type ParticipantTable } from "./participant-table";

export interface MatrixExchange { schema:1; rowIds?:string[]; columnIds?:string[]; participation:MatrixParticipation }
export interface CsvMatrixContext {draft:MatrixDraft; visibleIndices:readonly number[]}

function obj(v:unknown):v is Record<string,unknown> {return !!v && typeof v==="object" && !Array.isArray(v);}
export function readMatrixExchange(raw:unknown,rows:readonly MetricRow[],n:number):MatrixExchange {
  if (!obj(raw)||raw.schema!==1||!rows.some(r=>r.participant)||!obj(raw.participation)||
      Object.keys(raw).some(k=>!["schema","rowIds","columnIds","participation"].includes(k))) throw new TypeError("矩阵参评映射无效。");
  const participation:Record<number,number[]>={};
  for(const [key,indices] of Object.entries(raw.participation)) {
    const j=Number(key);
    if (!Number.isInteger(j)||j<0||j>=n||String(j)!==key||!Array.isArray(indices)||new Set(indices).size!==indices.length||
        Array.from(indices).some(i=>!Number.isSafeInteger(i)||i<0||i>=rows.length)) throw new TypeError("矩阵参评行号或指标映射无效。");
    participation[j]=[...indices] as number[];
  }
  return {schema:1,...(raw.rowIds!==undefined&&{rowIds:matrixIds(raw.rowIds,rows.length,"行")}),
    ...(raw.columnIds!==undefined&&{columnIds:matrixIds(raw.columnIds,n,"列")}),participation};
}

/** The bound source and visible indices come from the very same matrixPublication as these results. */
export function matrixExchangeSource(ctx:CsvMatrixContext|undefined,r:WeightedRowResult,visible:readonly MetricRow[]):MetricRow {
  const i=ctx?.visibleIndices[r.originalIndex],draft=ctx?.draft;
  if (!draft || i===undefined || !Number.isSafeInteger(i) || draft.spec.kind!=="matrix" ||
      draft.spec.rows[i] !== (r.sourceRow ?? r.row) || visible[r.originalIndex] !== r.row || draft.intervalTransfer || draft.boxTransfer || draft.fixedSideOrigin || draft.gainOrigin) {
    throw new TypeError("不能核对这条参评行对应的原始矩阵；请保留完整可编辑 JSON。");
  }
  const source=draft.spec.rows[i];
  if (r.sourceRow) {
    const excluded=draft.spec.measures.flatMap((_,j)=>draft.appearance.participation[j]?.includes(i) === false ? [j] : []);
    if (!r.notEntered || excluded.length!==r.notEntered.length || excluded.some((j,k)=>j!==r.notEntered![k]) ||
        r.row.participant!==source.participant || r.row.name!==source.name || r.row.provider!==source.provider ||
        r.row.values.length!==source.values.length || r.row.values.some((v,j)=>v!==(excluded.includes(j)?null:source.values[j]))) {
      throw new TypeError("不能核对参评原值映射；请保留完整可编辑 JSON。");
    }
  }
  return source;
}

export function matrixExchangeCell(ctx:CsvMatrixContext|undefined,r:WeightedRowResult,visible:readonly MetricRow[],first:boolean):string {
  const source=matrixExchangeSource(ctx,r,visible),draft=ctx!.draft,i=ctx!.visibleIndices[r.originalIndex];
  const rowId=draft.rowIds===undefined?null:matrixIds(draft.rowIds,draft.spec.rows.length,"行")[i];
  const columnIds=draft.columnIds===undefined?undefined:matrixIds(draft.columnIds,draft.spec.measures.length,"列");
  return JSON.stringify({rowId,participant:source.participant??null,group:source.group,
    ...(source.publicApi!==undefined&&{publicApi:source.publicApi}),
    roster:draft.spec.measures.map((_,j)=>draft.appearance.participation[j]?.includes(i)??null),
    ...(first&&{columns:draft.spec.measures.map((measure,j)=>({id:columnIds?.[j]??null,measure}))})});
}

export function matrixExchangeColumns(table:ParticipantTable, count:number) {
  const cols=table.columns;
  if (!Array.isArray(cols)||cols.length!==count) throw new TypeError("参评表的指标数与原指标声明不符。");
  const values=cols.map(x=>{
    if (!obj(x)||Object.keys(x).length!==2||!("id" in x)||!("measure" in x)||!obj(x.measure)||
        Object.keys(x.measure).some(k=>!["label","format","better","scale","reversed","role","unit","componentOf","comparisonGroup"].includes(k))) {
      throw new TypeError("参评表含未声明的指标字段。");
    }
    return x;
  });
  const measures=readChartMeasures(values.map(c=>c.measure!),1);
  if(values.some((c,i)=>!obj(c.measure) || c.measure.unit!==measures[i].unit || c.measure.label!==measures[i].label)) throw new TypeError("参评矩阵的指标名与登记单位须使用完整原文，不可自动清理。");
  return {measures,ids:values.map(c=>c.id)};
}

export function decodeMatrixExchange(table:ParticipantTable, columns:ReturnType<typeof matrixExchangeColumns>, rows:readonly MetricRow[]) {
  const {measures,ids}=columns;
  const cellRows=[...table.cells.values()];
  if (cellRows.length!==rows.length||cellRows.some(r=>r.roster?.length!==measures.length)) throw new TypeError("参评名单与原始行列数不符。");
  const participation:Record<number,number[]>={};
  measures.forEach((_,j)=>{
    const explicit=cellRows[0].roster![j]!==null;
    if (cellRows.some(r=>(r.roster![j]!==null)!==explicit)) throw new TypeError("同一指标的参评名单声明不一致。");
    if(explicit) participation[j]=cellRows.flatMap((r,i)=>r.roster![j]?[i]:[]);
  });
  const mapping=readMatrixExchange({schema:1,participation,...(table.hasRowIds&&{rowIds:cellRows.map(r=>r.rowId)}),
    ...(ids.some(id=>id!==null)&&{columnIds:ids})},rows,measures.length);
  return {measures,mapping};
}
