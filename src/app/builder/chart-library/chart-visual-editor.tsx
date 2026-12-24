"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { matrixRowLabels } from "../matrix-row-labels";
import type { ProviderLogoWrites } from "../use-provider-logo-writes";
import { getCustomProvider, useCustomProviders } from "../custom-logos";
import { ProviderCapsuleField } from "../provider-capsule-picker";
import { providerBrand } from "../model-ranking";
import builderStyles from "../builder.module.css";
import { bandColumns, bandUtcColumns, bulletColumns, bubbleColumns, nativePasteRowLimit } from "../../../shared/charts/native-observation-table";
import { isNativeObservationSpec, reindexObservations } from "../../../shared/charts/native-observation-order";
import { NativeObservationOrder } from "./native-observation-order";
import { nativeManualRowCapacity } from "./native-manual-row-capacity";
import { bandBreakDraft } from "./band-break-draft";
import { appendBlankNativeRow, nativeEditorColumns, pasteHistogramRows, pasteNativeTableRows } from "../../../shared/charts/native-observation-edit";
import { NativeObservationCells, NativeObservationHeaders } from "./native-observation-cells";
import { NativeObservationPaste } from "./native-observation-paste";
import { BulletBandFields } from "./bullet-band-fields";
import { HistogramPasteField } from "./histogram-paste-field";
import { HistogramEdgeField } from "./histogram-edge-field";
import { boxColumns } from "./box-columns";
import { compositionAuthoringIssue } from "../../../shared/charts/matrix-chart-compatibility";
import { supportsModelSelection } from "../../../shared/charts/chart-definitions";
import { DateField, NumericTextInput } from "./chart-edit-inputs";
import { ModelSelection } from "./model-selection";
import { ChartMeasureFields } from "./chart-measure-fields";
import { CalibrationObservationFields, ThresholdObservationFields } from "./chart-observation-fields";
import { readChartSpec, tracksEditedValues, type ChartMeasure, type ChartSpec, type MetricRow } from "./chart-spec";
import styles from "./library.module.css";

type Mode = "visual" | "json";
type TextKey = "name" | "provider";
type NumberKey = "low" | "value" | "high" | "q1" | "median" | "q3";
const intervalFieldLabels = { low: "低值", value: "均值", high: "高值" } as const;

