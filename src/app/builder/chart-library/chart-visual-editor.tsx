"use client";

import { useRef, useState } from "react";
import { fileToLogoDataUrl, getCustomLogo, removeCustomLogo, setCustomLogo, useCustomProviders } from "../custom-logos";
import { ProviderCapsuleField } from "../provider-capsule-picker";
import { providerBrand } from "../model-ranking";
import builderStyles from "../builder.module.css";
import { readChartSpec, type ChartMeasure, type ChartSpec, type ValueFormat } from "./chart-spec";
import styles from "./library.module.css";

type Mode = "visual" | "json";
type TextKey = "name" | "provider";
type NumberKey = "low" | "value" | "high" | "q1" | "median" | "q3";

function numberInput(value: string): number {
  return value.trim() === "" ? Number.NaN : Number(value);
}

function dateInput(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return numberInput(value);
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? date.getTime() : Number.NaN;
}

function showNumber(value: number): string {
  return Number.isFinite(value) ? String(value) : "";
}

function showDate(value: number): string {
  if (!Number.isFinite(value)) return "";
  const date = new Date(value);
  const day = Number.isNaN(date.getTime()) ? "" : date.toISOString().split("T")[0];
  return dateInput(day) === value ? day : showNumber(value);
}

function DateField({ value, label, onChange }: { value: number; label: string; onChange: (value: number) => void }) {
  const [text, setText] = useState(() => showDate(value));
  const [previousValue, setPreviousValue] = useState(value);
  if (!Object.is(previousValue, value)) {
    setPreviousValue(value);
    if (!Object.is(dateInput(text), value)) setText(showDate(value));
  }
  return <input type="text" aria-label={label} placeholder="YYYY-MM-DD 或毫秒" value={text} onChange={event => {
    const next = event.target.value;
    setText(next);
    onChange(dateInput(next));
  }} />;
}

