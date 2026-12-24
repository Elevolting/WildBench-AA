"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { RankedModel } from "../../../../shared/ranking";
import { parseRankingInput } from "../../_leaderboards/ranking-input";
import { useUnsavedWarning } from "../../use-unsaved-warning";
import dialogs from "../../editor-dialog.module.css";
import ui from "../_matrix/matrix-rect-paste-control.module.css";
import type { RankingRelativeRow } from "./studio-ranking-relative-row";

type Props = {
  row: RankedModel;
  identity: string;
  title: string;
  work: { id: string; version: number };
  position: { index: number; count: number };
  close: () => void;
  commit: (step: RankingRelativeRow) => Promise<void>;
};

export function StudioRankingRowActions({ row, identity, title, work, position, close, commit }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const submitted = useRef<RankingRelativeRow | undefined>(undefined), running = useRef(false);
  const [kind, setKind] = useState<"copy" | "before" | "after" | "hide" | "up" | "down" | "delete">();
  const [values, setValues] = useState({ name: "", provider: "", score: "" });
  const [busy, setBusy] = useState(false), [issue, setIssue] = useState("");
  const [submittedState, setSubmittedState] = useState(false);
  const insertion = kind === "before" || kind === "after";
  const parsed = insertion && values.score.trim() ? parseRankingInput("score", values.score, undefined) : undefined;
  const scoreError = parsed && "error" in parsed ? parsed.error : undefined;
  const invalid = !kind || (insertion && (!values.name.trim() || !values.provider.trim() || !values.score.trim() || Boolean(scoreError)));
  useUnsavedWarning(Boolean(values.name || values.provider || values.score || busy || submittedState));
  useLayoutEffect(() => {
    const dialog = ref.current;dialog?.showModal();
    return () => dialog?.close();
  }, []);
  async function apply() {
    if (running.current || invalid || !kind || !row.rowId) return;
    running.current=true;setBusy(true);setIssue("");
    try {
      const anchor = row.rowId;
      const command: RankingRelativeRow = submitted.current ??= kind === "copy" 
        ? { anchor, newId: crypto.randomUUID(), kind: "copy" }
        : kind === "before" || kind === "after"
          ? { anchor, newId: crypto.randomUUID(), kind: "insert", side: kind, ...values }
          : kind === "hide" ? { anchor, kind: "set-hidden", hidden: !row.hidden }
            : kind === "up" || kind === "down" ? { anchor, kind: "move", direction: kind === "up" ? -1 : 1 }
              : { anchor, kind: "delete" };
      setSubmittedState(true);
      await commit(command);
      close();
    } catch (error) {
      setIssue(error instanceof Error ? error.message : String(error));
    } finally { running.current=false;setBusy(false); }
  }
  return <dialog id="studio-ranking-row-dialog" ref={ref} className={`${dialogs.panel} ${ui.dialog} ${ui.unitDialog}`} aria-labelledby="studio-ranking-row-command"
    onCancel={event=>{event.preventDefault();if (!running.current) close();}}>
    <h2 id="studio-ranking-row-command">单榜行操作</h2>
    <p>目标作品：<strong>{title}</strong> · {work.id.slice(-8)} · v{work.version}</p>
    <p>定位行：{identity} · {row.provider} · {row.rowId?.slice(-8)}{row.hidden ? " · 隐藏" : ""}</p>
    <label>操作<select id="studio-ranking-row-kind" value={kind ?? ""} disabled={busy || submittedState}
      onChange={event=>setKind(event.target.value as typeof kind)}>
      <option value="">请选择</option>
      <option value="copy">复制整行到下方</option>
      <option value="before">在批表上方插入</option>
      <option value="after">在批表下方插入</option>
      <option value="hide">{row.hidden ? "显示此行" : "隐藏此行"}</option>
      <option value="up" disabled={position.index <= 0}>向上移动一行</option>
      <option value="down" disabled={position.index >= position.count - 1}>向下移动一行</option>
      <option value="delete" disabled={position.count <= 1}>删除此行</option>
    </select></label>
    {kind === "copy" && <p>原行保持不变；副本沿用原值、已有来源和显示状态，分配独立行标识。</p>}
    {(kind === "up" || kind === "down") && <p>移动后按手动顺序展示。测量值与来源不受影响。</p>}
    {kind === "hide" && <p>只改变显示，不删除此行或其测量。</p>}
    {kind === "delete" && <p>只删除上面明确选中的行，可以撤销。榜单和其它行不删除。</p>}
    {insertion && <>
      <label>模型名称<input id="studio-ranking-row-name" disabled={busy || submittedState} maxLength={120} value={values.name}
        onChange={event=>setValues({...values,name:event.target.value})}/></label>
      <label>厂商<input id="studio-ranking-row-provider" disabled={busy || submittedState} maxLength={60} value={values.provider}
        onChange={event=>setValues({...values,provider:event.target.value})}/></label>
      <label>分数<input id="studio-ranking-row-score" disabled={busy || submittedState} inputMode="decimal" value={values.score}
        onChange={event=>setValues({...values,score:event.target.value})}/></label>
      <p>上／下方指批表顺序，出图仍按原设定排名；新建行的副轴默认缺测。</p>
    </>}
    {(issue || scoreError) && <p role="alert">{issue || scoreError}</p>}
    <div className={dialogs.actions}>
      <button type="button" id="studio-ranking-row-cancel" disabled={busy} onClick={close}>取消行操作</button>
      <button type="button" id="studio-ranking-row-apply" className={ui.unitCommit} disabled={busy || invalid} onClick={()=>void apply()}>
        {submittedState ? "核对本次行操作" : kind === "delete" ? "确认删除此行" : "确认行操作"}
      </button>
    </div>
  </dialog>;
}
