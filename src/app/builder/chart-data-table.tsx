import { useState, type ReactNode } from "react";
import { figureHeaderUnit } from "../../shared/figure-frame";
import type { ChartMeasure } from "../../shared/charts/chart-spec";
export { nativeExactValue as exact } from "../../shared/charts/native-unit-display";
import styles from "./chart-data-table.module.css";

export function measureHeading(measure: ChartMeasure) {
  const { label, format, role, unit, better } = measure;
  const suffix = unit || (format === "usd" ? "USD" : format === "percent" ? "%" : format === "date" ? "UTC" : "");
  const direction = role === "sample-count" ? "样本数" : role === "uncertainty" ? "不确定度"
    : format === "date" ? "" : better === "higher" ? "越高越好" : "越低越好";
  return [label, suffix && label !== suffix && figureHeaderUnit(label, suffix), direction].filter(Boolean).join(" · ");
}

export function ChartDataTable({ caption, columns, rows }: {
  caption: string;
  columns: readonly string[];
  rows: readonly (readonly string[])[];
}) {
  return <div className={styles.scroll} tabIndex={0} role="region" aria-label={caption}>
    <table>
      <caption>{caption}</caption>
      <thead><tr>{columns.map((column, index) => <th scope="col" key={index}>{column}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>
        <th scope="row">{row[0]}</th>
        {row.slice(1).map((cell, column) => <td key={column}>{cell}</td>)}
      </tr>)}</tbody>
    </table>
    {!rows.length && <p role="status">当前范围没有可显示的数据。</p>}
  </div>;
}

/** Mount the table only on demand. It is a sibling of the measured artwork. */
export function ChartDataDisclosure({ id, title, source, children }: {
  id: string;
  title: string;
  source: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return <details className={styles.data} id={id} data-export-exclude="true"
    onToggle={event => setOpen(event.currentTarget.open)}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229 || !event.currentTarget.open) return;
      event.stopPropagation();
      event.preventDefault();
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }}>
    <summary id={id + "-toggle"}>查看数据表<span className="sr-only"> · {title}</span></summary>
    {open && <div className={styles.content}>
      <strong>{title}</strong>
      <p>来源 · {source || "未填写"}</p>
      {children}
    </div>}
  </details>;
}
