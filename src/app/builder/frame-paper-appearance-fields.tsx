import { frameLimits, type FigureFrame } from "../../shared/figure-frame";
import { ChoiceSelect } from "./choice-select";

const positions = [{ value: "top", label: "上方" }, { value: "bottom", label: "下方" }, { value: "hidden", label: "隐藏" }];
const titleSizes = [{ value: "normal", label: "常规" }, { value: "large", label: "强调" }, { value: "small", label: "紧凑" }, { value: "hidden", label: "隐藏" }];
const numberFields = [
  ["padding", "纸张内边距"], ["gap", "区块间距"], ["plotHeight", "绘图区最小高度（0 自动）"],
  ["borderWidth", "边框宽度"], ["radius", "外框圆角"],
] as const;

export type FrameNumber = typeof numberFields[number][0];
function validNumber(field: FrameNumber, raw: string) {
  const [min, max] = frameLimits[field];
  const value = Number(raw);
  return raw !== "" && Number.isInteger(value) && value >= min && value <= max;
}

export type FrameNumberText = Partial<Record<FrameNumber, string>>;

export function hasInvalidFrameNumber(text: FrameNumberText) {
  return numberFields.some(([field]) => text[field] !== undefined && !validNumber(field, text[field]));
}

type PaperField = FrameNumber | "title" | "subtitle" | "watermark" | "source" | "legend" | "borderColor" | "background";
type Props = {
  id: string;
  draft: Pick<FigureFrame, PaperField>;
  numberText: FrameNumberText;
  recordNumberText: (field: FrameNumber, raw: string) => void;
  change: <K extends PaperField>(field: K, next: FigureFrame[K]) => void;
};

/** Controlled fields only: paste/typing may leave an invalid raw input visible.
 * The inspector owns the last valid draft, edit ordering and the Apply boundary. */
export function FramePaperAppearanceFields({ id, draft, numberText, recordNumberText, change }: Props) {
  return <>
    <label>标题
      <ChoiceSelect id={id + "-title"} aria-label="标题层级" value={draft.title} options={titleSizes}
        onChange={next => change("title", next as FigureFrame["title"])} />
    </label>
    <label>副标题
      <ChoiceSelect id={id + "-subtitle"} aria-label="副标题层级" value={draft.subtitle} options={titleSizes.filter(item => item.value !== "large")}
        onChange={next => change("subtitle", next as FigureFrame["subtitle"])} />
    </label>
    {(["watermark", "source", "legend"] as const).map(field => <label key={field}>
      {{ watermark: "水印", source: "来源", legend: "图例" }[field]}
      <ChoiceSelect id={id + "-" + field} aria-label={{ watermark: "水印位置", source: "来源位置", legend: "图例位置" }[field]}
        value={draft[field]} options={field === "legend" ? [{ value: "auto", label: "原位置" }, ...positions] : positions}
        onChange={next => change(field, next as FigureFrame[typeof field])} />
    </label>)}
    {numberFields.map(([field, label]) => {
      const text = numberText[field];
      const invalid = text !== undefined && !validNumber(field, text);
      const describedBy = invalid ? id + "-" + field + "-range" : undefined;
      const [min, max] = frameLimits[field];
      return <label key={field}>{label}
        <input type="number" name={field} min={min} max={max} step={1}
          value={text ?? draft[field]} aria-label={label}
          aria-invalid={invalid || undefined} aria-describedby={describedBy}
          onChange={event => {
            const raw = event.currentTarget.value;
            recordNumberText(field, raw);
            if (validNumber(field, raw)) change(field, Number(raw));
          }} />
        {invalid && <small id={describedBy}>请输入 {min} 至 {max} 的整数。</small>}
      </label>;
    })}
    <label>边框颜色
      <input type="color" aria-label="边框颜色" value={draft.borderColor} onChange={event => change("borderColor", event.currentTarget.value)} />
    </label>
    <label>纸张颜色
      <input type="color" aria-label="纸张颜色" value={draft.background === "auto" ? "#ffffff" : draft.background}
        onChange={event => change("background", event.currentTarget.value)} />
    </label>
    <button type="button" onClick={() => change("background", "auto")} disabled={draft.background === "auto"}>沿用作品底色</button>
  </>;
}
