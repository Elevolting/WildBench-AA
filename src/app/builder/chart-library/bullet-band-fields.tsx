import { nativeDisplayFormat } from "../../../shared/charts/native-unit-display";
import type { BulletBand } from "../../../shared/charts/bullet";
import type { ChartMeasure } from "../../../shared/charts/chart-spec";
import { NumericTextInput } from "./chart-edit-inputs";
import fieldStyles from "../editor-fields.module.css";

export function BulletBandFields({ bands, measure, change }: {
  bands: BulletBand[]; measure: ChartMeasure; change: (bands: BulletBand[]) => void;
}) {
  const last = bands[bands.length - 1], middle = (last.low + last.high) / 2;
  // The interval boundaries use the same registered dimension as actual and target.
  const format = nativeDisplayFormat(measure);
  const canSplit = bands.length < 8 && last.low < middle && middle < last.high;
  function setEdge(i: number, value: number | null) {
    const v = value ?? Number.NaN;
    change(bands.map((band, j) => ({ ...band,
      ...(j === i ? { low: v } : {}), ...(j === i - 1 ? { high: v } : {}) })));
  }
  return <fieldset className={fieldStyles.editorSection}><legend>命名背景区段</legend>
    <p>相邻区段共用界线。区段不决定优劣，目标标记按各行自己的目标绘制。</p>
    <NumericTextInput label="背景首个下界" format={format} value={bands[0].low} onChange={n => setEdge(0, n)} />
    {bands.map((band, i) => <div className={fieldStyles.fieldGrid} key={i}>
      <label className={fieldStyles.field}>第 {i + 1} 区段名称<input maxLength={60} value={band.label}
        onChange={e => { const label = e.target.value; change(bands.map((item, j) => i === j ? { ...item, label } : item)); }} /></label>
      <NumericTextInput label={"第 " + (i+1) + " 区段上界"} format={format} value={band.high} onChange={n => setEdge(i + 1, n)} />
    </div>)}
    <button type="button" disabled={!canSplit} onClick={() => {
      if (canSplit) change([...bands.slice(0, -1), { ...last, high: middle }, { low: middle, high: last.high, label: "区段 " + (bands.length + 1) }]);
    }}>拆分末段</button>
    <button type="button" disabled={bands.length === 1} onClick={() => {
      if (bands.length > 1) change([...bands.slice(0, -2), { ...bands[bands.length - 2], high: last.high }]);
    }}>合并末两段</button>
  </fieldset>;
}
