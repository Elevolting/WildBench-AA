"use client";

import {useEffect,useRef,useState} from "react";
import type {Item} from "../../shared/work-items";
import {joinedHeaders} from "./work-session-headers";
import {useUnsavedWarning} from "./use-unsaved-warning";

export type PrivateWorkRead=(library:string,id:string,current?:()=>boolean)=>Promise<Item>;
export type PrivateWorkAttempt={commit:()=>Promise<Item>;verify:()=>Promise<Item>};
export type PrivateWorkPrepare=(library:string,base:Item,nextWire:string,operationId:string,current?:()=>boolean)=>PrivateWorkAttempt|Promise<PrivateWorkAttempt>;
export type PrivateWorkUndoPrepare=(library:string,base:Item,previous:Item,operationId:string,current?:()=>boolean)=>PrivateWorkAttempt|Promise<PrivateWorkAttempt>;
type Session<T>={item:Item;document:T;undo:Item[]};
type Pending<T>={attempt:PrivateWorkAttempt;base:Session<T>;mode:"edit"|"undo"};
function message(error:unknown){return error instanceof Error?error.message:String(error);}

/** Shared explicit private-work state; adapters own exact active reads and
 * deterministic receipt proof, while this hook never retries an uncertain PUT. */
export function useVerifiedPrivateWork<T>({library,id,read,prepare,prepareUndo,decode,operationPrefix}:{
  library:string;id:string;read:PrivateWorkRead;prepare:PrivateWorkPrepare;prepareUndo?:PrivateWorkUndoPrepare;
  decode:(item:Item,library:string,id:string)=>T;operationPrefix:string;
}){
  const [session,setSession]=useState<Session<T>>();
  const live=useRef<Session<T>|undefined>(undefined),lease=useRef(false),active=useRef(false);
  const pendingRef=useRef<Pending<T>|undefined>(undefined);
  const [pending,setPending]=useState<Pending<T>>(),[editing,setEditing]=useState(false),[dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false),[issue,setIssue]=useState(""),[report,setReport]=useState("");
  const [reload,setReload]=useState(0);
  const inScope=()=>lease.current&&joinedHeaders()["X-WildBench-Library"]===library;
  useUnsavedWarning(dirty||busy||Boolean(pending));
  useEffect(()=>{
    let activeRead=true;lease.current=true;
    const current=()=>activeRead&&joinedHeaders()["X-WildBench-Library"]===library;
    void read(library,id,current).then(item=>{
      if(current()){
        const next={item,document:decode(item,library,id),undo:[]};
        live.current=next;setSession(next);setReport("已核对工作库 · v"+item.version);
      }
    }).catch(error=>{if(activeRead)setIssue(message(error));});
    return ()=>{activeRead=false;lease.current=false;live.current=undefined;};
  },[library,id,read,decode,reload]);
  function accept(base:Session<T>,item:Item,mode:"edit"|"undo"){
    if(!inScope()||live.current!==base)return false;
    const undo=mode==="undo"?base.undo.slice(0,-1):item.version>base.item.version?[...base.undo,base.item]:base.undo;
    const next={item,document:decode(item,library,id),undo};live.current=next;setSession(next);
    pendingRef.current=undefined;setPending(undefined);setEditing(false);setDirty(false);
    setReport((mode==="undo"?"已撤销":item.version>base.item.version?"已保存原值":"原值未变")+" · v"+item.version);
    return true;
  }
  async function save(wire:string,mode:"edit"|"undo"="edit"){
    const base=live.current;
    if(!base||active.current||pendingRef.current||!inScope())return false;
    const current=()=>inScope()&&live.current===base;
    active.current=true;setBusy(true);setIssue("");setReport("");
    let attempt:PrivateWorkAttempt|undefined;
    try{
      const previous=base.undo.at(-1);
      if(mode==="undo"&&(!previous||previous.body.document!==wire))throw new Error("撤销所对应的已确认原版已变化。");
      const operationId=operationPrefix+"-"+mode+"-"+crypto.randomUUID();
      attempt=mode==="undo"&&prepareUndo&&previous?await prepareUndo(library,base.item,previous,operationId,current):
        await prepare(library,base.item,wire,operationId,current);
      if(!current())return false;
      return accept(base,await attempt.commit(),mode);
    }catch(error){
      if(current()){
        setIssue(message(error));
        if(attempt){const holding={attempt,base,mode};pendingRef.current=holding;setPending(holding);}
      }
      return false;
    }finally{active.current=false;if(inScope())setBusy(false);}
  }
  async function verify(){
    const hold=pendingRef.current;
    if(!hold||active.current||live.current!==hold.base||!inScope())return;
    active.current=true;setBusy(true);setIssue("");
    try{accept(hold.base,await hold.attempt.verify(),hold.mode);}
    catch(error){if(inScope())setIssue(message(error));}
    finally{active.current=false;if(inScope())setBusy(false);}
  }
  function discardAndRead(){
    if(active.current)return;
    pendingRef.current=undefined;setPending(undefined);setEditing(false);setDirty(false);
    live.current=undefined;setSession(undefined);setIssue("");setReport("");setReload(v=>v+1);
  }
  async function withSavedExport(action:(base:Session<T>,verifyHead:()=>Promise<void>)=>Promise<void>|void){
    const base=live.current;
    if(!base||active.current||dirty||pendingRef.current||!inScope())return;
    const current=()=>inScope()&&live.current===base;
    const verifyHead=async()=>{
      const actual=await read(library,id,current);
      if(!current()||actual.version!==base.item.version||actual.body.document!==base.item.body.document)
        throw new Error("已保存作品版本已变化，请先重新读回。");
    };
    active.current=true;setBusy(true);setIssue("");
    try{await verifyHead();await action(base,verifyHead);if(current())setReport("已导出核实的 v"+base.item.version);}
    catch(error){if(current())setIssue(message(error));}
    finally{active.current=false;if(inScope())setBusy(false);}
  }
  return {session,pending,busy,editing,dirty,issue,report,setEditing,setDirty,save,verify,discardAndRead,withSavedExport,
    isBusy:()=>active.current,hasUnsaved:()=>dirty||active.current||Boolean(pendingRef.current)};
}
