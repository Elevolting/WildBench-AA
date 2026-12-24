"use client";
import { useState } from "react";
import { readSubmissionReference, searchSubmissionReferences } from "../../../shared/catalog/agent-benchmark-results";
import type { SubmissionReference } from "../../../shared/participant-submission-scope";

export function SubmissionFacts({record:r}:{record:SubmissionReference}) {
  return <section aria-label="所选提交报告" style={{minWidth:0,overflowWrap:"anywhere"}}>
    <h4>{r.title}</h4>
    <p>提交 ID：{r.id} · 日期：{r.date}</p>
    <p>提交报告的已解决率：<strong>{r.resolved}%</strong>。这是整次提交的原数，不是任一成员单项成绩，也不是当前配置的成绩。</p>
    <p>分区：SWE-bench {r.splitLabel}（{r.split}）。分区标称 {r.splitSize} 题；此记录未另报本次实际样本数。</p>
    <p>工具／Agent：{r.agent} · 机构：{r.agentOrg ?? "未披露"}。模型：{r.model}{r.model==="Multiple"?"（多个模型，未逐项披露）":r.model==="Undisclosed"?"（未披露）":""} · 机构：{r.modelOrg ?? "未披露"}。</p>
    <p>已披露推理档位：{r.effort ?? "未披露"}。运行配置：{r.configuration || "未披露"}。</p>
    <p>原榜标记：{r.checked ? "团队执行或复核" : "收录提交"}；不是本应用对当前配方的独立核验。 <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer">打开此条原始提交</a></p>
    <p>仅供查阅。来源没有完整的数据集版本、逐成员固定身份与版本、顺序角色及设置，不能据此绑定成绩。成本、耗时未登记，不补零。</p>
  </section>;
}

/** No save/score/roster callbacks. This lives outside the authoring form, so a search
 * Enter cannot submit a chart or turn a reported percentage into the user's metric. */
export function ParticipantSubmissionReference({prefix}:{prefix:string}) {
  const [open,setOpen]=useState(false),[query,setQuery]=useState(""),[selected,choose]=useState("");
  const result=open?searchSubmissionReferences(query):null,record=open&&selected?readSubmissionReference(selected):undefined;
  return <details onToggle={e=>setOpen(e.currentTarget.open)} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}>
    <summary>查阅已收录的 SWE-bench 提交（不填写成绩）</summary>
    {result&&<><label htmlFor={prefix+"-run-query"}>按提交 ID、分区、工具或模型查找</label>
      <input id={prefix+"-run-query"} type="search" value={query} onChange={e=>{setQuery(e.currentTarget.value);choose("");}} style={{maxWidth:"100%"}}/>
      <p role="status">找到 {result.total} 条{result.total>result.choices.length?"，先列前 "+result.choices.length+" 条；可输入完整提交 ID 缩小范围":""}。</p>
      <label htmlFor={prefix+"-run-select"}>选择具体提交</label>
      <select id={prefix+"-run-select"} value={selected} onChange={e=>choose(e.currentTarget.value)} style={{maxWidth:"100%",minWidth:0}}>
        <option value="">请选择，不自动采用第一条</option>
        {result.choices.map(opt=><option value={opt.id} key={opt.id}>{opt.label}</option>)}
      </select>
      {record&&<SubmissionFacts record={record}/>}
      <p>查阅或取消不会更改原稿、手工分数、参评名单或出处。</p>
    </>}
  </details>;
}
