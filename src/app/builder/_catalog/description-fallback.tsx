import { useState } from "react";
import { forgetPair, readPairs } from "./pair-recovery";
import { forgetPurpose, readPurposes } from "./purpose-recovery";
import { downloadJson } from "../download-json";
import { forgetDescription, readDescriptions } from "./description-recovery";

// The original ID may no longer exist after a rename or removal. Do not display
// another card's text on a list page, or offer to apply a delta by name.
export function DescriptionFallback({ library }: { library: string }) {
  const [records, setRecords] = useState(() => readDescriptions(library));
  const [purposes, setPurposes] = useState(() => readPurposes(library));
  const [pairs, setPairs] = useState(() => readPairs(library));
  return <>
    {(pairs.files.length > 0 || pairs.issue) && <details id="joined-pair-backups">
      <summary>待核对的模型简介与用途（{pairs.files.length}）</summary>
      <p>在原自建卡中核对。若原卡已改名或移除，可下载这两项修改。</p>
      {pairs.issue && <p role="alert">{pairs.issue}</p>}
      {pairs.files.map(file => <div key={file.entry.operation.operationId}>
        简介与用途 · v{file.entry.operation.baseVersion} · {file.entry.cardHash.slice(0, 10)}{" "}
        <button type="button" onClick={() => downloadJson(JSON.stringify(file.entry), "pair-delta.json")}>下载简介与用途差量</button>{" "}
        <button type="button" onKeyDown={event => {
          if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
        }} onClick={event => {
          if (event.detail > 1 || !window.confirm("只清除本浏览器的这一条双项待稿，不改工作库。确认清除？")) return;
          try {
            forgetPair(file);
            setPairs(readPairs(library));
          } catch (error) { setPairs({ ...pairs, issue: String(error) }); }
        }}>清除此条双项待稿</button>
      </div>)}
    </details>}
    {(purposes.files.length > 0 || purposes.issue) && <details id="joined-purpose-backups">
      <summary>待核对的模型用途（{purposes.files.length}）</summary>
      <p>在原自建卡中恢复。若原卡已改名或移除，可下载单条差量。</p>
      {purposes.issue && <p role="alert">{purposes.issue}</p>}
      {purposes.files.map(file => <div key={file.entry.operation.operationId}>
        用途 · v{file.entry.operation.baseVersion} · {file.entry.cardHash.slice(0, 10)}{" "}
        <button type="button" onClick={() => downloadJson(JSON.stringify(file.entry), "purpose-delta.json")}>下载用途差量</button>{" "}
        <button type="button" onKeyDown={event => {
          if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
        }} onClick={event => {
          if (event.detail > 1) return;
          if (!window.confirm("只清除本浏览器的这一条用途待稿，不改工作库。确认清除？")) return;
          try {
            forgetPurpose(file);
            setPurposes(readPurposes(library));
          } catch (error) { setPurposes({ ...purposes, issue: String(error) }); }
        }}>清除此条用途</button>
      </div>)}
    </details>}
    {(records.files.length > 0 || records.issue) && <details id="joined-description-backups">
    <summary>本工作库有待核对的模型简介（{records.files.length}）</summary>
    <p>请打开原自建卡核对。原卡已改名或移除时，可单独下载简介差量。仅此浏览器配置及地址保留，核对保存成功或手动清除后移除；清理浏览器数据也会删除。</p>
    {records.issue && <p role="alert">{records.issue}</p>}
    {records.files.map(file => <div key={file.entry.operation.operationId}>
      简介差量 · v{file.entry.operation.baseVersion} · {file.entry.cardHash.slice(0, 10)}{" "}
      <button type="button" onClick={() => downloadJson(JSON.stringify(file.entry, null, 2), "description-delta.json")}>下载此条简介差量</button>{" "}
      <button type="button" onClick={() => {
        if (!window.confirm("只清除本浏览器的这一条待核对简介，不改工作库。确认清除？")) return;
        try {
          forgetDescription(file);
          setRecords(readDescriptions(library));
        } catch (error) { setRecords({ ...records, issue: String(error) }); }
      }}>清除此条暂存</button>
    </div>)}
    </details>}
  </>;
}
