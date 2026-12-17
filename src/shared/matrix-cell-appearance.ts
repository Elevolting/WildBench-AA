export interface CellId { row: string; column: string }
export interface CellDisplay extends CellId { color?: string; decimals?: number }
export interface CellDisplayChange { color?: string|null; decimals?: number|null }
const id = (value: unknown): value is string => typeof value==='string' && value.length>0 && value.length<=128 && !/[\u0000-\u001f]/u.test(value);
const color = (value: unknown): value is string => typeof value==='string' && /^#[a-f\d]{6}$/iu.test(value);
const decimals = (value: unknown): value is number => Number.isInteger(value) && Number(value)>=0 && Number(value)<=8;
export function matrixCellKey({row,column}:CellId){return JSON.stringify([row,column]);}

export function matrixCellRect(rows: readonly string[], columns: readonly string[], first:CellId,last:CellId):CellId[] {
  if(new Set(rows).size!==rows.length||new Set(columns).size!==columns.length)
    throw new Error('行列标识重复，请先刷新作品。');
  const r=[rows.indexOf(first.row),rows.indexOf(last.row)].sort((a,b)=>a-b);
  const c=[columns.indexOf(first.column),columns.indexOf(last.column)].sort((a,b)=>a-b);
  const n=(r[1]-r[0]+1)*(c[1]-c[0]+1);
  if(r[0]<0||c[0]<0||n>500)throw new Error('选区已失效或超过 500 格。');
  return rows.slice(r[0],r[1]+1).flatMap(row=>columns.slice(c[0],c[1]+1).map(column=>({row,column})));
}

export function readMatrixCellDisplay(value: unknown):CellDisplay[] {
  if(!Array.isArray(value)||value.length>2000) throw new TypeError('作品最多有 2000 格独立外观。');
  const used=new Set<string>();
  return value.map((raw:unknown)=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new TypeError('格外观格式无效。');
    const x=raw as Partial<CellDisplay>;
    if(!id(x.row)||!id(x.column)||(x.color!==undefined&&!color(x.color))||
      (x.decimals!==undefined&&!decimals(x.decimals))||(x.color===undefined&&x.decimals===undefined)) {
      throw new TypeError('格外观标识、颜色或小数位无效。');
    }
    const entry={row:x.row,column:x.column,...(x.color!==undefined?{color:x.color.toLowerCase()}:{}),
      ...(x.decimals!==undefined?{decimals:x.decimals===0?0:x.decimals}:{})};
    const key=matrixCellKey(entry);
    if(used.has(key))throw new TypeError('同一格外观不能重复。');
    used.add(key);return entry;
  });
}

export function applyCellDisplay(current:readonly CellDisplay[],ids:readonly CellId[],patch: CellDisplayChange): CellDisplay[] {
  if((patch.color!==undefined&&patch.color!==null&&!color(patch.color))||
     (patch.decimals!==undefined&&patch.decimals!==null&&!decimals(patch.decimals))) throw new TypeError('色值或小数位无效。');
  const map=new Map(current.map(x=>[matrixCellKey(x),x]));
  for(const target of ids) {
    const key=matrixCellKey(target), old=map.get(key);
    const nextColor=patch.color===undefined?old?.color:patch.color??undefined;
    const nextDecimals=patch.decimals===undefined?old?.decimals:patch.decimals??undefined;
    if(nextColor===undefined&&nextDecimals===undefined) map.delete(key);
    else map.set(key,{...target,color:nextColor,decimals:nextDecimals});
  }
  return readMatrixCellDisplay([...map.values()]);
}
