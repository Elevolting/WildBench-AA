import { readDocumentJson, type JsonValue } from "../document-json";
import { portableFigureFrame } from "../figure-frame";
import { readFigureStyle, reusableStyle, withFigureFrame } from "../figure-style";
import { readBulletBands, type BulletBand } from "./bullet";
import { readHistogramEdges } from "./histogram";
import { readChartMeasures, type ChartMeasure } from "./chart-spec";
import type { ChartAppearance, ChartDocument } from "./chart-document";

export const nativeTemplateProtocol = "wildbench-native-chart-template-v1";
export const maxNativeTemplateBytes = 32768;
type Axis = Omit<ChartMeasure,"comparisonGroup"|"componentOf">;
export type NativeChartShape =
  | { kind:"histogram"; measure:Axis; edges:number[] }
  | { kind:"bullet"; measure:Axis; bands:BulletBand[] }
  | { kind:"area-bubble"; x:Axis; y:Axis; measure:Axis }
  | { kind:"band-line"; x:Axis; measure:Axis };
export type NativeChartTemplate = { protocol:typeof nativeTemplateProtocol; shape:NativeChartShape;
  appearance:Pick<ChartAppearance,"theme"|"paletteMode"|"labelPosition"|"figureStyle"> };
function invalid():never {throw new TypeError("不是可携的个人图型模板，或包含不适用的字段；没有导入作品。");}
function object(raw:unknown, allowed:readonly string[]) {
  if(!raw || typeof raw!=="object" || Array.isArray(raw) || Object.keys(raw).some(k=>!allowed.includes(k)))return invalid();
  return raw as Record<string,unknown>;
}
// Bind only typed axis meaning, never data-specific comparison groups or lineage.
function copyAxis(a:ChartMeasure):Axis {
  return {label:a.label,format:a.format,scale:a.scale,better:a.better,reversed:a.reversed,
    ...(a.unit!==undefined?{unit:a.unit}:{}),...(a.role!==undefined?{role:a.role}:{})};
}
function readAxis(raw:unknown):Axis {
  const v=object(raw,["label","unit","format","scale","better","reversed","role"]);
  return copyAxis(readChartMeasures([v as unknown as JsonValue],1)[0]);
}
function structure(raw:unknown):NativeChartShape {
  if(!raw || typeof raw!=="object" || !("kind" in raw))return invalid();
  const only=(...keys:string[])=>object(raw,["kind","measure",...keys]);
  const measure=readAxis((raw as {measure?:unknown}).measure);
  if(measure.scale!=="linear"||measure.format==="date")return invalid();
  switch(raw.kind) {
    case "histogram":return {kind:raw.kind,measure,edges:readHistogramEdges(only("edges").edges)};
    case "bullet":{
      const bands=only("bands").bands;
      if(!Array.isArray(bands) || bands.length>8)return invalid();
      for(const b of bands)object(b,["low","high","label"]);
      return {kind:raw.kind,measure,bands:readBulletBands(bands)};
    }
    case "area-bubble":{
      const s=only("x","y"), x=readAxis(s.x),y=readAxis(s.y);
      if(measure.reversed || [x,y].some(a=>a.scale!=="linear"||a.format==="date"))return invalid();
      return {kind:raw.kind,x,y,measure};
    }
    case "band-line":{
      const x=readAxis(only("x").x);
      if(x.scale!=="linear")return invalid();
      return {kind:raw.kind,x,measure};
    }
    default:return invalid();
  }
}
function portableAppearance(a:ChartAppearance):NativeChartTemplate["appearance"] {
  const {theme,paletteMode,labelPosition}=a;
  if(!["aa","dark","warm","academic"].includes(theme) || !["provider","distinct"].includes(paletteMode) ||
    !["auto","top","inside"].includes(labelPosition))return invalid();
  const style=a.figureStyle && readFigureStyle(a.figureStyle);
  const frame=style?.frame && portableFigureFrame(style.frame);
  const paint=style && !style.localOnly && style.applied?.length!==0 ? reusableStyle(style):undefined;
  const figureStyle=withFigureFrame(paint,frame);
  return {theme,paletteMode,labelPosition,...(figureStyle?{figureStyle}:{})};
}
function checkedAppearance(raw:unknown) {
  const a=object(raw,["theme","paletteMode","labelPosition","figureStyle"]);
  // Capture projects private siblings away. Import never accepts them and silently discards them.
  if(a.figureStyle!==undefined) {
    const s=readFigureStyle(a.figureStyle);
    if(s.localOnly!==undefined || s.rowColors!==undefined || s.series!==undefined ||
      (s.frame&&["rowEmphasis","rankColumns","rankOrder","layouts"].some(k=>Object.hasOwn(s.frame!,k))))return invalid();
    // Empty private lists may normalize away in the underlying codec.
    const supplied=a.figureStyle as Record<string,unknown>;
    if(["localOnly","rowColors","series"].some(k=>Object.hasOwn(supplied,k)) ||
      (supplied.frame && ["rowEmphasis","rankColumns","rankOrder","layouts"].some(k=>Object.hasOwn(supplied.frame as object,k))))return invalid();
  }
  return portableAppearance(a as unknown as ChartAppearance);
}
export function readNativeChartTemplate(raw:unknown):NativeChartTemplate {
  const t=object(raw,["protocol","shape","appearance"]);
  if(t.protocol!==nativeTemplateProtocol)return invalid();
  return {protocol:nativeTemplateProtocol,shape:structure(t.shape),appearance:checkedAppearance(t.appearance)};
}
export function readNativeTemplateText(text:string):NativeChartTemplate {
  if(text.length>maxNativeTemplateBytes || new TextEncoder().encode(text).length>maxNativeTemplateBytes)
    throw new RangeError("图型模板 JSON 上限为 32 KiB。");
  return readNativeChartTemplate(readDocumentJson(text));
}
export function createNativeChartTemplate(doc:ChartDocument):NativeChartTemplate {
  const s=doc.spec;
  let shape:NativeChartShape;
  switch(s.kind) {
    case "histogram":shape={kind:s.kind,measure:copyAxis(s.measure),edges:s.edges};break;
    case "bullet":shape={kind:s.kind,measure:copyAxis(s.measure),bands:s.bands.map(b=>({low:b.low,high:b.high,label:b.label}))};break;
    case "area-bubble":shape={kind:s.kind,x:copyAxis(s.x),y:copyAxis(s.y),measure:copyAxis(s.measure)};break;
    case "band-line":shape={kind:s.kind,x:copyAxis(s.x),measure:copyAxis(s.measure)};break;
    default:return invalid();
  }
  return readNativeChartTemplate({protocol:nativeTemplateProtocol,shape,appearance:portableAppearance(doc.appearance)});
}
/** Editor draft only, not a persisted document. Keys/data are created only by explicit add/paste. */
export function blankFromNativeChartTemplate(template:NativeChartTemplate):ChartDocument {
  const {shape,appearance}=readNativeChartTemplate(template);
  return {spec:{...shape,title:"未命名图表",description:"作者新建图表",source:"作者提供（待补来源）",referenceUrl:"#",rows:[]},appearance};
}
