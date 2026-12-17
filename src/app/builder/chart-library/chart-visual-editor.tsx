"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { ProviderLogoWrites } from "../use-provider-logo-writes";
import { getCustomProvider, useCustomProviders } from "../custom-logos";
import { ProviderCapsuleField } from "../provider-capsule-picker";
import { providerBrand } from "../model-ranking";
import builderStyles from "../builder.module.css";
import { boxColumns } from "./box-columns";
import { compositionAuthoringIssue } from "../../../shared/charts/matrix-chart-compatibility";
import { supportsModelSelection } from "../../../shared/charts/chart-definitions";
import { numericText, parseDecimalNumber, parseNumeric, scoreNumberText } from "../../../shared/ranking-number";
import { ModelSelection } from "./model-selection";
import { BenchmarkEditionFields } from "./benchmark-edition-editor";
import { readChartSpec, tracksEditedValues, type ChartMeasure, type ChartSpec, type MetricRow, type ValueFormat, type XYChartSpec } from "./chart-spec";
import styles from "./library.module.css";

type Mode = "visual" | "json";
type TextKey = "name" | "provider";
type NumberKey = "low" | "value" | "high" | "q1" | "median" | "q3";
const intervalFieldLabels = { low: "低值", value: "均值", high: "高值" } as const;

function rowValueKeys(rows: readonly MetricRow[]): string[] {
  return rows.map(({ name, provider, values }) => JSON.stringify([name, provider, values])).sort();
}

function dateInput(value: string): number | null {
  const input = value.trim();
  if (input === "") return null;
  const iso = /^(\d{4}-\d{2}-\d{2})(?:T((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?)(Z|[+-]\d{2}:\d{2})?)?$/i.exec(input);
  if (!iso) return parseDecimalNumber(numericText(input)) ?? Number.NaN;

  const [, day, time, zone] = iso;
  const midnight = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== day) return Number.NaN;
  return time === undefined ? midnight.getTime() : Date.parse(`${day}T${time}${zone ?? "Z"}`);
}

function showNumber(value: number): string {
  return Number.isFinite(value) ? String(value) : "";
}

function showDate(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "";
  if (!Number.isInteger(value)) return showNumber(value);

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return showNumber(value);
  const iso = date.toISOString();
  if (iso[0] === "+" || iso[0] === "-") return showNumber(value);
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
}

function DateField({ value, label, required, onChange }: {
  value: number | null;
  label: string;
  required: boolean;
  onChange: (value: number | null) => void;
}) {
  const [text, setText] = useState(() => showDate(value));
  const [previousValue, setPreviousValue] = useState(value);
  if (!Object.is(previousValue, value)) {
    setPreviousValue(value);
    if (!Object.is(dateInput(text), value)) setText(showDate(value));
  }
  return <input type="text" aria-label={label} placeholder="YYYY-MM-DD、ISO 时间或毫秒（UTC）" required={required} value={text}
    onChange={event => {
      const input = event.currentTarget;
      setText(input.value);
      const parsed = dateInput(input.value);
      const invalid = parsed !== null && (!Number.isFinite(parsed) || Math.abs(parsed) > 1e15);
      input.setCustomValidity(invalid ? "请输入有效的 UTC 日期、ISO 时间或时间戳（毫秒）。" : "");
      if (!invalid && (parsed !== null || !required)) onChange(parsed);
    }}
    onBlur={event => {
      if (event.currentTarget.validity.valid) setText(showDate(value));
    }} />;
}

function NumericTextInput({ value, label, format, onChange }: {
  value: number | null; label: string; format: ValueFormat; onChange: (value: number | null) => void;
}) {
  const display = (next: number | null) => next === null ? "" : showNumber(next);
  const [text, setText] = useState(() => display(value));
  const [focused, setFocused] = useState(false);
  const [previousValue, setPreviousValue] = useState(value);
  if (!Object.is(previousValue, value)) {
    setPreviousValue(value);
    if (!focused) setText(display(value));
  }
  return <input type="text" inputMode="decimal" aria-label={label} value={text}
    onFocus={() => setFocused(true)}
    onChange={event => {
      const next = event.target.value;
      setText(next);
      const parsed = parseNumeric(format === "percent" ? scoreNumberText(next) : next, "decimal-point");
      const invalid = next.trim() !== "" && (parsed === null || Math.abs(parsed) > 1e15);
      event.currentTarget.setCustomValidity(invalid ? "请输入绝对值不超过 10¹⁵ 的有效数字，请检查指数和小数点。" : "");
      if (!invalid) onChange(parsed);
    }}
    onBlur={event => {
      setFocused(false);
      if (event.currentTarget.validity.valid) setText(display(value));
    }} />;
}

