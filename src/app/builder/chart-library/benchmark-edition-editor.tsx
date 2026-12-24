import builderStyles from "../builder.module.css";
import fieldStyles from "../editor-fields.module.css";
import { addBenchmarkEditionPair } from "../../../shared/charts/benchmark-edition-draft";
import type { BenchmarkEditionsChartSpec, ChartMeasure } from "../../../shared/charts/chart-spec";

interface Props {
  spec: BenchmarkEditionsChartSpec;
  onChange: (update: (current: BenchmarkEditionsChartSpec) => BenchmarkEditionsChartSpec) => void;
}

export function BenchmarkEditionFields({ spec, onChange }: Props) {
  function changePair(index: number, values: Partial<Pick<ChartMeasure,"format"|"better">>) {
    onChange(current => ({ ...current, measures: current.measures.map((axis,i) =>
      Math.floor(i/2) === index ? { ...axis, ...values } : axis) }));
  }
  return <>
    <section className={fieldStyles.editorSection}><h3>版本与来源</h3>
      <div className={fieldStyles.metaGrid}>
        {spec.editions.map((edition, index) => <fieldset key={index} className={fieldStyles.editorSection}>
          <legend>第 {index + 1} 版</legend>
          {([["label", "版本名"], ["source", "来源简称"], ["referenceUrl", "固定来源链接"], ["protocol", "评测范围与方法"]] as const).map(([key, label]) =>
            <label className={fieldStyles.field} key={key}>{label}<input type="text" id={`benchmark-edition-${index}-${key}`} value={edition[key]} onChange={event => {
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
    <section className={fieldStyles.editorSection}><h3>指标单位与版本定义</h3>
      <div className={fieldStyles.metaGrid}>
        {spec.editionMetrics.map((metric, index) => <fieldset key={index} className={fieldStyles.editorSection}>
          <legend>{metric.label || `指标 ${index+1}`}</legend>
          {([["label", "指标名"], ["unit", "单位"]] as const).map(([key, label]) =>
            <label className={fieldStyles.field} key={key}>{label}<input type="text" id={`benchmark-edition-metric-${index}-${key}`} value={metric[key]} onChange={event => {
              const value = event.target.value;
              onChange(current => ({ ...current, editionMetrics: current.editionMetrics.map((item, i) => i === index ? { ...item, [key]: value } : item) }));
            }} /></label>)}
          <label className={fieldStyles.field}>最高值<input type="number" step="any" min="0" required
            id={`benchmark-edition-metric-${index}-maximum`} value={Number.isFinite(metric.maximum) ? metric.maximum : ""}
            onChange={event=>{
              const value=event.currentTarget.valueAsNumber;
              event.currentTarget.setCustomValidity(Number.isFinite(value)&&value>0 ? "" : "请填写大于零的最高值。");
              onChange(current=>({...current,editionMetrics:current.editionMetrics.map((item,i)=>i===index?{...item,maximum:value}:item)}));
            }}/></label>
          <label className={fieldStyles.field}>两版数值格式<select id={`benchmark-edition-metric-${index}-format`}
            value={spec.measures[index*2].format} onChange={e=>changePair(index,{format:e.target.value as ChartMeasure["format"]})}>
            <option value="number">数值</option><option value="percent">百分数</option><option value="usd">美元</option>
          </select></label>
          <label className={fieldStyles.field}>两版优选方向<select id={`benchmark-edition-metric-${index}-better`}
            value={spec.measures[index*2].better} onChange={e=>changePair(index,{better:e.target.value as ChartMeasure["better"]})}>
            <option value="higher">越高越好</option><option value="lower">越低越好</option>
          </select></label>
          {spec.editions.map((edition, side) => <label key={side} className={fieldStyles.field}>{edition.label || `第 ${side+1} 版`} 定义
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
      <button type="button" id="benchmark-add-metric-pair" className={builderStyles.chipBtn}
        disabled={spec.editionMetrics.length >= 8} onClick={()=>onChange(addBenchmarkEditionPair)}>添加一对同口径指标</button>
      <small>每项指标的两版使用相同格式、优选方向与最高值。新增两列默认缺测。</small>
    </section>
  </>;
}
