import { useState } from "react";
import { readLinearAxisDisplay, type LinearAxisDisplay } from "../../../shared/charts/chart-axis-display";

export function LinearYDisplayControl({ axis = "y", value, tickDecimals, samples, unit, disabled, apply, applyTickDecimals }: {
  axis?: "x" | "y"; value?: LinearAxisDisplay; tickDecimals?: number; samples: readonly number[]; unit: string; disabled: boolean;
  apply: (next?: LinearAxisDisplay) => void;
  applyTickDecimals: (next?: number) => void;
}) {
  const [low,setLow]=useState(value ? String(value.min) : "");
  const [high,setHigh]=useState(value ? String(value.max) : "");
  const [step,setStep]=useState(value?.step === undefined ? "" : String(value.step));
  const [issue,setIssue]=useState("");
  const [digits, setDigits] = useState(tickDecimals === undefined ? "" : String(tickDecimals));
  const min=low.trim()==="" ? NaN : Number(low);
  const max=high.trim()==="" ? NaN : Number(high);
  const outside=min<max ? samples.filter(n=>n<min || n>max).length : 0;
  const name = axis === "x" ? "横轴" : "纵轴";
  return <details data-export-exclude="true" id={`library-linear-${axis}-display`}>
    <summary>{name}范围与刻度</summary>
    <fieldset disabled={disabled}>
      <legend>仅改变显示，不修改观测值{unit ? `（${unit}）` : ""}</legend>
      <label>下限 <input type="number" step="any" value={low} onChange={e=>setLow(e.target.value)} /></label>
      <label>上限 <input type="number" step="any" value={high} onChange={e=>setHigh(e.target.value)} /></label>
      <label>刻度间隔 <input type="number" step="any" value={step} placeholder="自动" onChange={e=>setStep(e.target.value)} /></label>
      <p>未填刻度间隔时自动选刻度。出图使用所选范围，数据原值与来源仍保留。</p>
      {outside>0 && <p role="status">全部数据中有 {outside} 个观测点在显示范围以外。</p>}
      {issue && <p role="alert">{issue}</p>}
      <button type="button" onClick={()=>{
        try {
          const next=readLinearAxisDisplay({min,max,...(step.trim()!=="" && {step:Number(step)})});
          setIssue("");
          apply(next);
        } catch(e) {setIssue(e instanceof Error ? e.message : "轴范围无效。");}
      }}>应用{name}范围</button>
      {value && <button type="button" onClick={()=>apply()}>恢复自动{name}</button>}
      <label>刻度最少小数位 <select value={digits} onChange={e => setDigits(e.target.value)}>
        <option value="">自动</option>
        {Array.from({ length: 9 }, (_, n) => <option key={n} value={n}>{n} 位</option>)}
      </select></label>
      <p>只格式化刻度标签；若分不开相邻刻度，会增加精度。单位与原始值不变。</p>
      <button type="button" disabled={digits === (tickDecimals === undefined ? "" : String(tickDecimals))}
        onClick={() => applyTickDecimals(digits === "" ? undefined : Number(digits))}>应用刻度数字格式</button>
    </fieldset>
  </details>;
}