function metricColumnLabel(spec: Extract<ChartSpec, { measures: ChartMeasure[] }>, index: number): string {
  if (spec.kind !== "benchmark-editions") return spec.measures[index].label;
  return `${spec.editionMetrics[Math.floor(index / 2)].label} · ${spec.editions[index % 2].label}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function commonComposition(measures: readonly ChartMeasure[], field: "unit" | "componentOf"): string {
  const first=measures[0]?.[field];
  return first && measures.every(m=>m[field]===first) ? first : "";
}

function AxisCard({ title, axis, reversed, onChange }: { title: string; axis: ChartMeasure; reversed: boolean; onChange: (axis: ChartMeasure) => void }) {
  return <fieldset className={builderStyles.editorSection}>
    <legend>{title}</legend>
    <div className={builderStyles.fieldGrid}>
      <label className={builderStyles.field}>标签<input type="text" value={axis.label} onChange={event => onChange({ ...axis, label: event.target.value })} /></label>
      <label className={builderStyles.field}>登记单位（不换算）
        <input type="text" maxLength={32} value={axis.unit ?? ""}
          onChange={event => onChange({ ...axis, unit: event.target.value || undefined })} />
      </label>
      <label className={builderStyles.field}>格式<select value={axis.format} onChange={event => onChange({ ...axis, format: event.target.value as ValueFormat })}>
        <option value="number">数字</option><option value="usd">美元</option><option value="percent">百分比</option><option value="date">日期</option>
      </select></label>
      <label className={builderStyles.field}>尺度<select value={axis.scale} onChange={event => onChange({ ...axis, scale: event.target.value as ChartMeasure["scale"] })}>
        <option value="linear">线性</option><option value="log">对数</option>
      </select></label>
      <label className={builderStyles.field}>表现方向<select value={axis.better} onChange={event => onChange({ ...axis, better: event.target.value as ChartMeasure["better"] })}>
        <option value="higher">越高越好</option><option value="lower">越低越好</option>
      </select></label>
      {reversed && <label><input type="checkbox" checked={axis.reversed} onChange={event => onChange({ ...axis, reversed: event.target.checked })} /> 反转坐标轴</label>}
    </div>
  </fieldset>;
}

function TernaryMeasureFields({ measures, onChange }: { measures: readonly ChartMeasure[]; onChange: (measures: ChartMeasure[]) => void }) {
  return <section className={builderStyles.editorSection}><h3>三个组成项</h3>
    <div className={builderStyles.fieldGrid}>
      <label className={builderStyles.field}>所属总量<input id="chart-ternary-component" type="text" maxLength={80}
        value={measures[0].componentOf ?? ""}
        onChange={event => onChange(measures.map(measure => ({ ...measure, componentOf: event.target.value })))} /></label>
      <label className={builderStyles.field}>共同单位<input id="chart-ternary-unit" type="text" maxLength={32}
        value={measures[0].unit ?? ""}
        onChange={event => onChange(measures.map(measure => ({ ...measure, unit: event.target.value })))} /></label>
      {measures.map((measure, index) => <label key={index} className={builderStyles.field}>组成项 {index + 1}
        <input id={`chart-ternary-measure-${index}`} type="text" value={measure.label}
          onChange={event => onChange(measures.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} />
      </label>)}
      <label className={builderStyles.field}>数值格式<select id="chart-ternary-format" value={measures[0].format}
        onChange={event => onChange(measures.map(measure => ({ ...measure, format: event.target.value as ValueFormat })))}>
        <option value="number">数字</option><option value="usd">美元</option><option value="percent">百分比</option>
      </select></label>
    </div>
  </section>;
}

function ObservationPage({total,page,setPage}: {total:number;page:number;setPage:(page:number)=>void}) {
  return <nav aria-label="原始观测分页">
    <button type="button" disabled={page===0} onClick={()=>setPage(page-1)}>上一页观测</button>
    <span>第 {page+1} 页 · 每页 20 条 · 共 {total} 条</span>
    <button type="button" disabled={(page+1)*20>=total} onClick={()=>setPage(page+1)}>下一页观测</button>
  </nav>;
}

function ThresholdObservationFields({draft,onChange}: {
  draft:XYChartSpec & {thresholdHistory:NonNullable<XYChartSpec["thresholdHistory"]>};
  onChange:(next:XYChartSpec)=>void;
}) {
  const source=draft.thresholdHistory;
  const [page,setPage]=useState(0);
  const [keys,setKeys]=useState(()=>source.observations.map((_,i)=>i));
  const nextKey=useRef(keys.length);
  const pageNow=Math.min(page,Math.max(0,Math.ceil(source.observations.length/20)-1));
  type Row=typeof source.observations[number];
  const change=(i:number,next:Partial<Row>)=>onChange({...draft,thresholdHistory:{...source,
    observations:source.observations.map((row,j)=>i===j?{...row,...next}:row)}});
  return <section className={builderStyles.editorSection} aria-label="阶梯原始观测编辑">
    <h3>编辑阶梯原始观测</h3><p>更改原始观测或门槛后重新推导阶梯，不删除原始观测与引用。</p>
    <label>门槛指标名<input value={source.indexName??""} onChange={e=>onChange({...draft,thresholdHistory:{...source,indexName:e.target.value||undefined}})}/></label>
    <div>{source.thresholds.map((threshold,i)=><label key={i}>门槛 {i+1}
      <NumericTextInput value={threshold} label={`门槛 ${i+1}`} format="number" onChange={value=>onChange({...draft,thresholdHistory:{...source,
        thresholds:source.thresholds.map((t,j)=>i===j?value??Number.NaN:t)}})} />
      <button type="button" disabled={source.thresholds.length===1}
        onClick={()=>onChange({...draft,thresholdHistory:{...source,thresholds:source.thresholds.filter((_,j)=>j!==i)}})}>移除门槛 {i+1}</button>
    </label>)}</div>
    <button type="button" disabled={source.thresholds.length>=64}
      onClick={()=>onChange({...draft,thresholdHistory:{...source,thresholds:[...source.thresholds,0]}})}>添加门槛</button>
    <button type="button" disabled={source.observations.length>=10000} onClick={()=>{
      setKeys([...keys,nextKey.current++]);setPage(Math.floor(source.observations.length/20));
      onChange({...draft,thresholdHistory:{...source,observations:[...source.observations,
        {name:"",provider:"",series:"原始观测",x:Number.NaN,y:Number.NaN,progress:Number.NaN}]}});
    }}>添加阶梯观测</button>
    <ObservationPage total={source.observations.length} page={pageNow} setPage={setPage} />
    <div className={builderStyles.editorTableWrap}><table className={builderStyles.editorTable}><thead><tr>
      {["名称","厂商","系列","UTC 日期","数值","能力进度","操作"].map(x=><th key={x} scope="col">{x}</th>)}
    </tr></thead><tbody>{source.observations.slice(pageNow*20,pageNow*20+20).map((row,local)=>{
      const i=pageNow*20+local;
      return <tr key={keys[i]}>
        {(["name","provider","series"] as const).map((k,n)=><td key={k}><input value={row[k]} required
          aria-label={`观测 ${i+1} ${["名称","厂商","系列"][n]}`} onChange={e=>change(i,{[k]:e.target.value})}/></td>)}
        <td><DateField value={row.x} label={`观测 ${i+1} 日期`} required onChange={value=>change(i,{x:value??Number.NaN})}/></td>
        <td><NumericTextInput value={row.y} label={`观测 ${i+1} 数值`} format={draft.y.format} onChange={value=>change(i,{y:value??Number.NaN})}/></td>
        <td><NumericTextInput value={row.progress} label={`观测 ${i+1} 能力进度`} format="number" onChange={value=>change(i,{progress:value??Number.NaN})}/></td>
        <td><button type="button" disabled={source.observations.length===1} onClick={()=>{
          setKeys(keys.filter((_,j)=>i!==j));onChange({...draft,thresholdHistory:{...source,observations:source.observations.filter((_,j)=>i!==j)}});
        }}>移除观测 {i+1}</button></td>
      </tr>;
    })}</tbody></table></div>
  </section>;
}

function CalibrationObservationFields({draft,onChange}:{
  draft:XYChartSpec & {calibrationObservations:NonNullable<XYChartSpec["calibrationObservations"]>};
  onChange:(next:XYChartSpec)=>void;
}){
  const observations=draft.calibrationObservations;
  const [page,setPage]=useState(0);
  const [keys,setKeys]=useState(()=>observations.map((_,i)=>i));
  const nextKey=useRef(keys.length);
  const pageNow=Math.min(page,Math.max(0,Math.ceil(observations.length/20)-1));
  type Row=typeof observations[number];
  const change=(i:number,next:Partial<Row>)=>onChange({...draft,calibrationObservations:observations.map((row,j)=>i===j?{...row,...next}:row)});
  return <section className={builderStyles.editorSection} aria-label="校准原始观测编辑">
    <h3>编辑校准原始观测</h3><p>置信度用 0 到 1。拒答与错误分开保存，分箱结果在应用后重新计算。</p>
    <button type="button" disabled={observations.length>=20000} onClick={()=>{
      setKeys([...keys,nextKey.current++]);setPage(Math.floor(observations.length/20));
      onChange({...draft,calibrationObservations:[...observations,{name:"",provider:"",series:"",benchmark:"",confidence:Number.NaN,correct:null}]});
    }}>添加校准观测</button>
    <ObservationPage total={observations.length} page={pageNow} setPage={setPage} />
    <div className={builderStyles.editorTableWrap}><table className={builderStyles.editorTable}><thead><tr>
      {["名称","厂商","系列","基准","置信度","结果","操作"].map(x=><th key={x} scope="col">{x}</th>)}
    </tr></thead><tbody>{observations.slice(pageNow*20,pageNow*20+20).map((row,local)=>{
      const i=pageNow*20+local;
      return <tr key={keys[i]}>
        {(["name","provider","series","benchmark"] as const).map((k,n)=><td key={k}><input value={row[k]} required
          aria-label={`观测 ${i+1} ${["名称","厂商","系列","基准"][n]}`} onChange={e=>change(i,{[k]:e.target.value})}/></td>)}
        <td><NumericTextInput value={row.confidence} label={`观测 ${i+1} 置信度`} format="number" onChange={value=>change(i,{confidence:value??Number.NaN})}/></td>
        <td><select aria-label={`观测 ${i+1} 结果`} value={row.correct===null?"skip":row.correct?"yes":"no"}
          onChange={e=>change(i,{correct:e.target.value==="skip"?null:e.target.value==="yes"})}>
          <option value="skip">拒答</option><option value="yes">正确</option><option value="no">错误</option></select></td>
        <td><button type="button" disabled={observations.length===1} onClick={()=>{
          setKeys(keys.filter((_,j)=>i!==j));onChange({...draft,calibrationObservations:observations.filter((_,j)=>i!==j)});
        }}>移除观测 {i+1}</button></td>
      </tr>;
    })}</tbody></table></div>
  </section>;
}

export function ChartVisualEditor({ logoWrites, spec, active, onApply, onClose, onDraftChange }: {
  spec: ChartSpec;
  active: boolean;
  onApply: (next: ChartSpec) => void;
  onClose: () => void;
  onDraftChange: (dirty: boolean) => void;
  logoWrites: ProviderLogoWrites;
}) {
  const [draft, setDraft] = useState<ChartSpec>(spec);
  const initialRowCount = "points" in spec ? spec.points.length : spec.rows.length;
  const nextId = useRef(initialRowCount);
  const editor = useRef<HTMLDivElement>(null);
  const [rowIds, setRowIds] = useState(() => Array.from({ length: initialRowCount }, (_, index) => index));
  const [mode, setMode] = useState<Mode>("visual");
  const [json, setJson] = useState(() => JSON.stringify(spec, null, 2));
  const [error, setError] = useState("");
  const [inputInvalid, setInputInvalid] = useState(false);
  const original = JSON.stringify(spec, null, 2);
  const edited = mode === "json" ? json : JSON.stringify(draft, null, 2);
  useLayoutEffect(() => {
    const invalid = mode === "visual" && Boolean(editor.current?.querySelector("input:invalid"));
    onDraftChange(edited !== original || invalid);
  }, [edited, inputInvalid, mode, onDraftChange, original]);
  useCustomProviders();
  const providers = Array.from(new Set(("points" in draft ? draft.points : draft.rows).map(row => row.provider.trim()).filter(Boolean)));

  function changeMode(next: Mode): void {
    if (next === mode) return;
    if (next === "json") {
      if (editor.current?.querySelector<HTMLInputElement>("input:invalid")?.reportValidity() === false) return;
      if ("points" in draft && (draft.thresholdHistory || draft.calibrationObservations)) {
        try { setJson(JSON.stringify(readChartSpec(JSON.stringify(draft)), null, 2)); }
        catch (issue) { setError(`请先更正原始观测：${errorMessage(issue)}`);return; }
      } else setJson(JSON.stringify(draft, null, 2));
    } else {
      try {
        const parsed = readChartSpec(json);
        const count = "points" in parsed ? parsed.points.length : parsed.rows.length;
        const ids = Array.from({ length: count }, () => nextId.current++);
        setDraft(parsed);
        setRowIds(ids);
      } catch (caught) {
        setError(`JSON 校验失败：${errorMessage(caught)}`);
        return;
      }
    }
    setError("");
    setMode(next);
  }

  function apply(): void {
    if (mode === "visual" && "measures" in draft && draft.selection?.length === 0) {
      setError("已删除所有已选对象，请至少勾选一项再应用。");
      return;
    }
    if (editor.current?.querySelector<HTMLInputElement>("input:invalid")?.reportValidity() === false) return;
    try {
      const validated = readChartSpec(mode === "json" ? json : JSON.stringify(draft));
      if (validated.kind === "stack" || validated.kind === "share") {
        const previous=spec.kind==="stack" || spec.kind==="share" ? spec : undefined;
        const issue=compositionAuthoringIssue(previous,validated);
        if (issue) { setError(issue); return; }
      }
      setError("");
      if ("measures" in spec && "measures" in validated && spec.kind === validated.kind && tracksEditedValues(spec.kind)) {
        const source = rowValueKeys(spec.rows);
        const edited = rowValueKeys(validated.rows);
        if (spec.valuesEdited || source.length !== edited.length || source.some((key, index) => key !== edited[index])) {
          onApply({ ...validated, valuesEdited: true });
          return;
        }
      }
      onApply(validated);
    } catch (caught) {
      setError(`图表校验失败：${errorMessage(caught)}`);
    }
  }

  function updateText(index: number, key: TextKey, value: string): void {
    setDraft(current => {
      if ("points" in current) return { ...current, points: current.points.map((row, i) => i === index ? { ...row, [key]: value } : row), calibrationObservations: undefined, thresholdHistory: undefined };
      return { ...current, rows: current.rows.map((row, i) => i === index ? { ...row, [key]: value } : row) } as ChartSpec;
    });
  }

  function updateNumber(index: number, key: NumberKey, value: number | null): void {
    setDraft(current => {
      if (current.kind !== "interval" && current.kind !== "box") return current;
      return { ...current, rows: current.rows.map((row, i) => i === index ? { ...row, [key]: value ?? Number.NaN } : row) } as ChartSpec;
    });
  }

  function addRow(): void {
    const id = nextId.current++;
    setRowIds(current => [...current, id]);
    setDraft(current => {
      if ("points" in current) return { ...current, calibrationObservations: undefined, thresholdHistory: undefined, points: [...current.points, { name: "", provider: "", series: "", x: Number.NaN, y: Number.NaN }] };
      if ("measures" in current) return { ...current, rows: [...current.rows, { name: "", provider: "", group: "", values: current.measures.map(() => null), publicApi: null }] };
      if (current.kind === "interval") return { ...current, rows: [...current.rows, { name: "", provider: "", low: Number.NaN, value: Number.NaN, high: Number.NaN, samples: null, rankRange: "" }] };
      return { ...current, rows: [...current.rows, { name: "", provider: "", low: Number.NaN, q1: Number.NaN, median: Number.NaN, q3: Number.NaN, high: Number.NaN }] };
    });
  }

  function deleteRow(index: number): void {
    setRowIds(current => current.filter((_, i) => i !== index));
    setDraft(current => {
      if ("points" in current) return { ...current, calibrationObservations: undefined, thresholdHistory: undefined, points: current.points.filter((_, i) => i !== index) };
      if ("measures" in current) {
        const selection = current.selection?.filter(i => i !== index).map(i => i > index ? i - 1 : i);
        return { ...current, rows: current.rows.filter((_, i) => i !== index), selection };
      }
      return { ...current, rows: current.rows.filter((_, i) => i !== index) } as ChartSpec;
    });
  }

  const rows = "points" in draft ? draft.points : draft.rows;
  const boxFields = draft.kind === "box" ? boxColumns(draft.whiskerPercentiles) : [];
  return <div ref={editor} className={styles.jsonEditorPanel} data-export-exclude="true"
    onChange={() => setInputInvalid(Boolean(editor.current?.querySelector("input:invalid")))}>
    <div className={styles.groupPicker} role="group" aria-label="编辑模式">
      <button type="button" aria-pressed={mode === "visual"} onClick={() => changeMode("visual")}>可视化排榜与坐标轴配置</button>
      <button type="button" aria-pressed={mode === "json"} onClick={() => changeMode("json")}>高级 JSON</button>
    </div>
    {error && <p className={builderStyles.error} role="alert">{error}</p>}
    {mode === "json" ? <label className={builderStyles.field}>图表 JSON<textarea aria-label="图表 JSON" value={json} onChange={event => setJson(event.target.value)} /></label> : <>
      {active && supportsModelSelection(draft) &&
        <ModelSelection spec={draft}
          onSelect={selection => {
            setDraft(current => "measures" in current ? { ...current, selection } : current);
            setError("");
          }} />}
      <section className={builderStyles.editorSection}><h3>基本信息</h3><div className={builderStyles.metaGrid}>
        {([ ["title", "标题"], ["description", "描述"], ["source", "来源"], ["referenceUrl", "参考链接"] ] as const).map(([key, label]) => <label className={builderStyles.field} key={key}>{label}<input type="text" value={draft[key]} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} /></label>)}
      </div></section>
      {(draft.kind==="stack" || draft.kind==="share") && <section className={builderStyles.editorSection}>
        <h3>堆叠组成定义</h3>
        <p>为同一总量的各组成登记共同单位。这里只标注定义，不换算数值；不同量纲或分母不要相加。</p>
        <div className={builderStyles.fieldGrid}>
          <label className={builderStyles.field}>所属同一总量
            <input type="text" maxLength={80} value={commonComposition(draft.measures, "componentOf")}
              onChange={event => {
                const value=event.currentTarget.value || undefined;
                setDraft(current=>current.kind==="stack"||current.kind==="share" ?
                  {...current,measures:current.measures.map(m=>({...m,componentOf:value}))}:current);
              }} />
          </label>
          <label className={builderStyles.field}>共同单位（不换算）
            <input type="text" maxLength={32} value={commonComposition(draft.measures, "unit")}
              onChange={event => {
                const value=event.currentTarget.value || undefined;
                setDraft(current=>current.kind==="stack"||current.kind==="share" ?
                  {...current,measures:current.measures.map(m=>({...m,unit:value}))}:current);
              }} />
          </label>
        </div>
      </section>}
      {draft.kind === "benchmark-editions" ? <BenchmarkEditionFields spec={draft} onChange={update => setDraft(current => current.kind === "benchmark-editions" ? update(current) : current)} /> :
        draft.kind === "ternary" ? <TernaryMeasureFields measures={draft.measures}
          onChange={measures => setDraft(current => current.kind === "ternary" ? { ...current, measures } : current)} /> :
      <section className={builderStyles.editorSection}><h3>坐标轴配置</h3>
        {"points" in draft ? <div className={builderStyles.metaGrid}>{(["x", "y"] as const).map(key => <div key={key} className={builderStyles.axisCard}><AxisCard title={key === "x" ? "X 轴配置" : "Y 轴配置"} axis={draft[key]} reversed={true} onChange={axis => setDraft(current => "points" in current ? { ...current, [key]: axis } : current)} /></div>)}</div> : "measures" in draft ? <div className={builderStyles.metaGrid}>{draft.measures.map((axis, index) => <div key={index} className={builderStyles.axisCard}><AxisCard title={`指标 ${index + 1}`} axis={axis} reversed={draft.kind === "baseline" || draft.kind === "paired" || draft.kind === "cumulative"} onChange={next => setDraft(current => "measures" in current ? { ...current, measures: current.measures.map((item, i) => i === index ? next : current.kind === "paired" ? { ...item, reversed: next.reversed } : item) } : current)} /></div>)}</div> : <div className={builderStyles.axisCard}><AxisCard title="指标配置" axis={draft.measure} reversed={true} onChange={axis => setDraft(current => "measure" in current ? { ...current, measure: axis } : current)} /></div>}
      </section>}
      {"points" in draft && !draft.thresholdHistory && <>
        <label className={builderStyles.field}>系列含义 <select value={draft.seriesRole??""}
          onChange={e=>{const value=e.target.value;setDraft(current=>"points" in current?{...current,seriesRole:value==="model"||value==="metric"?value:undefined}:current);}}>
          <option value="">按图型默认</option><option value="model">按模型分组</option><option value="metric">按指标分组</option>
        </select></label>
        {draft.kind==="quarter"&&<label className={builderStyles.field}>季度汇总 <select value={draft.quarterAggregation??"sum"}
          onChange={e=>{const value=e.target.value==="median"?"median":"sum";setDraft(current=>current.kind==="quarter"?{...current,quarterAggregation:value}:current);}}>
          <option value="sum">求和</option><option value="median">中位数</option>
        </select></label>}
      </>}
      {draft.kind==="baseline"&&<section className={builderStyles.editorSection}>
        <h3>参考值</h3>
        <p>参考值是此图型必须填写的数据。只修改参考值不会覆盖各模型的原始分数。</p>
        {draft.reference&&<>
          <label className={builderStyles.field}>参考值名称<input value={draft.reference.label}
            onChange={e=>{const label=e.target.value;setDraft(current=>current.kind==="baseline"&&current.reference?{...current,reference:{...current.reference,label}}:current);}}/></label>
          <NumericTextInput label="参考值数值" value={draft.reference.value} format={draft.measures[0].format}
            onChange={value=>setDraft(current=>current.kind==="baseline"&&current.reference?{...current,reference:{...current.reference,value:value??Number.NaN}}:current)}/>
        </>}
      </section>}
      {draft.kind==="box"&&<section className={builderStyles.editorSection}>
        <h3>箱线须端说明</h3><p>只说明下表两端所代表的分位，不从五数汇总倒推分布。</p>
        <label><input type="checkbox" checked={!!draft.whiskerPercentiles} onChange={e=>{const on=e.target.checked;
          setDraft(current=>current.kind==="box"?{...current,whiskerPercentiles:on?[5,95]:undefined}:current);}}/> 标明下须和上须分位</label>
        {draft.whiskerPercentiles && ([0,1] as const).map(index=><NumericTextInput key={index} label={index===0?"下须分位":"上须分位"} format="number"
          value={draft.whiskerPercentiles?.[index]??null} onChange={value=>setDraft(current=>{
            if(current.kind!=="box"||!current.whiskerPercentiles)return current;
            const bounds:[number,number]=[...current.whiskerPercentiles];
            bounds[index]=value??Number.NaN;return {...current,whiskerPercentiles:bounds};
          })}/>)}
      </section>}
      {"points" in draft && draft.thresholdHistory ? <ThresholdObservationFields key="threshold" draft={{...draft,thresholdHistory:draft.thresholdHistory}} onChange={setDraft} />
        : "points" in draft && draft.calibrationObservations ? <CalibrationObservationFields key="calibration" draft={{...draft,calibrationObservations:draft.calibrationObservations}} onChange={setDraft} />
        : <section className={builderStyles.editorSection}><h3>可视化数据表</h3>
        <button type="button" className={builderStyles.chipBtn} onClick={addRow}>添加行</button>
        <div className={builderStyles.editorTableWrap}><table className={builderStyles.editorTable}><thead><tr>
          <th>{"points" in draft ? "名称" : "模型名"}</th><th>厂商</th>
          {"points" in draft ? <><th>系列/档位</th><th>X 值</th><th>Y 值</th><th>样本量</th>{draft.kind==="linked"&&<th>连线顺序</th>}{(draft.kind==="line"||draft.kind==="step")&&<th>断开前一段</th>}</> : "measures" in draft ? <><th>分组</th>{draft.measures.map((_, index) => <th key={index}>{metricColumnLabel(draft, index)}</th>)}<th>API 状态</th></> : draft.kind === "interval" ? <><th>低值</th><th>均值</th><th>高值</th><th>样本数</th><th>名次区间</th></> : boxFields.map(({ key, label }) => <th key={key} scope="col" data-box-column={key}>{label}</th>)}
          <th>操作</th></tr></thead><tbody>{rows.map((row, index) => <tr key={rowIds[index]}>
            <td><input type="text" aria-label={`第 ${index + 1} 行名称`} value={row.name} onChange={event => updateText(index, "name", event.target.value)} /></td>
            <td><ProviderCapsuleField id={`chart-editor-provider-${index}`} compact ariaLabel={`第 ${index + 1} 行厂商`}
              value={row.provider} onChange={provider => updateText(index, "provider", provider)} /></td>
            {"points" in draft && "series" in row ? <>
              <td><input type="text" aria-label={`第 ${index + 1} 行系列`} value={row.series} onChange={event => { const value = event.target.value; setDraft(current => "points" in current ? { ...current, calibrationObservations: undefined, thresholdHistory: undefined, points: current.points.map((item, i) => i === index ? { ...item, series: value } : item) } : current); }} /></td>
              {(["x", "y"] as const).map(key => {
                const change = (value: number) => setDraft(current => "points" in current ? { ...current, calibrationObservations: undefined, thresholdHistory: undefined, points: current.points.map((item, i) => i === index ? { ...item, [key]: value } : item) } : current);
                const label = `第 ${index + 1} 行 ${key.toUpperCase()} 值`;
                return <td key={key}>{draft[key].format === "date" ? <DateField value={row[key]} label={label} required={true} onChange={value => change(value ?? Number.NaN)} /> : <NumericTextInput format={draft[key].format} label={label} value={row[key]} onChange={value => change(value ?? Number.NaN)} />}</td>;
              })}
              <td><NumericTextInput format="number" label={`第 ${index+1} 行样本量`} value={row.samples??null}
                onChange={value=>setDraft(current=>"points" in current?{...current,points:current.points.map((item,i)=>i===index?{...item,samples:value??undefined}:item)}:current)} /></td>
              {draft.kind==="linked"&&<td><NumericTextInput format="number" label={`第 ${index+1} 行连线顺序`} value={row.order??null}
                onChange={value=>setDraft(current=>current.kind==="linked"?{...current,points:current.points.map((item,i)=>i===index?{...item,order:value??undefined}:item)}:current)} /></td>}
              {(draft.kind==="line"||draft.kind==="step")&&<td><input type="checkbox" aria-label={`第 ${index+1} 行断开前一段`} checked={!!row.breakBefore}
                onChange={e=>{const breakBefore=e.target.checked||undefined;setDraft(current=>current.kind==="line"||current.kind==="step"?{...current,points:current.points.map((item,i)=>i===index?{...item,breakBefore}:item)}:current);}} /></td>}
            </> : "measures" in draft && "values" in row ? <>
              <td><input type="text" aria-label={`第 ${index + 1} 行分组`} value={row.group} onChange={event => { const value = event.target.value; setDraft(current => "measures" in current ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, group: value } : item) } : current); }} /></td>
              {draft.measures.map((measure, column) => {
                const label = `第 ${index + 1} 行 ${metricColumnLabel(draft, column)}`;
                const onChange = (value: number | null) => setDraft(current => "measures" in current ? {
                  ...current,
                  rows: current.rows.map((item, i) => i === index ? { ...item, values: item.values.map((entry, j) => j === column ? value : entry) } : item),
                } : current);
                return <td key={column}>{measure.format === "date"
                  ? <DateField label={label} value={row.values[column]} required={false} onChange={onChange} />
                  : <NumericTextInput format={measure.format} label={label} value={row.values[column]} onChange={onChange} />}</td>;
              })}
              <td><select aria-label={`第 ${index + 1} 行 API 状态`} value={row.publicApi == null ? "unknown" : row.publicApi ? "yes" : "no"} onChange={event => { const value = event.target.value === "unknown" ? null : event.target.value === "yes"; setDraft(current => "measures" in current ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, publicApi: value } : item) } : current); }}><option value="unknown">未知</option><option value="yes">公开</option><option value="no">未公开</option></select></td>
            </> : draft.kind === "interval" && "rankRange" in row ? <>
              {(["low", "value", "high"] as const).map(key => <td key={key}><NumericTextInput format={draft.measure.format} label={`第 ${index + 1} 行${intervalFieldLabels[key]}`} value={row[key]} onChange={value => updateNumber(index, key, value)} /></td>)}
              <td><NumericTextInput format="number" label={`第 ${index + 1} 行样本数`} value={row.samples} onChange={value => { setDraft(current => current.kind === "interval" ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, samples: value } : item) } : current); }} /></td>
              <td><input type="text" aria-label={`第 ${index + 1} 行名次区间`} value={row.rankRange} onChange={event => { const value = event.target.value; setDraft(current => current.kind === "interval" ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, rankRange: value } : item) } : current); }} /></td>
            </> : draft.kind === "box" && "q1" in row ? boxFields.map(({ key, label }) => <td key={key} data-box-column={key}><NumericTextInput format={draft.measure.format} label={`第 ${index + 1} 行 ${label}`} value={row[key]} onChange={value => updateNumber(index, key, value)} /></td>) : null}
            <td>
              {draft.kind === "ternary" && "values" in row && <label><input id={`chart-ternary-hidden-${index}`} type="checkbox" checked={row.hidden === true}
                onChange={event => {
                  const hidden = event.target.checked;
                  setDraft(current => current.kind === "ternary" ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, hidden } : item) } : current);
                }} /> 隐藏</label>}
              <button type="button" className={`${builderStyles.chipBtn} ${builderStyles.dangerBtn}`} aria-label={`删除第 ${index + 1} 行`} onClick={() => deleteRow(index)}>删除</button>
            </td>
          </tr>)}</tbody></table></div>
      </section>}
      <section className={builderStyles.editorSection}><h3>自定义厂商 Logo</h3><div className={builderStyles.colorSwatches}>{providers.map(provider => {
        const entry = getCustomProvider(provider);
        const logo = providerBrand(provider).logo;
        return (
          <div className={builderStyles.colorChip} key={provider}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo && <img src={logo} alt="" width={18} height={18} className={builderStyles.logoPreview} />}
            <span>{provider}</span>
            <label className={builderStyles.logoUploadBtn}>上传 Logo<input type="file" accept="image/*" hidden aria-label={`上传 ${provider} Logo`} disabled={logoWrites.pending} onChange={event => logoWrites.upload(provider, entry, event.currentTarget)} /></label>
            {entry?.logo && <button type="button" className={builderStyles.logoResetBtn} disabled={logoWrites.pending} onClick={() => logoWrites.remove(provider, entry)} aria-label={`重置 ${provider} Logo`}>×</button>}
          </div>
        );
      })}</div></section>
    </>}
    <div className={styles.jsonEditorActions}><button type="button" id="library-visual-cancel" disabled={logoWrites.pending} className={builderStyles.chipBtn} onClick={onClose}>取消</button><button type="button" id="library-visual-apply" disabled={logoWrites.pending} className={builderStyles.presetApplyBtn} onClick={apply}>应用到图表</button></div>
  </div>;
}
