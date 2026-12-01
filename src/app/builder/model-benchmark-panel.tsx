"use client";

import { useState } from "react";
import type { BenchmarkRecord } from "./model-benchmark-library";
import styles from "./model-library.module.css";

export function ModelBenchmarkPanel({ records }: { records: readonly BenchmarkRecord[] }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const matches = records.filter(record => [record.title, record.metrics, record.source].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(matches.length / 8));
  const current = Math.min(page, pages - 1);
  return <section className={styles.measurements} id="studio-model-benchmarks" aria-label="评测记录">
    <h3>评测记录 · {records.length}</h3>
    {!records.length ? <p>当前快照尚未收录此版本的评测成绩。</p> : <>
      {records.length > 8 && <input type="search" id="studio-model-benchmark-search" aria-label="筛选这张卡的评测记录" placeholder="筛选基准、指标或来源"
        value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />}
      <ul>{matches.slice(current * 8, current * 8 + 8).map((record, i) => <li key={current * 8 + i}>
        <strong>{record.title}</strong><span>{record.metrics}</span>
        <a href={record.sourceUrl} target="_blank" rel="noopener noreferrer">{record.source}</a>
      </li>)}</ul>
      {!matches.length && <p role="status">没有匹配的评测记录。</p>}
      {pages > 1 && <nav className={styles.pickerPages} aria-label="评测记录分页">
        <button type="button" id="studio-model-benchmark-prev" disabled={current === 0} onClick={() => setPage(current - 1)}>上一页</button>
        <span>{current + 1} / {pages}</span>
        <button type="button" id="studio-model-benchmark-next" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>下一页</button>
      </nav>}
    </>}
  </section>;
}
