import { useState } from "react";
import { matrixRowLabels } from "../matrix-row-labels";
import motion from "../motion.module.css";
import { selectableRowIndices } from "../../../shared/charts/chart-definitions";
import type { MetricChartSpec } from "./chart-spec";
import styles from "./library.module.css";

export function ModelSelection({ spec, onSelect }: { spec: MetricChartSpec; onSelect: (indices: number[]) => void }) {
  const [query, setQuery] = useState("");
  const all = selectableRowIndices(spec);
  const selected = new Set(spec.selection ? all.filter(i => spec.selection?.includes(i)) : all);
  const labels = matrixRowLabels(all.map(index => spec.rows[index]));
  const search = query.trim().toLowerCase();
  const visible = all.flatMap((index, position) => {
    const { name, provider, group } = spec.rows[index];
    return `${name} ${provider} ${group}`.toLowerCase().includes(search) ? [{ index, label: labels[position] }] : [];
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
        <button id="library-model-all" type="button" disabled={!all.length} onClick={() => onSelect([...all])}>全部选中</button>
        {visible.map(({ index, label }) => (
          <label key={index}><input data-testid={`library-model-${index}`} type="checkbox" checked={selected.has(index)} disabled={selected.has(index) && selected.size === 1} onChange={() => toggle(index)} />{label}</label>
        ))}
        {!visible.length && <p>没有匹配的对象</p>}
      </div>
    </details>
  );
}
