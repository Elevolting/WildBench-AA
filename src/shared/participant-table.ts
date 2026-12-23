/** Explicit file exchange, not a publication or proof that a row was tested. */
import { parseRowsWithLocation } from "./delimited-table";
import { readDocumentJson, type JsonValue } from "./document-json";
import { readParticipantField, type BenchmarkParticipant } from "./benchmark-participant";

export type ParticipantTableKind = "ranking" | "matrix";
export const entryHeader = "参评项〔WildBench v1 JSON〕";
export const entryModelHeader = (kind:ParticipantTableKind) => "模型〔WildBench 参评表 v1·" + (kind==="matrix"?"矩阵":"单榜") + "〕";
export const entryFileNote = "参评 CSV 含所选行的配置与标识；不作为原测出处备份，完整作品请用 JSON。";

function obj(v:unknown):v is Record<string,unknown> { return !!v && typeof v==="object" && !Array.isArray(v); }
export function matrixIds(ids:unknown, n:number, field:string): string[] {
  if (!Array.isArray(ids) || ids.length!==n || new Set(ids).size!==n ||
      Array.from(ids).some(id=>typeof id!=="string" || !/^[a-z0-9_-]{1,128}$/i.test(id))) throw new TypeError(field+" 的标识不完整、非法或重复。");
  return [...ids] as string[];
}
export interface ParticipantCell { rowId?:string; participant?:BenchmarkParticipant; group?:string; publicApi?:boolean|null; roster?: (boolean|null)[] }
export interface ParticipantTable { cells: Map<number,ParticipantCell>; columns?:JsonValue; hasRowIds:boolean; }

export function readParticipantTable(text:string, kind:ParticipantTableKind) {
  const rows=parseRowsWithLocation(text), first=rows[0]?.cells[0];
  const looksMarked=first?.startsWith("模型〔WildBench 参评表 ") && (rows[0].cells[1]==="厂商" || rows[0].cells.at(-1)===entryHeader);
  if (!looksMarked) {
    if (rows[0]?.cells.at(-1)===entryHeader && rows.slice(1).some(r=>/^\s*\{/.test(r.cells.at(-1)??""))) {
      throw new TypeError("参评项 JSON 缺少声明版本的首列，不能将其解释为普通数值指标。");
    }
    return {rows,table:undefined};
  }
  const head=rows[0].cells;
  if (first!==entryModelHeader(kind) || head.at(-1)!==entryHeader || head.filter(h=>h===entryHeader).length!==1 || head[1]!=="厂商") {
    throw new TypeError("参评交换表的种类、版本或列位置不符：保留原首列、厂商和末尾参评项列。");
  }
  const cells=new Map<number,ParticipantCell>(), seen=new Map<string,string>(), ids=new Set<string>();
  const table:ParticipantTable={cells,hasRowIds:false};
  const stripped=rows.map(({cells:line,...location},i)=>{
    const result={...location,cells:line.slice(0,-1)};
    if (!i) { result.cells[0]="模型"; return result; }
    const at="第 "+location.firstLine+" 行第 "+head.length+" 列";
    if (line.length!==head.length) throw new TypeError(at+" 的参评交换记录不完整。");
    let raw:JsonValue;
    try { raw=readDocumentJson(line.at(-1)!); } catch { throw new TypeError(at+" 的参评项不是有效 JSON，整表未导入。"); }
    const allowed=kind==="matrix"?["rowId","participant","roster","group","publicApi","columns"]:["rowId","participant"];
    if (!obj(raw) || Object.keys(raw).some(k=>!allowed.includes(k)) || !Object.hasOwn(raw,"rowId") || !Object.hasOwn(raw,"participant")) {
      throw new TypeError(at+" 的参评项字段不完整或含未声明字段。");
    }
    const id=raw.rowId;
    if (id!==null && (typeof id!=="string" || !id || id.trim()!==id || /\p{Cc}/u.test(id) ||
        (kind==="matrix"?!/^[a-z0-9_-]{1,128}$/i.test(id):id.length>80) || ids.has(id))) throw new TypeError(at+" 的行标识非法或重复。");
    if (id!==null) ids.add(id);
    const cell:ParticipantCell={...(id===null?{}:{rowId:id}),...readParticipantField(raw.participant===null?undefined:raw.participant,at,seen)};
    if (kind==="matrix") {
      if (!Array.isArray(raw.roster) || !raw.roster.length || raw.roster.length>64 ||
          raw.roster.some(x=>x!==null && typeof x!=="boolean")) throw new TypeError(at+" 的按列参评名单无效。");
      cell.roster=raw.roster as (boolean|null)[];
      if (raw.group!==undefined) {
        if (typeof raw.group!=="string" || !raw.group.trim() || raw.group.trim()!==raw.group || raw.group.length>70) throw new TypeError(at+" 的分组标签无效。");
        cell.group=raw.group;
      }
      if (raw.publicApi!==undefined) {
        if (raw.publicApi!==null && typeof raw.publicApi!=="boolean") throw new TypeError(at+" 的公开 API 标记无效。");
        cell.publicApi=raw.publicApi;
      }
      if (Object.hasOwn(raw,"columns")) {
        if (Object.hasOwn(table,"columns")) throw new TypeError(at+" 的原指标声明重复：整表只可有一份。");
        table.columns=raw.columns;
      }
    }
    cells.set(location.firstLine,cell);
    return result;
  });
  if (kind==="matrix" && !Object.hasOwn(table,"columns")) throw new TypeError("参评矩阵缺少原指标声明，整表未导入。");
  table.hasRowIds=ids.size>0;
  if (!cells.size || !seen.size || (kind==="matrix" && ids.size>0 && ids.size!==cells.size)) {
    throw new TypeError("参评交换表须有明确参评配置，矩阵行标识不能只给部分行。");
  }
  return {rows:stripped,table};
}
