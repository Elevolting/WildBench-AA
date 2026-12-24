import { paints, type FigureStyle } from "../../../shared/figure-style";
import { figureEdge, insetEdge } from "../figure-paint";
import { metricPalette } from "./metric-paint";
import { resolveModelColorList } from "../color-palette";
import { ModelAttributionMark } from "../model-attribution-mark";
import { formatValue, type BenchmarkEditionsChartSpec } from "../../../shared/charts/chart-spec";
import type { MetricAppearance } from "./metric-views";
import styles from "./benchmark-edition-view.module.css";

export function BenchmarkEditionView({ spec, paletteMode, dark, figureStyle }: {
  figureStyle?: FigureStyle;
  spec: BenchmarkEditionsChartSpec;
  paletteMode: MetricAppearance["paletteMode"];
  dark: boolean;
}) {
  const rows = spec.rows.filter(row => !row.hidden);
  const nameCounts=new Map<string,number>();for(const row of rows)nameCounts.set(row.name,(nameCounts.get(row.name)??0)+1);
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
      <p className={styles.note}>{spec.valuesEdited ? "含作者编辑。— 表示当前稿缺值；是否为发布方未报告，请核对原来源。" : "两版分别显示原始成绩。— 为该版本未报告。"}</p>
      <div className={styles.panels}>
        {spec.editionMetrics.map((metric, index) => {
          const first = index * 2;
          const axis = spec.measures[first];
          const axes=[axis,spec.measures[first+1]] as const;
          const independent=axes[0].unit!==axes[1].unit||axes[0].comparisonGroup!==axes[1].comparisonGroup||metric.definitions[0]!==metric.definitions[1];
          const sharedDeclared=!!axes[0].unit&&!!axes[0].comparisonGroup&&!independent;
          const values = [0, 1] as const;
          return <section className={styles.panel} key={first} data-benchmark-axes={independent?"independent":sharedDeclared?"declared-shared":"unverified"} data-testid={`benchmark-edition-metric-${index}`}>
            <div className={styles.heading}>
              <h3>{metric.label}</h3>
              <p>登记单位：{spec.editions[0].label} {axes[0].unit??metric.unit}；{spec.editions[1].label} {axes[1].unit??metric.unit} · {axis.better==="higher"?"越高越好":"越低越好"}</p>
              {independent?<p>定义、单位或口径有差异；仅并列显示原值，不共用长度标尺，不计算跨版差值。</p>:
                <p>展示上限 0–{formatValue(metric.maximum,axis.format)}。{sharedDeclared?"已登记共同口径，仍保留两版协议。":"未登记完全相同口径；显示长度不证明分母相同。"}</p>}
            </div>
            <ul className={styles.rows}>
              {rows.map((row, rowIndex) => <li key={rowIndex} className={styles.row}>
                <div className={styles.model}><ModelAttributionMark model={row} size={16} /><span className={styles.modelText}><strong>{row.name}</strong>{((nameCounts.get(row.name)??0)>1||row.sourceObservation!==undefined)&&<small>{row.provider} · {row.group} · {row.sourceObservation===undefined?"图中第 "+(rowIndex+1)+" 行":"来源记录 "+row.sourceObservation}</small>}</span></div>
                <div className={styles.series}>
                  {values.map(side => {
                    const value = row.values[first + side];
                    const label = value === null ? "—" : formatValue(value, axes[side].format);
                    const unit=axes[side].unit??metric.unit;
                    return <div key={side} className={styles.readout+(independent?" "+styles.independent:"")} data-testid="benchmark-edition-value" data-edition={side} data-model={row.name} data-value={value ?? undefined}
                      aria-label={`${row.name} · ${spec.editions[side].label} · ${value === null ? (spec.valuesEdited ? "当前稿缺值" : "未报告") : `${label} ${unit}`}`}>
                      {!independent&&<span className={styles.track} aria-hidden="true">
                        {value !== null && <span className={styles.bar} data-edition={side}
                          style={{ width: `${value / metric.maximum * 100}%`, backgroundColor: colors[rowIndex], boxShadow: value > 0 ? edges[rowIndex] : undefined }} />}
                      </span>}
                      <span className={styles.value}>{label}{independent&&<small>{unit}</small>}</span>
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
