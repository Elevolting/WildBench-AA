import { useState } from "react";
import motion from "../motion.module.css";
import type { MetricChartSpec } from "./chart-spec";
import styles from "./library.module.css";

export function ModelSelection({ spec, onSelect }: { spec: MetricChartSpec; onSelect: (indices: number[]) => void }) {
  const [query, setQuery] = useState("");
  const all = spec.rows.map((_, index) => index);
  const selected = new Set(spec.selection ?? all);
  const visible = all.filter(i => {
    const row = spec.rows[i];
    return (row.name + " " + row.provider + " " + row.group).toLowerCase().includes(query.trim().toLowerCase());
  });
  function toggle(index: number) {
    const next = all.filter(i => i === index ? !selected.has(i) : selected.has(i));
    if (next.length) onSelect(next);
  }
  return (
    <details className={`${styles.modelSelection} ${motion.detailsDisclosure}`} data-export-exclude="true">
      <summary id="library-model-selection">选择对象 · {selected.size} / {all.length}</summary>
      <div className={styles.selectionPanel}>
        <input id="library-model-search" aria-label="搜索模型或提供方" placeholder="搜索模型或提供方" value={query} onChange={e => setQuery(e.target.value)} />
        <button id="library-model-all" type="button" onClick={() => onSelect(all)}>全部选中</button>
        {visible.map(i => (
          <label key={i}><input data-testid={`library-model-${i}`} type="checkbox" checked={selected.has(i)} disabled={selected.has(i) && selected.size === 1} onChange={() => toggle(i)} />{spec.rows[i].name}</label>
        ))}
        {!visible.length && <p>没有匹配的对象</p>}
      </div>
    </details>
  );
}

