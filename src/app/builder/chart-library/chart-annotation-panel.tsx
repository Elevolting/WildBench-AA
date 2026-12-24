"use client";
import {useState, type FormEvent} from "react";
import {annotationLimit, readAuthorAnnotations, type AuthorAnnotation} from "../../../shared/charts/author-annotations";

type Format = "number" | "usd" | "percent" | "date";
type Measure = {label: string; unit?: string; scale: "linear" | "log"; format: Format};
type Role = "x" | "y";
type Kind = AuthorAnnotation["kind"];
type Field = "x1" | "y1" | "x2" | "y2" | "at";
type Draft = {id?: string; kind: Kind; axis: Role; text: string; x1: string; y1: string; x2: string; y2: string; at: string};
const kindLabels: Record<Kind,string> = {rule:"参考线",note:"文字注释",arrow:"箭头",region:"重点区域"};
const blank: Draft = {kind:"rule",axis:"y",text:"",x1:"",y1:"",x2:"",y2:"",at:""};
const coords = (measure: Measure, raw: string) => {
  if (!raw.trim()) throw new TypeError("请填写所需坐标。");
  if (measure.format !== "date") return Number(raw);
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/u.exec(raw);
  if (match) {
    const exact = `${match[1]}:${match[2] ?? "00"}.${(match[3] ?? "").padEnd(3, "0")}Z`;
    const millis = Date.parse(exact);
    if (Number.isFinite(millis) && new Date(millis).toISOString() === exact) return millis;
  }
  throw new TypeError("日期坐标请填写有效的 UTC 日期和时间。");
};
const show = (measure: Measure, value: number) => measure.format === "date"
  ? new Date(value).toISOString().slice(0, -1) : String(value);
export function ChartAnnotationPanel({axes, value, blocked, onApply}: {
  axes: Record<Role,Measure>; value?: readonly AuthorAnnotation[];
  blocked: boolean; onApply: (next: AuthorAnnotation[] | undefined) => void;
}) {
  const [form, setForm] = useState<Draft>();
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState("");
  const change = <K extends keyof Draft>(key: K, next: Draft[K]) => setForm(d => d ? {...d,[key]:next} : d);
  const items = value ?? [];
  function edit(mark: AuthorAnnotation) {
    const {id,text,kind}=mark;
    const draft={...blank,id,text,kind};
    if (kind==="rule") {draft.axis=mark.axis;draft.at=show(axes[mark.axis],mark.at);}
    else {
      const first=kind==="note" ? mark.anchor : kind==="arrow" ? mark.from : mark.lower;
      const last=kind==="arrow" ? mark.to : kind==="region" ? mark.upper : undefined;
      draft.x1=show(axes.x,first.x);draft.y1=show(axes.y,first.y);
      if(last){draft.x2=show(axes.x,last.x);draft.y2=show(axes.y,last.y);}
    }
    setError("");setConfirmRemove("");setForm(draft);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || blocked) return;
    try {
      const id=form.id ?? crypto.randomUUID(), {text,kind,axis}=form;
      const position = (first: boolean) => ({
        x:coords(axes.x,first?form.x1:form.x2),y:coords(axes.y,first?form.y1:form.y2),
      });
      const common={id,text,kind};
      const mark=kind==="rule"?{...common,axis,at:coords(axes[axis],form.at)}
        :kind==="note"?{...common,anchor:position(true)}
        :kind==="arrow"?{...common,from:position(true),to:position(false)}
        :{...common,lower:position(true),upper:position(false)};
      const next=form.id ? items.map(item=>item.id===form.id?mark:item):[...items,mark];
      onApply(readAuthorAnnotations(next,axes));
      setError("");setForm(undefined);
    } catch(e){setError(e instanceof Error ? e.message : "标注无法保存。");}
  }
  const field=(f:Field,axis:Role,label:string)=>form && <label>{label}（{axes[axis].format==="date"?"UTC":axes[axis].unit ?? axes[axis].label}）
    <input type={axes[axis].format==="date"?"datetime-local":"number"} step={axes[axis].format==="date"?"0.001":"any"}
      value={form[f]} required onChange={e=>change(f,e.target.value)} /></label>;
  return <details id="library-author-annotations" data-export-exclude="true">
    <summary>参考线、注释与重点区域</summary>
    <fieldset disabled={blocked}>
      <legend>标注不会改动观测或扩大坐标轴范围</legend>
      <button type="button" disabled={!!form || items.length>=annotationLimit}
        onClick={()=>{setError("");setConfirmRemove("");setForm(blank);}}>添加标注</button>
      {items.length>0 && <ul aria-label="已有标注">{items.map(mark=><li key={mark.id}>
        {kindLabels[mark.kind]}{mark.text?` · ${mark.text}`:""}
        <button type="button" onClick={()=>edit(mark)} disabled={!!form}>编辑</button>
        <button type="button" onClick={()=>setConfirmRemove(mark.id)} disabled={!!form}>移除</button>
        {confirmRemove===mark.id && <span><button type="button" onClick={()=>{
          const next=items.filter(item=>item.id!==mark.id);onApply(next.length?next:undefined);setConfirmRemove("");
        }}>确认移除</button><button type="button" onClick={()=>setConfirmRemove("")}>取消移除</button></span>}
      </li>)}</ul>}
      {form && <form onSubmit={submit}>
        <label>标注类型 <select value={form.kind}
          onChange={e=>change("kind",e.target.value as Kind)}>
          {Object.entries(kindLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>标注文字 <input value={form.text} maxLength={160} required={form.kind==="note"} onChange={e=>change("text",e.target.value)} /></label>
        {form.kind==="rule" ? <>
          <label>参考线坐标轴 <select value={form.axis} onChange={e=>change("axis",e.target.value as Role)}>
            <option value="y">纵轴固定值（横线）</option><option value="x">横轴固定值（竖线）</option>
          </select></label>
          {field("at",form.axis,"参考线位置")}
        </> : <>
          {field("x1","x",form.kind==="note"?"横坐标":"起始横坐标")}
          {field("y1","y",form.kind==="note"?"纵坐标":"起始纵坐标")}
          {form.kind!=="note" && <>{field("x2","x","结束横坐标")}{field("y2","y","结束纵坐标")}</>}
        </>}
        {error && <p role="alert">{error}</p>}
        <button type="submit">保存标注</button>
        <button type="button" onClick={()=>{setError("");setForm(undefined);}}>取消标注修改</button>
      </form>}
    </fieldset>
  </details>;
}
