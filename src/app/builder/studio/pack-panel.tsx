"use client";

import { joinedHeaders, pinWorkVisit } from "../work-session-headers";
import { readDocumentFile } from "../../../shared/document-text";
import { useState } from "react";
import { apiPrefix } from "../../../shared/import-api";
import { downloadJson } from "../download-json";
import styles from "./work-hub.module.css";

type PackInfo = {
  sha256: string; version: string; date: string; title: string; source: string;
  count: number; license: string; bundled: boolean;
};
type PackList = { active: string; items: PackInfo[] };

async function request(path = "", body?: string) {
  const response = await fetch(apiPrefix + "/packs" + path, {
    method: body === undefined ? "GET" : "POST", body, headers: { ...joinedHeaders(), "Content-Type": "application/json" },
    cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "无法加载本机资料包。");
  return data;
}

export function PackPanel({ disabled, onImport }: { disabled: boolean; onImport(loadSnapshot: () => Promise<string>): Promise<void> }) {
  const [state, setState] = useState<PackList | null>(null);
  const [selection, setSelection] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const item = state?.items.find(p => p.sha256 === selection);
  async function run(action: () => Promise<string>) {
    if (busy || disabled) return;
    setBusy(true);
    try { setFeedback(await action()); }
    catch (error) { setFeedback(error instanceof Error ? error.message : "操作失败。"); }
    finally { setBusy(false); }
  }
  async function load(selected?: string) {
    const next: PackList = await request();
    setState(next);
    setSelection(selected ?? next.active);
  }
  return <fieldset className={styles.fields} disabled={disabled || busy}>
    <h3>离线评测资料</h3>
    <button type="button" id="packs-load" onClick={() => run(async () => {
      await load(); return "";
    })}>{state ? "刷新资料包" : "查看资料包"}</button>
    {state && item && <>
      <label>快照版本
        <select id="packs-select" value={selection} onChange={e => { setSelection(e.target.value); setFeedback(""); }}>
          {state.items.map(p => <option key={p.sha256} value={p.sha256}>
            {p.sha256 === state.active ? "使用中 · " : ""}{p.bundled ? "内置" : "外部"} · {p.version}
          </option>)}
        </select>
      </label>
      <p><strong>{item.title}</strong> · {item.count} 条 · {item.date}<br />{item.source}</p>
      <details><summary>来源许可与校验</summary>
        <p>{item.license}<br />SHA-256：{item.sha256}<br />校验内容是否变化，不验证发布者身份。</p>
      </details>
      <div className={styles.inline}>
        <button id="packs-activate" type="button" disabled={selection === state.active} onClick={() => run(async () => {
          setState(await request("/select", JSON.stringify({ hash: selection, active: state.active })));
          return "已切换。已有作品的测量值没有变化。";
        })}>切换到此版</button>
        <button id="packs-create" type="button" disabled={selection !== state.active} onClick={() => run(async () => {
          await onImport(async () => JSON.stringify(await request("/" + selection + "/snapshot")));
          return "已用该版测量值新建单榜，可返回工作台继续编辑。";
        })}>从当前版新建单榜</button>
        <button id="packs-export" type="button" onClick={() => run(async () => {
          downloadJson(JSON.stringify(await request("/" + selection + "/file"), null, 2), item.version + ".json");
          return "已导出资料包。";
        })}>导出该版</button>
      </div>
      <label>安装本地资料包
        <input id="packs-file" type="file" accept=".json" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void run(async () => {
            if (file.size > 4 * 1024 * 1024) throw new Error("单份资料包上限为 4 MiB。");
            const check = pinWorkVisit(joinedHeaders()["X-WildBench-Library"]);
            const text = await readDocumentFile(file);
            check();
            const info: PackInfo = await request("/install", text);
            check();
            await load(info.sha256);
            return "已校验并安装，未自动切换。";
          });
        }} />
      </label>
      <p>切换只影响从此处新建的单榜。选择旧版并切换即可回退。</p>
    </>}
    <span role="status">{busy ? "正在处理…" : feedback}</span>
  </fieldset>;
}
