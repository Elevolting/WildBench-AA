import { paints, type FigureStyle } from "../../../shared/figure-style";
import { figureEdge, insetEdge } from "../figure-paint";
import { metricPalette } from "./metric-paint";
import { resolveModelColorList } from "../color-palette";
import { ModelAttributionMark } from "../model-attribution-mark";
import { formatValue, type BenchmarkEditionsChartSpec } from "./chart-spec";
import type { MetricAppearance } from "./metric-views";
import styles from "./benchmark-edition-view.module.css";

export function BenchmarkEditionView({ spec, paletteMode, dark, figureStyle }: {
  figureStyle?: FigureStyle;
  spec: BenchmarkEditionsChartSpec;
  paletteMode: MetricAppearance["paletteMode"];
  dark: boolean;
}) {
  const rows = spec.rows.filter(row => !row.hidden);
  const colors = figureStyle && paints(figureStyle, "palette")
    ? metricPalette(figureStyle, spec.rows).filter((_, index) => !spec.rows[index].hidden)
    : resolveModelColorList(rows, paletteMode ?? "provider", {}, {}, [], dark);

  const edges = colors.map(color => insetEdge(figureEdge(figureStyle, color, figureStyle?.grid)));
  return <section data-testid="benchmark-editions-view" className={styles.view} aria-label="评测版本并排">
    <div className={styles.editions}>
      {spec.editions.map((edition, index) => <article key={edition.label} className={styles.edition}>
        <div className={styles.editionHead}>
          <span className={styles.swatch} data-edition={index} aria-hidden="true" />
          <h3>{edition.label}</h3>
        </div>
        <p>{edition.protocol}</p>
        <a href={edition.referenceUrl} target="_blank" rel="noreferrer" data-testid={`benchmark-edition-source-${index}`}>{edition.source}</a>
      </article>)}
    </div>
    {rows.length === 0 ? <p>暂无可见模型</p> : <>
      <p className={styles.note}>{spec.valuesEdited ? "数据已编辑。" : "两版分别显示原始成绩。"}— 为该版本未报告。</p>
      <div className={styles.panels}>
        {spec.editionMetrics.map((metric, index) => {
          const first = index * 2;
          const axis = spec.measures[first];
          const values = [0, 1] as const;
          return <section className={styles.panel} key={first} data-testid={`benchmark-edition-metric-${index}`}>
            <div className={styles.heading}>
              <h3>{metric.label}</h3>
              <p>{metric.unit} · 0–{formatValue(metric.maximum, axis.format)} · {axis.better === "higher" ? "越高越好" : "越低越好"}</p>
            </div>
            <ul className={styles.rows}>
              {rows.map((row, rowIndex) => <li key={rowIndex} className={styles.row}>
                <div className={styles.model}><ModelAttributionMark model={row} size={16} /><strong>{row.name}</strong></div>
                <div className={styles.series}>
                  {values.map(side => {
                    const value = row.values[first + side];
                    const label = value === null ? "—" : formatValue(value, axis.format);
                    return <div key={side} className={styles.readout} data-testid="benchmark-edition-value" data-edition={side} data-model={row.name} data-value={value ?? undefined}
                      aria-label={`${row.name} · ${spec.editions[side].label} · ${value === null ? "未报告" : `${label} ${metric.unit}`}`}>
                      <span className={styles.track} aria-hidden="true">
                        {value !== null && <span className={styles.bar} data-edition={side}
                          style={{ width: `${value / metric.maximum * 100}%`, backgroundColor: colors[rowIndex], boxShadow: value > 0 ? edges[rowIndex] : undefined }} />}
                      </span>
                      <span className={styles.value}>{label}</span>
                    </div>;
                  })}
                </div>
              </li>)}
            </ul>
            <dl className={styles.definitions}>
              {spec.editions.map((edition, side) => <div key={edition.label}>
                <dt>{edition.label}</dt><dd>{metric.definitions[side]}</dd>
              </div>)}
            </dl>
          </section>;
        })}
      </div>
    </>}
  </section>;
}
