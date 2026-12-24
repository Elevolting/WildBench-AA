import { useRef, useState } from "react";
import { matrixRowLabels } from "../matrix-row-labels";
import motion from "../motion.module.css";
import { selectableRowIndices } from "../../../shared/charts/chart-definitions";
import type { MetricChartSpec } from "../../../shared/charts/chart-spec";
import styles from "./library.module.css";

export function ModelSelection({ spec, onSelect }: { spec: MetricChartSpec; onSelect: (indices: number[]) => void }) {
  const [query, setQuery] = useState("");
  const summary = useRef<HTMLElement>(null);
  const all = selectableRowIndices(spec);
  const selected = new Set(spec.selection ? all.filter(i => spec.selection?.includes(i)) : all);
  const labels = matrixRowLabels(spec.rows);
  const search = query.trim().toLowerCase();
  const visible = all.flatMap(index => {
    const { provider, group, galleryRowId } = spec.rows[index];
    const label = labels[index];
    return `${label} ${provider} ${group}`.toLowerCase().includes(search) ? [{ index, label, galleryRowId }] : [];
  });
  function toggle(index: number) {
    const next = all.filter(i => i === index ? !selected.has(i) : selected.has(i));
    if (next.length) onSelect(next);
  }
  return (
    <details className={`${styles.modelSelection} ${motion.detailsDisclosure}`} data-export-exclude="true"
      onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229 || !event.currentTarget.open) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.open = false;
        summary.current?.focus();
      }}>
      <summary ref={summary} id="library-model-selection">选择对象 · {selected.size} / {all.length}</summary>
      <div className={styles.selectionPanel} role="group" aria-labelledby="library-model-selection">
        <input id="library-model-search" aria-label="搜索模型或提供方" placeholder="搜索模型或提供方" value={query} onChange={e => setQuery(e.target.value)} />
        <button id="library-model-all" type="button" disabled={!all.length} onClick={() => onSelect([...all])}>全部选中</button>
        {visible.map(({ index, label, galleryRowId }) => (
          <label key={galleryRowId ?? index}><input data-gallery-row-id={galleryRowId} data-testid={`library-model-${index}`} type="checkbox" checked={selected.has(index)} disabled={selected.has(index) && selected.size === 1} onChange={() => toggle(index)} />{label}</label>
        ))}
        {!visible.length && <p role="status">没有匹配的对象</p>}
      </div>
    </details>
  );
}
