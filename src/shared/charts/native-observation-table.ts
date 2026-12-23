import { checkBandObservation, type BandObservation } from "./band-line";
import { parseBandDateInput, parseChartDateInput } from "./chart-date-input";
import { numericText, parseDecimalNumber, parseNumeric } from "../ranking-number";

export interface ObservationColumn { label: string; nonnegative?: boolean; required?: boolean; utc?: boolean; }
export const nativePasteRowLimit = 500;
export const histogramColumns: readonly ObservationColumn[] = [{ label: "原值" }];
export const bandColumns: readonly ObservationColumn[] = [{ label: "X 值", required:true }, { label:"下界" }, { label:"中值" }, { label:"上界" }];
export const bandUtcColumns: readonly ObservationColumn[] = [{ label:"X 值", required:true, utc:true }, ...bandColumns.slice(1)];
export const bulletColumns: readonly ObservationColumn[] = [{ label: "实际值" }, { label: "目标值" }];
export const bubbleColumns: readonly ObservationColumn[] = [{ label: "X 值" }, { label: "Y 值" }, { label: "面积量", nonnegative: true }];

interface PastedObservation {name:string;provider:string;values:(number|null)[];breakBefore?:boolean}
export function parseObservationTable(input: string, columns: readonly ObservationColumn[]) {
  return readTable(input,columns,false);
}
/** The explicit, named seventh field exists only on band-line charts. Without
 * that exact header, keep the original six-field interpretation and shape. */
export function parseBandObservationTable(input:string,utc:boolean) {
  return readTable(input,utc?bandUtcColumns:bandColumns,true);
}
// Values are individual Tab-separated cells. A single comma without a
// decimal point could mean either a decimal separator or a thousands group.
// Only an explicit point or multiple comma groups disambiguate the spelling;
// the shared decimal-point reader still validates EVERY group before parsing.
function pastedNumber(cell:string):number|null {
  const text=numericText(cell),first=text.indexOf(",");
  if(first>=0 && (text.includes(".") || first!==text.lastIndexOf(","))) {
    return parseNumeric(text,"decimal-point");
  }
  return parseDecimalNumber(text);
}

function readTable(input:string,columns:readonly ObservationColumn[],band:boolean):PastedObservation[] {
  if (input.length > 120_000) throw new RangeError("粘贴内容超过 120000 字符。");
  const clean = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const lines = clean.split("\n"), names = ["名称", "厂商", ...columns.map(c => c.label)];
  const extended=band && lines[0]===[...names,"此前断开"].join("\t");
  const header = extended || lines[0] === names.join("\t");
  if (header) lines.shift();
  if (!lines.length || lines.length > nativePasteRowLimit) throw new RangeError(`每次须粘贴 1 至 ${nativePasteRowLimit} 条原观测。`);
  return lines.map((line, i) => {
    const rawCells=line.split("\t");
    const prefix = "粘贴第 " + (i + (header ? 2 : 1)) + " 行：";
    let breakBefore:boolean|undefined;
    if(extended){
      if(rawCells.length!==names.length+1)throw new TypeError(prefix+"含「此前断开」表头时须有完整七列；数字缺测保留空单元格。");
      const flag=rawCells.pop();
      if(flag!=="是" && flag!=="否")throw new TypeError(prefix+"「此前断开」只接受「是」或「否」，不可留空。");
      breakBefore=flag==="是";
    }
    const cells=rawCells.map(s=>s.trim());
    if (cells.length !== names.length) throw new TypeError(prefix + "需要 " + names.join("、") + "，以 Tab 分隔；缺测保留空单元格。");
    const [name, provider, ...raw] = cells;
    if (!name || name.length > 120 || !provider || provider.length > 60) throw new TypeError(prefix + "名称须为 1–120 个字符，厂商须为 1–60 个字符。");
    const values = raw.map((cell, j) => {
      const column = columns[j];
      if (cell === "") {
        if (column.required) throw new TypeError(prefix + column.label + "不可缺测。");
        return null;
      }
      const v = column.utc ? (band ? parseBandDateInput : parseChartDateInput)(cell) : pastedNumber(cell);
      if (v === null || !Number.isFinite(v) || Math.abs(v) > 1e15 || (column.nonnegative && v < 0)) {
        if(column.utc)throw new RangeError(prefix+column.label+"须为有效的 UTC 日期（YYYY-MM-DD）、ISO 时间或毫秒时间戳，绝对值不得超过 10¹⁵。");
        if(v===null && /[,，]/u.test(cell)) throw new RangeError(prefix+column.label+
          "的数字格式无法确定。只接受 1,234.5 或 1,234,567 这样的三位分组；1,234 请按原意写成 1234 或 1.234。数值不要附带货币符号、百分号或单位。");
        throw new RangeError(prefix + column.label + "须为绝对值不超过 10¹⁵ 的" + (column.nonnegative ? "非负" : "有限") + "十进制数。");
      }
      return v;
    });
    return { name, provider, values, ...(breakBefore===undefined?{}:{breakBefore}) };
  });
}

/** A malformed replacement must not first erase manually edited draft rows.
 * A collision with an OLD row, in contrast, concerns append only: replacing
 * that old row set remains a valid, explicit choice. Never change source IDs. */
export function bandPasteAppendIssue(rows:readonly {values:readonly (number|null)[]}[],existing:readonly Pick<BandObservation,"x">[]) {
  const old=new Set(existing.map(r=>r.x).filter(Number.isFinite));
  const used=new Map<number,number>();let issue:string|undefined;
  for(const [i,row] of rows.entries()){
    const [x,low,value,high]=row.values, prefix="粘贴的第 "+(i+1)+" 条观测";
    if(row.values.length!==4 || x===null)throw new TypeError("区间带粘贴须有 X、下界、中值和上界。");
    checkBandObservation({x,low,value,high},prefix);
    const first=used.get(x);
    if(first!==undefined)throw new RangeError(prefix+" 与第 "+(first+1)+" 条观测的 X 相同，不能确定连线次序。");
    used.set(x,i);
    if(!issue && old.has(x))issue=prefix+" 的 X 已在现有草稿中；不能追加。若要用这批数据整体替换，请明确选择替换。";
  }
  return issue;
}
