"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { participantSettingView } from "../../../shared/astra-standard-identity";
import { participantSourceNotice } from "../_catalog/participant-member";
import { readBenchmarkParticipant, type BenchmarkMember, type BenchmarkParticipant, type ParticipantMode } from "../../../shared/benchmark-participant";
import {watchJoinedRead} from "../work-session-headers";
import { ModelLibraryPicker } from "../model-library-picker";
import { parseRankingInput } from "../_leaderboards/ranking-input";
import { useUnsavedWarning } from "../use-unsaved-warning";
import { ParticipantReceiptUnclear, type ParticipantAddTarget } from "./participant-add-target";
import { Plus, Copy } from "lucide-react";
import { FixedSidePanel } from "./fixed-side-panel";
import type { FixedTarget } from "./fixed-side-source-target";
import { ParticipantGainPanel } from "./participant-gain-panel";
import type { GainTarget } from "./participant-gain-target";
import controls from "../builder.module.css";
import styles from "./participant-add.module.css";
import { ParticipantSubmissionReference } from "./participant-submission-reference";

const settings=[["version","版本"],["endpoint","端点"],["effort","推理档位"],["serviceTier","服务档"],["configuration","其他运行配置"]] as const;
type Slot={key:number;member:BenchmarkMember|null};
const slots=():Slot[]=>[{key:0,member:null},{key:1,member:null}];
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);
interface ParticipantToolsProps {
  kind: "ranking" | "matrix";
  begin: (withRecipes: boolean) => ParticipantAddTarget;
  rows: readonly { participant?: BenchmarkParticipant; hidden?: boolean }[];
  source?: { stored: boolean; fixed: () => FixedTarget; gain: () => GainTarget };
}

export function ParticipantTools({ kind, begin, rows, source }: ParticipantToolsProps) {
  const visible = rows.filter(row => row.participant && !row.hidden);
  const compare = source && visible.some(row => row.participant?.mode !== "solo");
  return <div className={styles.tools}>
    <ParticipantAddControl kind={kind} begin={begin} offerRecipe={Boolean(source?.stored && visible.length)} />
    {compare && <>
      <FixedSidePanel begin={source.fixed} />
      <ParticipantGainPanel begin={source.gain} />
    </>}
  </div>;
}

