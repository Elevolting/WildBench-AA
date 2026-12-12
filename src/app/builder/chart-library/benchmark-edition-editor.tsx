import builderStyles from "../builder.module.css";
import type { BenchmarkEditionsChartSpec } from "./chart-spec";

interface Props {
  spec: BenchmarkEditionsChartSpec;
  onChange: (update: (current: BenchmarkEditionsChartSpec) => BenchmarkEditionsChartSpec) => void;
}

export function BenchmarkEditionFields({ spec, onChange }: Props) {
  return <>
    <section className={builderStyles.editorSection}><h3>版本与来源</h3>
      <div className={builderStyles.metaGrid}>
        {spec.editions.map((edition, index) => <fieldset key={index} className={builderStyles.editorSection}>
          <legend>第 {index + 1} 版</legend>
          {([["label", "版本名"], ["source", "来源简称"], ["referenceUrl", "固定来源链接"], ["protocol", "评测范围与方法"]] as const).map(([key, label]) =>
            <label className={builderStyles.field} key={key}>{label}<input type="text" id={`benchmark-edition-${index}-${key}`} value={edition[key]} onChange={event => {
              const value = event.target.value;
              onChange(current => {
                const editions = [...current.editions] as BenchmarkEditionsChartSpec["editions"];
                editions[index] = { ...editions[index], [key]: value };
                return { ...current, editions };
              });
            }} /></label>)}
        </fieldset>)}
      </div>
    </section>
    <section className={builderStyles.editorSection}><h3>指标单位与版本定义</h3>
      <div className={builderStyles.metaGrid}>
        {spec.editionMetrics.map((metric, index) => <fieldset key={index} className={builderStyles.editorSection}>
          <legend>{metric.label}</legend>
          {([["label", "指标名"], ["unit", "单位"]] as const).map(([key, label]) =>
            <label className={builderStyles.field} key={key}>{label}<input type="text" id={`benchmark-edition-metric-${index}-${key}`} value={metric[key]} onChange={event => {
              const value = event.target.value;
              onChange(current => ({ ...current, editionMetrics: current.editionMetrics.map((item, i) => i === index ? { ...item, [key]: value } : item) }));
            }} /></label>)}
          {spec.editions.map((edition, side) => <label key={side} className={builderStyles.field}>{edition.label} 定义
            <input type="text" value={metric.definitions[side]} id={`benchmark-edition-metric-${index}-definition-${side}`} onChange={event => {
              const value = event.target.value;
              onChange(current => ({ ...current, editionMetrics: current.editionMetrics.map((item, i) => {
                if (i !== index) return item;
                const definitions = [...item.definitions] as typeof item.definitions;
                definitions[side] = value;
                return { ...item, definitions };
              }) }));
            }} />
          </label>)}
        </fieldset>)}
      </div>
    </section>
  </>;
}
