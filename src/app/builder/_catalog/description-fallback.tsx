import { useState } from "react";
import { downloadJson } from "../download-json";
import { forgetDescription, readDescriptions } from "./description-recovery";

// The original ID may no longer exist after a rename or removal. Do not display
// another card's text on a list page, or offer to apply a delta by name.
export function DescriptionFallback({ library }: { library: string }) {
  const [records, setRecords] = useState(() => readDescriptions(library));
  if (!records.files.length && !records.issue) return null;
  return <details id="joined-description-backups">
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
  </details>;
}
