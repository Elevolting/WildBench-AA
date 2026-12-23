import { useLayoutEffect, useRef, useState } from "react";
import type { HandoffMarkdownTarget } from "./handoff-markdown-target";
import styles from "../../builder.module.css";

interface Props {
  begin: () => Promise<HandoffMarkdownTarget>;
  canOpen: () => boolean;
  disabled: boolean;
  onLock: (locked: boolean) => void;
}

/** The checkbox list is local to this dialog. Saving never copies text or publishes a snapshot. */
export function HandoffMarkdownPicker({begin, canOpen, disabled, onLock}: Props) {
  const [target, setTarget] = useState<HandoffMarkdownTarget>();
  const [picked, setPicked] = useState<string[]>([]);
  const [mode,setMode] = useState<"unchanged"|"fixed"|"dynamic">("unchanged");
  const [dynamicConfirmed, confirmDynamic] = useState(false);
  const [phase, setPhase] = useState<"idle"|"opening"|"editing"|"saving"|"uncertain">("idle");
  const [message, setMessage] = useState("");
  const lease = useRef<{sent:boolean; target?:HandoffMarkdownTarget} | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => () => { lease.current = null; onLock(false); }, [onLock]);
  useLayoutEffect(() => {
    if (target && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [target]);

  function finish() {
    lease.current = null; dialog.current?.close(); setTarget(undefined); setPhase("idle"); onLock(false);
    button.current?.focus();
  }
  function cancel() {
    if (!lease.current || lease.current.sent || lease.current.target !== target) return;
    finish(); setMessage(phase === "uncertain" ? "已关闭本次选择，请刷新核对已存范围；未复制 Markdown。" : "已取消本次选择，未复制 Markdown。");
  }
  async function open() {
    if (disabled || !canOpen() || lease.current) return;
    const token: {sent:boolean; target?:HandoffMarkdownTarget} = {sent:false}; lease.current = token; onLock(true); setPhase("opening"); setMessage("");
    try {
      const t = await begin();
      if (lease.current !== token) return;
      token.target = t; setTarget(t); setPicked(t.initialIds); setMode("unchanged"); confirmDynamic(false); setPhase("editing");
    } catch(e) {
      if (lease.current !== token) return;
      finish(); setMessage(e instanceof Error ? e.message : "无法打开已保存的交接副本。");
    }
  }
  function fixed(ids: string[]) { if (!target || lease.current?.target !== target || lease.current.sent) return; setMode("fixed"); setPicked(ids); confirmDynamic(false); }
  async function save() {
    const token = lease.current;
    if (!token || token.sent || !target || token.target !== target || phase !== "editing" || !target.options.length ||
        mode === "unchanged" || (mode === "fixed" ? !picked.length : !dynamicConfirmed)) return;
    token.sent = true; setPhase("saving"); setMessage("");
    try {
      const result = await target.save(mode === "fixed" ? {mode,ids:picked} : {mode:"dynamic",confirmed:true},
        () => lease.current === token);
      if (lease.current !== token) return;
      finish(); setMessage(result);
    } catch(e) {
      if (lease.current !== token) return;
      token.sent = false; setPhase("uncertain");
      setMessage(e instanceof Error ? e.message : "未核实保存结果。请取消并核对当前副本，不会自动重发。");
    }
  }
  return <>
    <button type="button" id="studio-handoff-md-scope" ref={button} className={styles.iconBtn}
      disabled={disabled || phase !== "idle"} onClick={() => void open()}>选择 Markdown 分享行</button>
    {phase === "opening" && <small role="status">正在核对当前副本，暂不复制 Markdown。</small>}
    {!target && message && <small role="status">{message}</small>}
    {target && <dialog ref={dialog} aria-labelledby="studio-handoff-md-title" style={{maxWidth:"min(38rem, 92vw)",maxHeight:"84vh",overflow:"auto",overflowWrap:"anywhere"}}
      onCancel={event => { event.preventDefault(); cancel(); }}>
      <h3 id="studio-handoff-md-title">选择 Markdown 分享行</h3>
      <p>{target.title} · v{target.version}。已存范围：{target.dynamic ? "动态全部可见" : "固定行名单"}。</p>
      <p>这里只选择当前副本的可见行。勾选不会保存或复制；保存或取消后才能复制 Markdown。短行码只用于在此区分同名行。</p>
      <fieldset disabled={phase !== "editing"}><legend>固定分享名单</legend>
        <button type="button" onClick={() => fixed(target.options.map(r=>r.id))}>全选当前可见行（固定名单）</button>{" "}
        <button type="button" onClick={() => fixed([])}>清空勾选（不保存）</button>
        {target.options.map(r => <label key={r.id} style={{display:"block",paddingBlock:4}}>
          <input type="checkbox" checked={mode !== "dynamic" && picked.includes(r.id)}
            onChange={e => fixed(e.currentTarget.checked ? [...(mode === "dynamic" ? [] : picked), r.id] : picked.filter(i=>i!==r.id))} />{" "}
          {r.label} · 行码 {r.tag}
        </label>)}
        <p>保存固定名单后，未勾选和隐藏行均不在名单中；以后新增行不会自动选中。</p>
        <button type="button" onClick={()=>{setMode("dynamic");confirmDynamic(false);}}>改为动态全部可见…</button>
        {mode === "dynamic" && <label style={{display:"block"}}><input type="checkbox" checked={dynamicConfirmed}
          onChange={e=>confirmDynamic(e.currentTarget.checked)} /> 我确认包含全部当前可见行，以及以后新增或重新显示的行。</label>}
      </fieldset>
      {mode === "fixed" && !picked.length && <p role="status">至少勾选一条可见行；不会保存空名单或复制。</p>}
      {message && <p role="alert">{message}</p>}
      <button type="button" disabled={phase === "saving"} onClick={cancel}>取消</button>{" "}
      <button type="button" id="studio-handoff-md-save-scope" disabled={phase !== "editing" || !target.options.length ||
        mode === "unchanged" || (mode === "dynamic" ? !dynamicConfirmed : !picked.length)}
        onClick={()=>void save()}>{phase === "saving" ? "正在核对保存…" : "保存分享范围"}</button>
    </dialog>}
  </>;
}
