import { participantCaption, participantLabelScope } from "../../../../shared/participant-display";
import { storageDigest } from "../../storage-receipts";
import { pinWorkDestination } from "../../work-session-headers";
import type { MatrixSession } from "./studio-matrix-session";

type ScopeIntent = { mode: "fixed"; ids: readonly string[] } | { mode: "dynamic"; confirmed: true };
const stale = "原工作库、交接副本或保存版本已变化。请取消本次选择，重新核对后再打开。";
function requireCurrent(condition: unknown): asserts condition {
  if (!condition) throw new Error(stale);
}
function equal(a: readonly number[] | undefined, b: readonly number[] | undefined) {
  if (a === undefined || b === undefined) return a === b;
  const selected = new Set(b);
  return a.length === b.length && a.every(i => selected.has(i));
}

/** Pin a single confirmed recipient revision. Public captions and short local row codes are for display only. */
export async function handoffMarkdownTarget(session: MatrixSession) {
  const j = session.joined, base = session.currentDraft(), handoff = base.privateHandoff, ids = base.rowIds;
  requireCurrent(j && handoff && ids && j.id === session.draftId && handoff.library === j.library && handoff.workId === j.id &&
    j.version > 0 && base === session.saved.draft && session.saveStatus.state === "saved" && !session.saved.issue);
  const id = j.id, version = j.version, slot = session.slotGeneration.current, binding = pinWorkDestination(j.library);
  const owner = () => binding() && j.id === id && session.slotGeneration.current === slot;
  const pinned = () => requireCurrent(owner() && j.version === version);
  pinned();
  requireCurrent(ids.length === base.spec.rows.length && new Set(ids).size === ids.length && ids.every(Boolean));
  const captions = participantLabelScope(base.spec.rows.map((r,i) => ({ ...r, rowId: ids[i] })));
  const hashes = await Promise.all(ids.map(rowId => storageDigest(rowId)));
  pinned(); requireCurrent(session.currentDraft() === base && hashes.every((v): v is string => v !== null));
  const options = captions.flatMap((r, i) => {
    if (r.hidden) return [];
    const h = hashes[i]; let n = 8;
    while (n < h.length && hashes.some((x,j) => i !== j && x.slice(0,n) === h.slice(0,n))) n += 2;
    requireCurrent(!hashes.some((x,j) => i !== j && x.slice(0,n) === h.slice(0,n)));
    return [{ id: ids[i], tag: h.slice(0,n), label: [r.name, participantCaption(r)].filter(Boolean).join(" · ") }];
  });
  const visible = new Set(options.map(row => row.id)), old = base.spec.selection;
  const initialIds = old === undefined ? options.map(row => row.id) : old.map(i => ids[i]).filter(id => visible.has(id));
  let submitted = false;
  return { title: base.spec.title, version, options, initialIds, dynamic: old === undefined,
    async save(intent: ScopeIntent, stillOpen: () => boolean): Promise<string> {
      if (submitted) throw new Error("本次保存已经送交核对，不会重复提交。请取消后核对当前副本。");
      pinned(); requireCurrent(stillOpen() && session.currentDraft() === base);
      if (!visible.size) throw new Error("没有可选的可见行，本次不会保存或复制。");
      let selection: number[] | undefined;
      if (intent.mode === "fixed") {
        const picked = new Set(intent.ids);
        if (!picked.size || picked.size !== intent.ids.length || intent.ids.some(id => !visible.has(id)))
          throw new Error("须勾选当前副本中至少一条可见行；隐藏、失效或重复行不能保存。");
        selection = ids.flatMap((rowId, i) => picked.has(rowId) ? [i] : []);
      } else if (intent.mode !== "dynamic" || intent.confirmed !== true) throw new Error("请单独确认恢复动态全部可见。");
      if (equal(selection, old)) return "范围与已存设置相同，未生成新版本；尚未复制 Markdown。";
      const spec = { ...base.spec };
      if (selection === undefined) delete spec.selection;
      else spec.selection = selection;
      submitted = true;
      const ok = await session.commitDraft({ ...base, spec }, () => {
        // commitDraft can already expose its own optimistic draft; the strict write rechecks the original head and body.
        requireCurrent(stillOpen()); pinned();
      });
      const saved = session.currentDraft();
      if (!ok || !stillOpen() || !owner() || j.version !== version + 1 ||
          saved.privateHandoff?.workId !== id || saved.privateHandoff.archiveSha256 !== handoff.archiveSha256 ||
          saved.rowIds?.length !== ids.length || !saved.rowIds.every((x,i)=>x === ids[i]) || !equal(saved.spec.selection, selection))
        throw new Error("没有核实本次分享范围。请核对副本的已存版本；不会自动重发或复制。");
      return (selection === undefined ? "已保存动态全部可见范围" : "已保存固定的 " + selection.length + " 行") +
        "（v" + j.version + "）；尚未复制 Markdown。";
    }
  };
}
export type HandoffMarkdownTarget = Awaited<ReturnType<typeof handoffMarkdownTarget>>;
