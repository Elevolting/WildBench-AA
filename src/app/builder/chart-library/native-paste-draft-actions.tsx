import { nativePasteRowLimit } from "../../../shared/charts/native-observation-table";
import b from "../builder.module.css";

/** Previewing or rejecting a paste never consumes an ID; only an accepted
 * explicit append/replace creates rows. Cells, order and optional fields stay untouched. */
export function nativePasteDraftPlan<Row extends object>(rows: readonly Row[] | undefined, count: number, appendIssue?: string) {
  const overCapacity = !!rows && count + rows.length > nativePasteRowLimit;
  const canAppend = !!rows && !overCapacity && !appendIssue;
  return {
    overCapacity, canAppend, canReplace: !!rows,
    draftRows(append: boolean) {
      if (!rows || (append && !canAppend)) return undefined;
      return rows.map(row => ({ ...row, id: crypto.randomUUID() }));
    },
  };
}

type Flags = Pick<ReturnType<typeof nativePasteDraftPlan>, "overCapacity" | "canAppend" | "canReplace">;

/** Element factory, not a new component boundary. Keep the original controls,
 * wording, tab order and inline callback for either ordinary native paste field. */
export function nativePasteDraftActions(plan: Flags, consume: (append: boolean) => void) {
  return <>
    {plan.overCapacity && <p>{`追加后会超过 ${nativePasteRowLimit} 条；不能追加，仍可明确选择替换。`}</p>}
    <div className={b.nativePasteActions}>
      <button className={b.chipBtn} type="button" disabled={!plan.canAppend} onClick={() => consume(true)}>追加到草稿</button>
      <button className={b.chipBtn} type="button" disabled={!plan.canReplace} onClick={() => consume(false)}>替换全部草稿观测</button>
    </div>
  </>;
}
