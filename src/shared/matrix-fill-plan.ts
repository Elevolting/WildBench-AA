// Targets are stable row/column IDs, never current viewport or row numbers.
type FillMode = "copy" | "increment";
type Cell = { row: string; value: number | null };
type Measure = { column: string; unit?: string; format: "number" | "usd" | "percent" | "date"; better: "higher" | "lower" };
export type MatrixFillPlan = {
  measure: Measure; seeds: Cell[]; destinations: (Cell & {next: number | null})[];
};
const same = (a: number|null,b: number|null) => a===b;
const valid = (v: unknown): v is number => typeof v==="number" && Number.isFinite(v) && Math.abs(v)<=1e15;

function decimal(value: number) {
  const [head,exponent = "0"] = String(value).split("e");
  const [whole,part=""] = head.split(".");
  return { n: BigInt(whole + part), scale: part.length - Number(exponent) };
}
function sequence(first: number, second: number) {
  const a=decimal(first), b=decimal(second), scale=Math.max(a.scale,b.scale);
  const left=a.n*BigInt(10)**BigInt(scale-a.scale), right=b.n*BigInt(10)**BigInt(scale-b.scale);
  const delta=right-left;
  let previous=second;
  return (distance: number) => {
    const exact=right+BigInt(distance)*delta;
    const next=Number(`${exact}e${-scale}`);
    if (delta!==BigInt(0) && next===previous) throw new RangeError("当前数值精度无法分辨相邻填充值。");
    previous=next;
    return next;
  };
}

export function planMatrixFill(measure: Measure, band: readonly Cell[], source: readonly string[], through: string, mode: FillMode): MatrixFillPlan {
  if (!measure.column || !["copy","increment"].includes(mode) || source.length!==(mode==="copy"?1:2) ||
    new Set(band.map(cell=>cell.row)).size!==band.length) throw new TypeError("填充需要明确且唯一的行列。");
  const start=band.findIndex(cell=>cell.row===source[0]),end=band.findIndex(cell=>cell.row===through);
  if (start<0 || end<start+source.length || end-start>=500 ||
    source.some((row,i)=>band[start+i]?.row!==row)) throw new RangeError("源行和目标范围须连续，且不得超过 500 行。");
  const seeds=band.slice(start,start+source.length).map(item=>({...item}));
  if (seeds.some(item=>item.value!==null&&!valid(item.value))) throw new TypeError("源格数值不合法。");
  const values=seeds.map(seed=>seed.value);
  const [first, second] = values;
  let continuation: ((distance: number) => number) | undefined;
  if (mode==="increment") {
    if (measure.format==="date" || !valid(first) || !valid(second)) throw new TypeError("递增需要两个有效数值，日期或缺测不能作为种子。");
    continuation=sequence(first,second);
  }
  const destinations=band.slice(start+source.length,end+1).map((cell,i)=>{
    const next=continuation ? continuation(i+1) : first;
    if (next!==null&&!valid(next)) throw new RangeError("填充值超出允许范围。");
    return {...cell,next: next===0?0:next};
  });
  return {measure:{...measure},seeds,destinations};
}

export function verifiedFillChanges(plan: MatrixFillPlan, measure: Measure, band: readonly Cell[]) {
  const first=band.findIndex(cell=>cell.row===plan.seeds[0].row);
  const all=[...plan.seeds,...plan.destinations];
  if (measure.column!==plan.measure.column || measure.unit!==plan.measure.unit ||
    measure.format!==plan.measure.format || measure.better!==plan.measure.better || first<0 ||
    all.some((cell,i)=>band[first+i]?.row!==cell.row || !same(band[first+i]?.value,cell.value))) {
    throw new Error("原格、目标格或列单位已变化；请重新预览，不做覆盖。");
  }
  return plan.destinations.filter(cell=>!same(cell.value,cell.next)).map(({row,next})=>({row,column:measure.column,value:next}));
}