function ParticipantAddControl({ kind, begin, offerRecipe }: Pick<ParticipantToolsProps, "kind" | "begin"> & { offerRecipe: boolean }) {
  const prefix="studio-"+kind+"-participant", launch=useRef<HTMLButtonElement>(null),current=useRef<ParticipantAddTarget|null>(null);
  const [target,setTarget]=useState<ParticipantAddTarget|null>(null), [mode,setMode]=useState<ParticipantMode>("sequence");
  const [name,setName]=useState(""),[items,setItems]=useState<Slot[]>(slots),[picker,setPicker]=useState<number|null>(null);
  const [score,setScore]=useState(""),[enrolled,setEnrolled]=useState<number[]>([]),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [pending,setPending]=useState(false),[uncertain,setUncertain]=useState(false),lock=useRef(false);
  const [intent,setIntent]=useState(""),disabled=pending||uncertain;
  const [fromRow,setFromRow]=useState<"choose"|"loaded"|null>(null),[selected,setSelected]=useState("");
  const choosing=useRef(false),recipeLaunch=useRef<HTMLButtonElement>(null),returnFocus=useRef<HTMLButtonElement|null>(null);
  const release=useRef<(()=>void)|null>(null);
  useUnsavedWarning(!!target && (!!name||!!score||items.some(s=>s.member!==null)||pending));
  useEffect(()=>()=>{current.current=null;release.current?.();release.current=null;},[]);
  function open(derive: boolean) {
    if(current.current)return;
    try{const t=begin(derive);
      if(derive&&!t.recipes)throw new Error("请先在已加入的原工作库打开已保存的普通作品，并选择有稳定行标识的可见参评配置。");
      choosing.current=derive;setFromRow(derive?"choose":null);setSelected("");current.current=t;
      returnFocus.current=derive?recipeLaunch.current:launch.current;
      if(derive&&t.recipes){
        const guard=new AbortController(),invalidate=()=>{
          if(current.current!==t)return;current.current=null;choosing.current=false;release.current?.();release.current=null;setTarget(null);setPicker(null);
          setFromRow(null);setSelected("");setName("");setItems(slots());setError("");setIntent("");setScore("");setEnrolled([]);
          setNotice("已切换工作库，已关闭原配方草稿。若已发送保存，请回原库核对；不会重发。");
        };
        guard.signal.addEventListener("abort",invalidate,{once:true});
        const unwatch=watchJoinedRead(t.recipes.library,guard);
        release.current=()=>{unwatch();guard.signal.removeEventListener("abort",invalidate);};
        if(guard.signal.aborted){release.current();release.current=null;return;}
      }
      lock.current=false;setTarget(t);setItems(slots());setMode("sequence");setName("");setScore("");setEnrolled([]);setNotice("");setError("");setIntent("");setPicker(null);setPending(false);setUncertain(false);}
    catch(e){setError(errorText(e));}
  }
  function close(){current.current=null;choosing.current=false;release.current?.();release.current=null;
    setTarget(null);setPicker(null);setFromRow(null);setSelected("");setError("");setUncertain(false);setIntent("");
    setName("");setItems(slots());setScore("");setEnrolled([]);returnFocus.current?.focus();
  }
  function loadOriginal(){
    if(!target||current.current!==target||!choosing.current||!target.recipes||!selected)return;
    try{const seed=target.recipes.read(selected);choosing.current=false;
      setMode(seed.mode);setName(seed.displayName);setItems(slots().map((s,i)=>({...s,member:seed.members[i]??null})));
      setScore("");setEnrolled([]);setPicker(null);setError("");setFromRow("loaded");
    }catch(e){setError(errorText(e));}
  }
  function changeMember(key:number,field:keyof Pick<BenchmarkMember,"role"|"version"|"endpoint"|"effort"|"serviceTier"|"configuration">,value:string){
    setItems(old=>old.map(s=>s.key!==key||!s.member?s:{...s,member:{...s.member,[field]:field==="role"?value:(value||null)}}));
  }
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!target||current.current!==target||choosing.current||lock.current||disabled)return;
    setError("");let dispatch=false;
    try{
      const members=items.slice(0,mode==="solo"?1:2).map((s,i)=>{
        if(!s.member)throw new Error("请从库选择第 "+(i+1)+" 名成员。");return s.member;
      });
      const model=readBenchmarkParticipant({schema:1,id:"new-entrant-preview",displayName:name,mode,members});
      if(model.displayName.length>120)throw new Error("当前图表的参评行展示名最多120字。");
      const amount=kind==="ranking"?parseRankingInput("score",score,undefined):{value:null};
      if("error" in amount)throw new TypeError(amount.error);
      const rowId=crypto.randomUUID(),participant={...model,id:"entry-"+crypto.randomUUID()};
      lock.current=true;dispatch=true;setPending(true);setIntent(rowId);
      const done=await target.save({rowId,participant,score:amount.value,enrolled:kind==="matrix"?enrolled:[]},()=>current.current===target);
      if(current.current!==target)return;
      close();setNotice(done);
    }catch(e){
      if(current.current!==target)return;
      if(e instanceof ParticipantReceiptUnclear)setUncertain(true);
      setError(errorText(e));
    }finally{if(dispatch&&current.current===target){lock.current=false;setPending(false);}}
  }
  const activeItems=items.slice(0,mode==="solo"?1:2);
  const selectedRecipeLabel=target?.recipes?.choices.find(q=>q.rowId===selected)?.label;
  return <div className={styles.wrap}>
    <div className={styles.actions}>
      <button id={prefix+"-open"} type="button" ref={launch} className={controls.iconBtn}
        aria-expanded={!!target && !fromRow} aria-disabled={!!target} onClick={() => open(false)}>
        <Plus size={14} /> 新增参评配置
      </button>
      {offerRecipe && <button type="button" id={prefix+"-from-row"} ref={recipeLaunch} className={controls.iconBtn}
        aria-expanded={!!fromRow} aria-disabled={!!target} onClick={() => open(true)}>
        <Copy size={14} /> 按原行配方另建
      </button>}
    </div>
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}{uncertain && intent && " 原行标识："+intent}</p>}
    {target && fromRow==="choose" && target.recipes && <div className={`${styles.form} ${controls.formControls}`}><fieldset><legend>选择本作品的原行配方</legend>
      <label>原参评行<select id={prefix+"-source-row"} value={selected} onChange={e=>setSelected(e.currentTarget.value)} style={{minWidth:0,maxWidth:"100%"}}>
        <option value="">请选择原行</option>{target.recipes.choices.map(q=><option key={q.rowId} value={q.rowId}>{q.label}</option>)}
      </select></label>{selectedRecipeLabel&&<p role="status" style={{overflowWrap:"anywhere",maxWidth:"100%"}}>已选原行：{selectedRecipeLabel}</p>}<p>只载入成员、顺序、角色和配置。不会带入成绩、成本、来源或参评勾选；原行不变。</p>
      <div className={styles.actions}><button type="button" id={prefix+"-load-recipe"} disabled={!selected} onClick={loadOriginal}>载入所选配方</button>
        <button type="button" id={prefix+"-cancel-source"} onClick={()=>{if(current.current===target)close();}}>取消</button></div>
    </fieldset></div>}
    {target && fromRow!=="choose" && <form id={prefix+"-form"} aria-label="登记一条参评配置" className={`${styles.form} ${controls.formControls}`} onSubmit={submit}>
      <p>目标：{target.title}。组合是一条参评记录，不是把两名成员做 PK。保存只影响这份作品；不引用卡片成绩。</p>
      {fromRow==="loaded"&&<div style={{overflowWrap:"anywhere",maxWidth:"100%"}}>{selectedRecipeLabel&&<p>配方来自：{selectedRecipeLabel}</p>}<p>正按已选原行的配方另建，可更换顺序、角色和档位。确认后生成独立配置和新行，原行与原测量不改。</p></div>}
      <fieldset disabled={disabled}><legend>参评身份</legend>
        <label>展示名<input id={prefix+"-name"} value={name} required onChange={e=>setName(e.currentTarget.value)} /></label>
        <label>协作方式<select id={prefix+"-mode"} value={mode} onChange={e=>setMode(e.currentTarget.value as ParticipantMode)}>
          <option value="solo">单项模型或 Harness</option><option value="sequence">顺序协作</option><option value="router">路由协作</option><option value="parallel">并行协作</option>
        </select></label>
        {activeItems.map((s,i)=>{const setting=s.member && participantSettingView(s.member,"推理档位");
          const sourceNotice=s.member && participantSourceNotice(s.member);
          return <fieldset key={s.key} className={styles.member}><legend>成员 {i+1}</legend>
          <button type="button" id={prefix+"-pick-"+i} onClick={()=>setPicker(s.key)}>{s.member?"更换":"从库选择"}成员 {i+1}</button>
          {s.member && <><p>{s.member.kind==="harness"?"Harness":"模型"}：{s.member.name} · {s.member.provider} <small>卡片 ID：{s.member.catalogId}</small></p>
            <label>成员 {i+1} 角色<input value={s.member.role} required placeholder="例如：生成、复核或路由" onChange={e=>changeMember(s.key,"role",e.currentTarget.value)} /></label>
            {settings.map(([field,label])=><label key={field}>成员 {i+1} {field==="effort" ? setting!.fieldTitle : label}<input aria-describedby={field==="effort"&&setting?.notice?prefix+"-setting-note-"+i:(field==="endpoint"||field==="version")&&sourceNotice?prefix+"-source-note-"+i:undefined} value={s.member![field]??""} placeholder="未披露时留空" onChange={e=>changeMember(s.key,field,e.currentTarget.value)} /></label>)}
            {setting?.notice && <p role="note" id={prefix+"-setting-note-"+i}>{setting.notice}</p>}
            {sourceNotice && <p role="note" id={prefix+"-source-note-"+i}>{sourceNotice}</p>}
          </>}
        </fieldset>;})}
        {mode!=="solo" && <button type="button" id={prefix+"-swap"} onClick={()=>setItems(([a,b])=>[b,a])}>交换成员顺序（角色随成员）</button>}
      </fieldset>
      <fieldset disabled={disabled}><legend>{kind==="ranking"?"本次分数":"本次参评范围"}</legend>
        {kind==="ranking"?<label>{target.metric} · 手工录入的实际分数<input id={prefix+"-score"} type="text" inputMode="decimal" required value={score} onChange={e=>setScore(e.currentTarget.value)} /></label>:<>
          <p>默认未参评。选中的指标标为参评但尚未填原值（缺测），不会写成 0。</p>
          {target.columns?.map((m,i)=><label key={i}><input type="checkbox" checked={enrolled.includes(i)} onChange={e=>{const checked=e.currentTarget.checked;setEnrolled(js=>checked?[...js.filter(j=>j!==i),i]:js.filter(j=>j!==i));}} />{m}</label>)}
        </>}
      </fieldset>
      <div className={styles.actions}><button type="submit" id={prefix+"-confirm"} disabled={disabled}>{fromRow==="loaded"?"确认另建独立参评配置":"确认添加一条参评配置"}</button>
        <button type="button" id={prefix+"-cancel"} disabled={pending} onClick={()=>{if(current.current===target&&!lock.current)close();}}>{uncertain?"关闭并核对原作品":"取消"}</button></div>
    </form>}
    {target && fromRow!=="choose" && <ParticipantSubmissionReference prefix={prefix}/>}
    {target && picker!==null && <ModelLibraryPicker mode="participant" onClose={()=>setPicker(null)} onChoose={m=>{
      if(current.current!==target||lock.current)return;
      setItems(old=>old.map(s=>s.key===picker?{...s,member:{...m,role:s.member?.role??""}}:s));setPicker(null);
    }} />}
  </div>;
}
