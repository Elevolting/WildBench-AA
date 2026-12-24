"use client";

import { useState } from "react";
import { relatedEndpointModelRecords, type BenchmarkRecord } from "../../shared/catalog/model-benchmark-library";
import type { ModelPreset } from "../../shared/catalog/model-preset-entries";
import controls from "./builder.module.css";
import styles from "./model-library.module.css";

const relatedTitle = "相关公开模型参考（非本端点实测）";

export function EndpointModelReferences({ endpoint }: { endpoint: Pick<ModelPreset, "id"> }) {
  const records = relatedEndpointModelRecords(endpoint);
  const [open, setOpen] = useState(false);
  if (!records.length) return null;
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{relatedTitle} · {records.length}</summary>
    {open && <ModelBenchmarkPanel records={records} scope="related" />}
  </details>;
}

export function ModelUsageReferences({ records }: { records: readonly BenchmarkRecord[] }) {
  if (!records.length) return null;
  return <section className={styles.measurements} aria-label="使用统计（非评测成绩）">
    <h3>使用统计（非评测成绩） · {records.length}</h3>
    <p>这是平台统计的单周 Token 用量，不是能力得分或每秒输出速度。</p>
    <ul>{records.map(record => <li key={record.sourceUrl}>
      <strong>{record.title}</strong><span>{record.metrics}</span>
      <a href={record.sourceUrl} target="_blank" rel="noopener noreferrer">{record.source}</a>
    </li>)}</ul>
  </section>;
}

export function ModelBenchmarkPanel({ records, independentCard = false, scope = "model" }: {
  records: readonly BenchmarkRecord[]; independentCard?: boolean; scope?: "model" | "endpoint" | "related";
}) {
  const related = scope === "related";
  const heading = related ? relatedTitle : scope === "endpoint" ? "端点实测" : "评测记录";
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const matches = records.filter(record => [record.title, record.metrics, record.source].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(matches.length / 8));
  const current = Math.min(page, pages - 1);
  return <section className={styles.measurements} id={related ? undefined : "studio-model-benchmarks"} aria-label={heading}>
    {related ? <p>以下资料按目录所列模型关联，可能是工具运行或用量统计；不能证明本端点取得了这些成绩。</p> :
      <h3>{heading} · {records.length}</h3>}
    {!records.length ? <p>{scope === "endpoint" ? "当前没有明确绑定到此端点的评测记录。" : independentCard ? "自建卡不会因同名自动继承公开评测；可查看原目录资料，另行登记本次实测。" : "当前快照尚未收录此版本的评测成绩。"}</p> : <>
      {records.length > 8 && <input type="search" id={related ? undefined : "studio-model-benchmark-search"} aria-label={related ? "筛选公开模型参考" : "筛选这张卡的评测记录"} placeholder="筛选基准、指标或来源"
        value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />}
      <ul>{matches.slice(current * 8, current * 8 + 8).map((record, i) => <li key={current * 8 + i}>
        <strong>{record.title}</strong><span>{record.metrics}</span>
        <a href={record.sourceUrl} target="_blank" rel="noopener noreferrer">{record.source}</a>
      </li>)}</ul>
      {!matches.length && <p role="status">{related ? "没有匹配的公开模型参考。" : "没有匹配的评测记录。"}</p>}
      {pages > 1 && <nav className={styles.pickerPages} aria-label={related ? "公开模型参考分页" : "评测记录分页"}>
        <button type="button" className={controls.iconBtn} id={related ? undefined : "studio-model-benchmark-prev"} disabled={current === 0} onClick={() => setPage(current - 1)}>上一页</button>
        <span>{current + 1} / {pages}</span>
        <button type="button" className={controls.iconBtn} id={related ? undefined : "studio-model-benchmark-next"} disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>下一页</button>
      </nav>}
    </>}
  </section>;
}
