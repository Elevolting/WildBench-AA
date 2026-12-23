type BreakRow={id:string;breakBefore?:boolean};

/** The form can display both missing and false as unchecked. Remember only an
 * author's explicit false, by stable ID, outside the persisted chart. Checking
 * an unmarked row does not invent an explicit false on the return trip. */
export function bandBreakDraft(initial:readonly BreakRow[]) {
  const offIds=(rows:readonly BreakRow[])=>rows.filter(r=>r.breakBefore===false).map(r=>r.id);
  let explicit=new Set(offIds(initial)), generation=0;
  return {
    capture() {
      const current=generation;
      return (id:string):boolean|null=>current===generation?explicit.has(id):null;
    },
    leaveVisual(){generation++;},
    readJson(before:readonly BreakRow[],next:readonly BreakRow[]){
      // A read-only mode round trip must not make a temporary true permanent.
      // An explicit JSON false or omission, conversely, is a new source choice.
      const wasOn=new Set(before.filter(r=>r.breakBefore===true && explicit.has(r.id)).map(r=>r.id));
      explicit=new Set(next.filter(r=>r.breakBefore===false || (r.breakBefore===true && wasOn.has(r.id))).map(r=>r.id));
      generation++;
    },
    paste(before:readonly BreakRow[],incoming:readonly BreakRow[],append:boolean){
      const kept=append?before.filter(r=>explicit.has(r.id)).map(r=>r.id):[];
      explicit=new Set([...kept,...offIds(incoming)]);
      if(!append)generation++;
    },
  };
}
