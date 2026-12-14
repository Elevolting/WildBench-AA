import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { commandBlocked, commandKey, commandsFor, type Destination } from "./workspace-commands";
import ui from "./workspace-command-panel.module.css";

export function WorkspaceCommandPanel({ current, check, execute }: {
  current: Destination["page"];
  check: () => string;
  execute: (destination: Destination, link: HTMLAnchorElement) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const refused = useRef("");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);
  const matches = commandsFor(query);
  function reason() {
    const field = document.activeElement;
    const editing = !!field?.closest("input, textarea, select, [role=textbox], [contenteditable]:not([contenteditable=false])");
    const another = Array.from(document.querySelectorAll("dialog[open]")).some(other => other !== dialog.current);
    return check() || commandBlocked(false, false, editing && !dialog.current?.contains(field), another);
  }

  // A normal pointer focus change can commit a numeric draft on blur, even
  // when the eventual click would have been rejected by a navigation guard.
  function guardPress(event: MouseEvent<HTMLButtonElement> | PointerEvent<HTMLButtonElement>) {
    refused.current = reason();
    if (refused.current) {
      event.preventDefault();
      setNotice(refused.current);
    }
  }
  function show(press = "") {
    const blocked = press || reason();
    if (blocked) { setNotice(blocked); return; }
    const modal = dialog.current;
    if (!modal || modal.open) return;
    composing.current = false;
    setNotice("");
    setQuery("");
    modal.showModal();
    setOpen(true);
    search.current?.focus();
  }
  function close() {
    dialog.current?.close();
    setOpen(false);
    setNotice("");
    button.current?.focus({ preventScroll: true });
  }
  function choose(destination: Destination) {
    if (!dialog.current?.open || destination.page === current || composing.current) return;
    const blocked = reason();
    if (blocked) { setNotice(blocked); return; }
    const link = button.current?.closest("nav")?.querySelector("#" + destination.id);
    if (!(link instanceof HTMLAnchorElement) || link.getAttribute("href") !== destination.href ||
        link.hasAttribute("aria-current") || !link.isConnected) {
      setNotice("未找到对应入口，请关闭命令后重试。");
      return;
    }
    close();
    execute(destination, link);
  }

  function keyDown(event: KeyboardEvent<HTMLDialogElement>) {
    const ime = composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
    const action = commandKey(event.key, ime, event.repeat, event.target === search.current);
    if (action === "native") return;
    event.stopPropagation();
    if (action === "compose") {
      if (event.target instanceof HTMLButtonElement) event.preventDefault();
      return;
    }
    event.preventDefault();
    if (action === "close") close();
    if (action === "results") dialog.current?.querySelector<HTMLButtonElement>("[data-command]:enabled")?.focus();
  }

  return <>
    <button id="workspace-commands" type="button" ref={button} className={ui.trigger}
      aria-haspopup="dialog" aria-expanded={open} aria-controls="workspace-command-dialog"
      aria-keyshortcuts="Alt+ArrowDown" title="命令：聚焦后按 Alt + ↓"
      onPointerDown={guardPress} onMouseDown={guardPress} onPointerCancel={() => { refused.current = ""; }}
      onClick={event => {
        const press = event.detail ? refused.current : "";
        refused.current = "";
        if (event.detail <= 1) show(press);
      }}
      onKeyDown={event => {
        if (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
          if (["Enter", " ", "ArrowDown"].includes(event.key)) event.preventDefault();
          return;
        }
        if (event.altKey && event.key === "ArrowDown") { event.preventDefault(); show(); }
      }}>命令</button>
    {!open && notice && <span role="status" id="workspace-command-status" className={ui.notice}>{notice}</span>}
    <dialog id="workspace-command-dialog" className={ui.panel} ref={dialog} aria-labelledby="workspace-command-heading"
      onCancel={event => { event.preventDefault(); if (!composing.current) close(); }}
      onKeyDown={keyDown}>
      <h2 id="workspace-command-heading">切换工作台入口</h2>
      <input ref={search} type="text" id="workspace-command-search" aria-label="搜索入口"
        placeholder="搜索入口，如矩阵、模型卡" value={query}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={() => { composing.current = false; }}
        onChange={event => { setQuery(event.target.value); setNotice(""); }} />
      <p role="status">{notice || (matches.length ? "按 ↓ 或 Tab 选择入口，再按 Enter。Esc 关闭。" : "没有匹配的入口，请换一个关键词。")}</p>
      {matches.map(item => <button type="button" key={item.page} data-command={item.page}
        id={"workspace-command-" + item.page} disabled={item.page === current}
        onClick={event => { if (event.detail <= 1) choose(item); }}>
        {item.label}{item.page === current && <small>当前入口</small>}
      </button>)}
      <button type="button" id="workspace-command-close" onClick={close}>关闭</button>
    </dialog>
  </>;
}
