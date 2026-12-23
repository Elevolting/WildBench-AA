"use client";

import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { emptyPreviousCopies, previousCopyNotices, type PreviousCopyStore } from "./previous-png-copy";

import ui from "./previous-png-copy-notice.module.css";

const Context=createContext<PreviousCopyStore|null>(null);
export function usePreviousCopyStore(){return useContext(Context);}
const empty=()=>emptyPreviousCopies;
function PreviousCopyNotice({store}:{store:PreviousCopyStore}) {
  const n=useSyncExternalStore(store.subscribe,store.snapshot,empty);
  // Always mount the polite live region, but never move focus or cover chart actions.
  return <div className={ui.notice} data-active={n!==emptyPreviousCopies ? "true" : undefined} data-export-exclude="true">
    <div role="status" aria-live="polite" aria-atomic="true">{n!==emptyPreviousCopies&&<>
      <strong>此前图片的复制结果（不是当前图）</strong>
      {n.unknown>0&&<p>有 {n.unknown} 次此前图片复制未收到系统回执。请先在草稿中粘贴核对，不要重复复制。</p>}
      {n.accepted>0&&<p>系统已接受 {n.accepted} 次此前图片复制请求。这不表示当前剪贴板仍是该图片。</p>}
      {n.refused>0&&<p>系统明确拒绝了 {n.refused} 次此前图片复制请求。</p>}
    </>}</div>
    {n!==emptyPreviousCopies&&<button type="button" onClick={()=>store.dismiss(n)}>关闭此前复制通知</button>}
  </div>;
}
export function BuilderCopyNotices({children}:{children:ReactNode}){
  const [store]=useState(previousCopyNotices);
  return <Context.Provider value={store}><PreviousCopyNotice store={store}/>{children}</Context.Provider>;
}
