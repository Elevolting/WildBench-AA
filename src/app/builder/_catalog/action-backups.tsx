import { useState } from "react";
import { downloadJson } from "../download-json";
import { forgetAction, readActions, type ActionFile } from "./action-recovery";

const labels = { edit: "整卡", color: "颜色", remove: "移除", text: "简介与用途" };

export function ActionDownload({ file }: { file: ActionFile }) {
  return <button type="button" data-action-download="" onClick={() =>
    downloadJson(JSON.stringify(file.entry, null, 2), "card-" + file.entry.change.kind + "-intent.json")}>
    下载{labels[file.entry.change.kind]}待稿
  </button>;
}

export function ActionBackups({ library, id, batch }: { library: string; id: string; batch?: string }) {
  const [records, setRecords] = useState(() => readActions(library, id, batch));
  if (!records.files.length && !records.issue) return null;
  return <details id="joined-action-backups">
    <summary>{batch ? "待核对的迁移模型卡操作" : "待核对的整卡、颜色与移除操作"}（{records.files.length}）</summary>
    <p>仅保留本次提交内容。移除记录不是卡片备份。请核对工作库，待稿不会自动重放。</p>
    {records.issue && <p role="alert">{records.issue}</p>}
    {records.files.map(file => <div key={file.entry.operationId} data-card-action={file.entry.change.kind}>
      {labels[file.entry.change.kind]} · v{file.entry.baseVersion} · {file.entry.operationId.slice(0, 8)}{" "}
      <ActionDownload file={file} />{" "}
      <button type="button" onKeyDown={event => {
        if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
      }} onClick={event => {
        if (event.detail > 1 || !window.confirm("只清除本浏览器的这一条操作待稿，不改工作库。确认清除？")) return;
        try {
          forgetAction(file);
          setRecords(readActions(library, id, batch));
        } catch (error) { setRecords({ ...records, issue: String(error) }); }
      }}>清除此条待稿</button>
    </div>)}
  </details>;
}