function NumericTextInput({ value, label, onChange }: { value: number | null; label: string; onChange: (value: number | null) => void }) {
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
      event.currentTarget.setCustomValidity(next.trim() !== "" && !Number.isFinite(Number(next)) ? "请输入有效数字。" : "");
      if (next.trim() === "") onChange(null);
      else {
        const parsed = Number(next);
        if (Number.isFinite(parsed)) onChange(parsed);
      }
    }}
    onBlur={event => {
      setFocused(false);
      if (event.currentTarget.validity.valid) setText(display(value));
    }} />;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function AxisCard({ title, axis, reversed, onChange }: { title: string; axis: ChartMeasure; reversed: boolean; onChange: (axis: ChartMeasure) => void }) {
  return <fieldset className={builderStyles.editorSection}>
    <legend>{title}</legend>
    <div className={builderStyles.fieldGrid}>
      <label className={builderStyles.field}>标签<input type="text" value={axis.label} onChange={event => onChange({ ...axis, label: event.target.value })} /></label>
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

export function ChartVisualEditor({ spec, onApply, onClose }: { spec: ChartSpec; onApply: (next: ChartSpec) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<ChartSpec>(spec);
  const initialRowCount = "points" in spec ? spec.points.length : spec.rows.length;
  const nextId = useRef(initialRowCount);
  const editor = useRef<HTMLDivElement>(null);
  const [rowIds, setRowIds] = useState(() => Array.from({ length: initialRowCount }, (_, index) => index));
  const [mode, setMode] = useState<Mode>("visual");
  const [json, setJson] = useState(() => JSON.stringify(spec, null, 2));
  const [error, setError] = useState("");
  useCustomProviders();
  const providers = Array.from(new Set(("points" in draft ? draft.points : draft.rows).map(row => row.provider.trim()).filter(Boolean)));

  function changeMode(next: Mode): void {
    if (next === mode) return;
    if (next === "json") {
      if (editor.current?.querySelector<HTMLInputElement>("input:invalid")?.reportValidity() === false) return;
      setJson(JSON.stringify(draft, null, 2));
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
    if (editor.current?.querySelector<HTMLInputElement>("input:invalid")?.reportValidity() === false) return;
    try {
      const validated = readChartSpec(mode === "json" ? json : JSON.stringify(draft));
      setError("");
      onApply(validated);
    } catch (caught) {
      setError(`图表校验失败：${errorMessage(caught)}`);
    }
  }

  async function uploadLogo(provider: string, file: File): Promise<void> {
    try {
      setCustomLogo(provider, await fileToLogoDataUrl(file));
      setError("");
    } catch (caught) {
      setError(`Logo 上传失败：${errorMessage(caught)}`);
    }
  }

  function resetLogo(provider: string): void {
    try {
      removeCustomLogo(provider);
      setError("");
    } catch (caught) {
      setError(`Logo 重置失败：${errorMessage(caught)}`);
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
        return { ...current, rows: current.rows.filter((_, i) => i !== index), selection: selection?.length ? selection : undefined };
      }
      return { ...current, rows: current.rows.filter((_, i) => i !== index) } as ChartSpec;
    });
  }

  const rows = "points" in draft ? draft.points : draft.rows;
  return <div ref={editor} className={styles.jsonEditorPanel} data-export-exclude="true">
    <div className={styles.groupPicker} role="group" aria-label="编辑模式">
      <button type="button" aria-pressed={mode === "visual"} onClick={() => changeMode("visual")}>可视化排榜与坐标轴配置</button>
      <button type="button" aria-pressed={mode === "json"} onClick={() => changeMode("json")}>高级 JSON</button>
    </div>
    {error && <p className={builderStyles.error} role="alert">{error}</p>}
    {mode === "json" ? <label className={builderStyles.field}>图表 JSON<textarea aria-label="图表 JSON" value={json} onChange={event => setJson(event.target.value)} /></label> : <>
      <section className={builderStyles.editorSection}><h3>基本信息</h3><div className={builderStyles.metaGrid}>
        {([ ["title", "标题"], ["description", "描述"], ["source", "来源"], ["referenceUrl", "参考链接"] ] as const).map(([key, label]) => <label className={builderStyles.field} key={key}>{label}<input type="text" value={draft[key]} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} /></label>)}
      </div></section>
      <section className={builderStyles.editorSection}><h3>坐标轴配置</h3>
        {"points" in draft ? <div className={builderStyles.metaGrid}>{(["x", "y"] as const).map(key => <div key={key} className={builderStyles.axisCard}><AxisCard title={key === "x" ? "X 轴配置" : "Y 轴配置"} axis={draft[key]} reversed={true} onChange={axis => setDraft(current => "points" in current ? { ...current, [key]: axis } : current)} /></div>)}</div> : "measures" in draft ? <div className={builderStyles.metaGrid}>{draft.measures.map((axis, index) => <div key={index} className={builderStyles.axisCard}><AxisCard title={`指标 ${index + 1}`} axis={axis} reversed={draft.kind === "baseline" || draft.kind === "paired"} onChange={next => setDraft(current => "measures" in current ? { ...current, measures: current.measures.map((item, i) => i === index ? next : current.kind === "paired" ? { ...item, reversed: next.reversed } : item) } : current)} /></div>)}</div> : <div className={builderStyles.axisCard}><AxisCard title="指标配置" axis={draft.measure} reversed={true} onChange={axis => setDraft(current => "measure" in current ? { ...current, measure: axis } : current)} /></div>}
      </section>
      <section className={builderStyles.editorSection}><h3>可视化数据表</h3>
        {"points" in draft && (draft.calibrationObservations || draft.thresholdHistory) && <p>编辑数据点将解除与原始观测数据的关联，之后按表格中的数据点绘图。</p>}
        <button type="button" className={builderStyles.chipBtn} onClick={addRow}>添加行</button>
        <div className={builderStyles.editorTableWrap}><table className={builderStyles.editorTable}><thead><tr>
          <th>{"points" in draft ? "名称" : "模型名"}</th><th>厂商</th>
          {"points" in draft ? <><th>系列/档位</th><th>X 值</th><th>Y 值</th></> : "measures" in draft ? <><th>分组</th>{draft.measures.map((measure, index) => <th key={index}>{measure.label}</th>)}<th>API 状态</th></> : draft.kind === "interval" ? <><th>低值</th><th>均值</th><th>高值</th><th>样本数</th><th>名次区间</th></> : <><th>最小</th><th>Q1</th><th>中位</th><th>Q3</th><th>最大</th></>}
          <th>操作</th></tr></thead><tbody>{rows.map((row, index) => <tr key={rowIds[index]}>
            <td><input type="text" aria-label={`第 ${index + 1} 行名称`} value={row.name} onChange={event => updateText(index, "name", event.target.value)} /></td>
            <td><ProviderCapsuleField id={`chart-editor-provider-${index}`} compact ariaLabel={`第 ${index + 1} 行厂商`}
              value={row.provider} onChange={provider => updateText(index, "provider", provider)} /></td>
            {"points" in draft && "series" in row ? <>
              <td><input type="text" aria-label={`第 ${index + 1} 行系列`} value={row.series} onChange={event => { const value = event.target.value; setDraft(current => "points" in current ? { ...current, calibrationObservations: undefined, thresholdHistory: undefined, points: current.points.map((item, i) => i === index ? { ...item, series: value } : item) } : current); }} /></td>
              {(["x", "y"] as const).map(key => {
                const change = (value: number) => setDraft(current => "points" in current ? { ...current, calibrationObservations: undefined, thresholdHistory: undefined, points: current.points.map((item, i) => i === index ? { ...item, [key]: value } : item) } : current);
                const label = `第 ${index + 1} 行 ${key.toUpperCase()} 值`;
                return <td key={key}>{key === "x" && draft.x.format === "date" ? <DateField value={row.x} label={label} onChange={change} /> : <NumericTextInput label={label} value={row[key]} onChange={value => change(value ?? Number.NaN)} />}</td>;
              })}
            </> : "measures" in draft && "values" in row ? <>
              <td><input type="text" aria-label={`第 ${index + 1} 行分组`} value={row.group} onChange={event => { const value = event.target.value; setDraft(current => "measures" in current ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, group: value } : item) } : current); }} /></td>
              {draft.measures.map((measure, column) => <td key={column}><NumericTextInput label={`第 ${index + 1} 行 ${measure.label}`} value={row.values[column]} onChange={value => { setDraft(current => "measures" in current ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, values: item.values.map((entry, j) => j === column ? value : entry) } : item) } : current); }} /></td>)}
              <td><select aria-label={`第 ${index + 1} 行 API 状态`} value={row.publicApi == null ? "unknown" : row.publicApi ? "yes" : "no"} onChange={event => { const value = event.target.value === "unknown" ? null : event.target.value === "yes"; setDraft(current => "measures" in current ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, publicApi: value } : item) } : current); }}><option value="unknown">未知</option><option value="yes">公开</option><option value="no">未公开</option></select></td>
            </> : "rankRange" in row ? <>
              {(["low", "value", "high"] as const).map(key => <td key={key}><NumericTextInput label={`第 ${index + 1} 行 ${key}`} value={row[key]} onChange={value => updateNumber(index, key, value)} /></td>)}
              <td><NumericTextInput label={`第 ${index + 1} 行样本数`} value={row.samples} onChange={value => { setDraft(current => current.kind === "interval" ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, samples: value } : item) } : current); }} /></td>
              <td><input type="text" aria-label={`第 ${index + 1} 行名次区间`} value={row.rankRange} onChange={event => { const value = event.target.value; setDraft(current => current.kind === "interval" ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, rankRange: value } : item) } : current); }} /></td>
            </> : "q1" in row ? (["low", "q1", "median", "q3", "high"] as const).map(key => <td key={key}><NumericTextInput label={`第 ${index + 1} 行 ${key}`} value={row[key]} onChange={value => updateNumber(index, key, value)} /></td>) : null}
            <td><button type="button" className={`${builderStyles.chipBtn} ${builderStyles.dangerBtn}`} aria-label={`删除第 ${index + 1} 行`} onClick={() => deleteRow(index)}>删除</button></td>
          </tr>)}</tbody></table></div>
      </section>
      <section className={builderStyles.editorSection}><h3>自定义厂商 Logo</h3><div className={builderStyles.colorSwatches}>{providers.map(provider => {
        const logo = providerBrand(provider).logo;
        return (
          <div className={builderStyles.colorChip} key={provider}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo && <img src={logo} alt="" width={18} height={18} className={builderStyles.logoPreview} />}
            <span>{provider}</span>
            <label className={builderStyles.logoUploadBtn}>上传 Logo<input type="file" accept="image/*" hidden aria-label={`上传 ${provider} Logo`} onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void uploadLogo(provider, file); }} /></label>
            {getCustomLogo(provider) && <button type="button" className={builderStyles.logoResetBtn} onClick={() => resetLogo(provider)} aria-label={`重置 ${provider} Logo`}>×</button>}
          </div>
        );
      })}</div></section>
    </>}
    <div className={styles.jsonEditorActions}><button type="button" className={builderStyles.chipBtn} onClick={onClose}>取消</button><button type="button" id="library-visual-apply" className={builderStyles.presetApplyBtn} onClick={apply}>应用到图表</button></div>
  </div>;
}