function rowValueKeys(rows: readonly MetricRow[]): string[] {
  return rows.map(({ name, provider, values }) => JSON.stringify([name, provider, values])).sort();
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

export function ChartVisualEditor({ logoWrites, spec, active, onApply, onClose, onDraftChange, initialMode = "visual", onModeChange }: {
  spec: ChartSpec;
  active: boolean;
  onApply: (next: ChartSpec) => void;
  onClose: () => void;
  onDraftChange: (dirty: boolean) => void;
  logoWrites: ProviderLogoWrites;
  initialMode?: Mode;
  onModeChange?: (mode:Mode) => void;
}) {
  const [draft, setDraft] = useState<ChartSpec>(spec);
  const [breakDraft] = useState(() => bandBreakDraft(spec.kind==="band-line" ? spec.rows : []));
  const initialRowCount = "points" in spec ? spec.points.length : spec.rows.length;
  const nextId = useRef(initialRowCount);
  const editor = useRef<HTMLDivElement>(null);
  const [rowIds, setRowIds] = useState(() => Array.from({ length: initialRowCount }, (_, index) => index));
  const [mode, setMode] = useState<Mode>(initialMode);
  const nativeRows = isNativeObservationSpec(draft) ? draft.rows : undefined;
  const [addCapacity] = useState(() => nativeManualRowCapacity(nativeRows));
  useLayoutEffect(() => { addCapacity.commit(nativeRows); }, [addCapacity, nativeRows]);
  const fullNativeTable = !!nativeRows && nativeRows.length >= nativePasteRowLimit;
  const [json, setJson] = useState(() => JSON.stringify(spec, null, 2));
  const [error, setError] = useState("");
  const [inputInvalid, setInputInvalid] = useState(false);
  const original = JSON.stringify(spec, null, 2);
  const edited = mode === "json" ? json : JSON.stringify(draft, null, 2);
  useLayoutEffect(() => {
    const invalid = mode === "visual" && Boolean(editor.current?.querySelector("input:invalid, textarea:invalid"));
    onDraftChange(edited !== original || invalid);
  }, [edited, inputInvalid, mode, onDraftChange, original]);
  useCustomProviders();
  const providers = Array.from(new Set(("points" in draft ? draft.points : draft.rows).map(row => row.provider.trim()).filter(Boolean)));

  function changeMode(next: Mode): void {
    if (next === mode) return;
    if (next === "json") {
      if (editor.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input:invalid, textarea:invalid")?.reportValidity() === false) return;
      if ("points" in draft && (draft.thresholdHistory || draft.calibrationObservations)) {
        try { setJson(JSON.stringify(readChartSpec(JSON.stringify(draft)), null, 2)); }
        catch (issue) { setError(`请先更正原始观测：${errorMessage(issue)}`);return; }
      } else setJson(JSON.stringify(draft, null, 2));
      if(draft.kind==="band-line")breakDraft.leaveVisual();
    } else {
      try {
        const parsed = readChartSpec(json);
        const count = "points" in parsed ? parsed.points.length : parsed.rows.length;
        const ids = Array.from({ length: count }, () => nextId.current++);
        if(draft.kind==="band-line" || parsed.kind==="band-line"){
          breakDraft.readJson(draft.kind==="band-line"?draft.rows:[],parsed.kind==="band-line"?parsed.rows:[]);
        }
        setDraft(parsed);
        setRowIds(ids);
      } catch (caught) {
        setError(`JSON 校验失败：${errorMessage(caught)}`);
        return;
      }
    }
    setError("");
    addCapacity.changing(nativeRows);
    setMode(next);
    onModeChange?.(next);
  }

  function apply(): void {
    if (mode === "visual" && "measures" in draft && draft.selection?.length === 0) {
      setError("已删除所有已选对象，请至少勾选一项再应用。");
      return;
    }
    if (editor.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input:invalid, textarea:invalid")?.reportValidity() === false) return;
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
    if (!addCapacity.take(nativeRows)) return;
    const id = nextId.current++;
    const observationId = isNativeObservationSpec(draft) ? crypto.randomUUID() : undefined;
    setRowIds(current => [...current, id]);
    setDraft(current => {
      if ("points" in current) return { ...current, calibrationObservations: undefined, thresholdHistory: undefined, points: [...current.points, { name: "", provider: "", series: "", x: Number.NaN, y: Number.NaN }] };
      if ("measures" in current) return { ...current, rows: [...current.rows, { name: "", provider: "", group: "", values: current.measures.map(() => null), publicApi: null }] };
      if (isNativeObservationSpec(current)) return appendBlankNativeRow(current,id+1,observationId!);
      if (current.kind === "interval") return { ...current, rows: [...current.rows, { name: "", provider: "", low: Number.NaN, value: Number.NaN, high: Number.NaN, samples: null, rankRange: "" }] };
      return { ...current, rows: [...current.rows, { name: "", provider: "", low: Number.NaN, q1: Number.NaN, median: Number.NaN, q3: Number.NaN, high: Number.NaN }] };
    });
  }

  function acceptPaste<T>(items:T[],append:boolean,project:(current:ChartSpec,rows:T[],append:boolean)=>ChartSpec):void {
    addCapacity.changing(nativeRows);
    const keys=items.map(()=>nextId.current++);
    setRowIds(before=>append?[...before,...keys]:keys);
    setDraft(current=>project(current,items,append));
  }

  function deleteRow(index: number): void {
    const container = editor.current;
    const adjacent = rowIds[index + 1] ?? rowIds[index - 1];
    requestAnimationFrame(() => {
      if (!container?.isConnected || document.activeElement !== document.body) return;
      const next = adjacent === undefined ? "#library-visual-cancel" : `#chart-editor-name-${adjacent}`;
      container.querySelector<HTMLElement>(next)?.focus();
    });
    addCapacity.changing(nativeRows);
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
  const labels = "measures" in draft ? matrixRowLabels(draft.rows) : rows.map(row => row.name);
  const nativeColumns = isNativeObservationSpec(draft) ? nativeEditorColumns(draft) : [];
  const breakOff = draft.kind==="band-line" ? breakDraft.capture() : undefined;
  const boxFields = draft.kind === "box" ? boxColumns(draft.whiskerPercentiles) : [];
  return <div ref={editor} className={styles.jsonEditorPanel} data-export-exclude="true"
    onChange={() => setInputInvalid(Boolean(editor.current?.querySelector("input:invalid, textarea:invalid")))}>
    <div className={styles.groupPicker} role="group" aria-label="编辑模式">
      <button id="library-mode-visual" type="button" aria-pressed={mode === "visual"} onClick={() => changeMode("visual")}>可视化排榜与坐标轴配置</button>
      <button id="library-mode-json" type="button" aria-pressed={mode === "json"} onClick={() => changeMode("json")}>高级 JSON</button>
    </div>
    {error && <p className={builderStyles.error} role="alert">{error}</p>}
    {mode === "json" ? <label className={builderStyles.field}>图表 JSON<textarea id="library-edit-json" aria-label="图表 JSON" value={json} onChange={event => setJson(event.target.value)} /></label> : <>
      {active && supportsModelSelection(draft) &&
        <ModelSelection spec={draft}
          onSelect={selection => {
            setDraft(current => "measures" in current ? { ...current, selection } : current);
            setError("");
          }} />}
      <section className={builderStyles.editorSection}><h3>基本信息</h3><div className={builderStyles.metaGrid}>
        {([ ["title", "标题"], ["description", "描述"], ["source", "来源"], ["referenceUrl", "参考链接"] ] as const).map(([key, label]) => <label className={builderStyles.field} key={key}>{label}<input id={`library-edit-${key}`} type="text" value={draft[key]} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} /></label>)}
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
      <ChartMeasureFields draft={draft} setDraft={setDraft}/>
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
      {(draft.kind === "bullet" || draft.kind === "area-bubble" || draft.kind === "band-line") &&
        <NativeObservationPaste count={draft.rows.length} bandRows={draft.kind==="band-line"?draft.rows:undefined} columns={draft.kind === "bullet" ? bulletColumns : draft.kind === "area-bubble" ? bubbleColumns : draft.x.format === "date" ? bandUtcColumns : bandColumns}
          onPending={pending => setInputInvalid(pending)} apply={(items,append)=>{
            if(draft.kind==="band-line")breakDraft.paste(draft.rows,items,append);
            acceptPaste(items,append,pasteNativeTableRows);
          }} />}
      {draft.kind === "bullet" && <BulletBandFields bands={draft.bands} measure={draft.measure}
        change={bands => setDraft(current => current.kind === "bullet" ? { ...current, bands } : current)} />}
      {draft.kind === "histogram" && <>
        <HistogramEdgeField edges={draft.edges}
          change={edges => setDraft(current => current.kind === "histogram" ? { ...current, edges } : current)} />
        <HistogramPasteField count={draft.rows.length} onPending={pending => setInputInvalid(pending)}
          apply={(rows,append)=>acceptPaste(rows,append,pasteHistogramRows)} />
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
      {isNativeObservationSpec(draft) && <NativeObservationOrder key={draft.kind} spec={draft} apply={order=>{
        if(editor.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>("input:invalid, textarea:invalid")?.reportValidity()===false) return false;
        addCapacity.changing(nativeRows);
        setRowIds(previous=>order.map(i=>previous[i]));
        setDraft(current=>isNativeObservationSpec(current) && current.kind===draft.kind ? reindexObservations(current,order) : current);
        return true;
      }}/>}
      {"points" in draft && draft.thresholdHistory ? <ThresholdObservationFields key="threshold" draft={{...draft,thresholdHistory:draft.thresholdHistory}} onChange={setDraft} />
        : "points" in draft && draft.calibrationObservations ? <CalibrationObservationFields key="calibration" draft={{...draft,calibrationObservations:draft.calibrationObservations}} onChange={setDraft} />
        : <section className={builderStyles.editorSection}><h3>可视化数据表</h3>
        <button id="chart-editor-add" type="button" className={builderStyles.chipBtn} onClick={addRow} disabled={fullNativeTable || undefined}
          aria-describedby={fullNativeTable ? "native-add-row-limit" : undefined}>添加行</button>
        {fullNativeTable && <p id="native-add-row-limit" role="status" className={styles.inlineNote}>
          已达 {nativePasteRowLimit} 条观测上限，仍可编辑现有行。要新增，请先删除一行；也可在粘贴区明确选择替换全部草稿观测。
        </p>}
        <div className={builderStyles.editorTableWrap}><table className={builderStyles.editorTable}><thead><tr>
          <th>{"points" in draft || isNativeObservationSpec(draft) ? "名称" : "模型名"}</th><th>厂商</th>
          {"points" in draft ? <><th>系列/档位</th><th>X 值</th><th>Y 值</th><th>样本量</th>{draft.kind==="linked"&&<th>连线顺序</th>}{(draft.kind==="line"||draft.kind==="step")&&<th data-break-before-heading>断开前一段</th>}</> : "measures" in draft ? <><th>分组</th>{draft.measures.map((_, index) => <th key={index}>{metricColumnLabel(draft, index)}</th>)}<th>API 状态</th></> : draft.kind === "interval" ? <><th>低值</th><th>均值</th><th>高值</th><th>样本数</th><th>名次区间</th></> : isNativeObservationSpec(draft) ? <NativeObservationHeaders spec={draft} columns={nativeColumns}/> : boxFields.map(({ key, label }) => <th key={key} scope="col" data-box-column={key}>{label}</th>)}
          <th>操作</th></tr></thead><tbody>{rows.map((row, index) => <tr key={rowIds[index]}
            data-chart-row={"id" in row ? row.id : "galleryRowId" in row && row.galleryRowId ? row.galleryRowId : rowIds[index]}>
            <td><input id={`chart-editor-name-${rowIds[index]}`} type="text" aria-label={`第 ${index + 1} 行名称 · ${labels[index]}`} value={row.name} onChange={event => updateText(index, "name", event.target.value)} /></td>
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
                const label = `第 ${index + 1} 行 ${metricColumnLabel(draft, column)} · ${labels[index]}`;
                const onChange = (value: number | null) => setDraft(current => "measures" in current ? {
                  ...current,
                  rows: current.rows.map((item, i) => i === index ? { ...item, values: item.values.map((entry, j) => j === column ? value : entry) } : item),
                } : current);
                return <td key={column} data-chart-column={column}>{measure.format === "date"
                  ? <DateField label={label} value={row.values[column]} required={false} onChange={onChange} />
                  : <NumericTextInput format={measure.format} label={label} value={row.values[column]} onChange={onChange} />}</td>;
              })}
              <td><select aria-label={`第 ${index + 1} 行 API 状态`} value={row.publicApi == null ? "unknown" : row.publicApi ? "yes" : "no"} onChange={event => { const value = event.target.value === "unknown" ? null : event.target.value === "yes"; setDraft(current => "measures" in current ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, publicApi: value } : item) } : current); }}><option value="unknown">未知</option><option value="yes">公开</option><option value="no">未公开</option></select></td>
            </> : draft.kind === "interval" && "rankRange" in row ? <>
              {(["low", "value", "high"] as const).map(key => <td key={key}><NumericTextInput format={draft.measure.format} label={`第 ${index + 1} 行${intervalFieldLabels[key]}`} value={row[key]} onChange={value => updateNumber(index, key, value)} /></td>)}
              <td><NumericTextInput format="number" label={`第 ${index + 1} 行样本数`} value={row.samples} onChange={value => { setDraft(current => current.kind === "interval" ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, samples: value } : item) } : current); }} /></td>
              <td><input type="text" aria-label={`第 ${index + 1} 行名次区间`} value={row.rankRange} onChange={event => { const value = event.target.value; setDraft(current => current.kind === "interval" ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, rankRange: value } : item) } : current); }} /></td>
            </> : isNativeObservationSpec(draft) ? <NativeObservationCells spec={draft} index={index} columns={nativeColumns} setDraft={setDraft} breakOff={breakOff}/> : draft.kind === "box" && "q1" in row ? boxFields.map(({ key, label }) => <td key={key} data-box-column={key}><NumericTextInput format={draft.measure.format} label={`第 ${index + 1} 行 ${label}`} value={row[key]} onChange={value => updateNumber(index, key, value)} /></td>) : null}
            <td>
              {draft.kind === "ternary" && "values" in row && <label><input id={`chart-ternary-hidden-${index}`} type="checkbox" checked={row.hidden === true}
                onChange={event => {
                  const hidden = event.target.checked;
                  setDraft(current => current.kind === "ternary" ? { ...current, rows: current.rows.map((item, i) => i === index ? { ...item, hidden } : item) } : current);
                }} /> 隐藏</label>}
              <button type="button" className={`${builderStyles.chipBtn} ${builderStyles.dangerBtn} ${styles.rowDelete}`} id={`chart-editor-delete-${rowIds[index]}`} aria-label={`删除第 ${index + 1} 行 · ${labels[index]}`} onClick={() => deleteRow(index)}>删除</button>
            </td>
          </tr>)}</tbody></table></div>
      </section>}
      {isNativeObservationSpec(draft) ? <p id="native-chart-provider-logo-scope" className={styles.inlineNote}>
        本图成品不嵌入厂商 Logo。行内厂商名称仍可改；共享 Logo 请在页顶「厂商库」管理。
      </p> : <section className={builderStyles.editorSection}><h3>自定义厂商 Logo</h3><div className={builderStyles.colorSwatches}>{providers.map(provider => {
        const entry = getCustomProvider(provider);
        const logo = providerBrand(provider).logo;
        return (
          <div className={builderStyles.colorChip} key={provider}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo && <img src={logo} alt="" width={18} height={18} className={builderStyles.logoPreview} />}
            <span>{provider}</span>
            <label className={builderStyles.logoUploadBtn}>上传 Logo<input type="file" accept="image/*" className="sr-only" aria-label={`上传 ${provider} Logo`} disabled={logoWrites.pending} onChange={event => logoWrites.upload(provider, entry, event.currentTarget)} /></label>
            {entry?.logo && <button type="button" className={builderStyles.logoResetBtn} disabled={logoWrites.pending} onClick={() => logoWrites.remove(provider, entry)} aria-label={`重置 ${provider} Logo`}>×</button>}
          </div>
        );
      })}</div></section>}
    </>}
    <div className={styles.jsonEditorActions}><button type="button" id="library-visual-cancel" disabled={logoWrites.pending} className={builderStyles.chipBtn} onClick={onClose}>取消</button><button type="button" id="library-visual-apply" disabled={logoWrites.pending} className={builderStyles.presetApplyBtn} onClick={apply}>应用到图表</button></div>
  </div>;
}
