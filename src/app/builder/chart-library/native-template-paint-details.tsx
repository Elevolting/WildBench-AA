import { activeFigurePaper, type FigureFrame } from "../../../shared/figure-frame";
import { paints, type FigureChannel, type FigureStyle } from "../../../shared/figure-style";
import { channelNames } from "../figure-presets";
import s from "./native-chart-template-panel.module.css";

const channels = Object.keys(channelNames) as FigureChannel[];
const font = { aa: "AA 榜单", editorial: "编辑衬线", sans: "现代无衬线" };
const line = { auto: "自动", solid: "实线", dashed: "虚线", dotted: "点线" };
const point = { auto: "自动", circle: "圆点", square: "方块", diamond: "菱形" };
const position = { auto: "自动", top: "顶部", inside: "内部", bottom: "底部", hidden: "隐藏" };

function ColorValue({ color }: { color: string }) {
  return <span className={s.paintColor}>
    <span aria-hidden="true" className={s.paintSwatch} style={{ backgroundColor: color }} />
    <code>{color}</code>
  </span>;
}

function displayValue(style: FigureStyle, key: FigureChannel) {
  switch (key) {
    case "palette": return <ol className={s.paintPalette} aria-label="色板顺序">
      {style.palette.map((color, i) => <li key={i}>{i + 1}. <ColorValue color={color} /></li>)}
    </ol>;
    case "font": return font[style.font];
    case "fontSize": case "barWidth": case "spacing": case "radius": return style[key] + " px";
    case "fontWeight": return String(style.fontWeight);
    case "lineStyle": return line[style.lineStyle];
    case "pointShape": return point[style.pointShape];
    case "labelPosition": case "legend": return position[style[key]];
    default: return <ColorValue color={style[key]} />;
  }
}

function FrameDimensions({ frame }: { frame: FigureFrame }) {
  const values = [
    ["内边距", frame.padding], ["内容间距", frame.gap], ["边框宽度", frame.borderWidth], ["外框圆角", frame.radius],
    ["绘图区最小高度", frame.plotHeight], ["画幅内容宽度", frame.aspectInkWidth], ["画幅绘图区高度", frame.aspectPlotHeight],
  ] as const;
  return <><strong>外框尺寸设置</strong><dl>{values.map(([label, value]) => value === undefined ? null :
    <div key={label}><dt>{label}</dt><dd>{value} px{label === "绘图区最小高度" && value === 0 ? "（随内容）" : ""}</dd></div>)}</dl></>;
}

/** Show what the template carries, never inert defaults, per-row overrides or source data.
 * This is a read-only disclosure, not a claim that every chart paints every channel. */
export function NativeTemplatePaintDetails({ style }: { style?: FigureStyle }) {
  if (!style) return null;
  const active = channels.filter(key => paints(style, key));
  const frame = activeFigurePaper(style.frame);
  if (!active.length && !frame) return null;
  return <details className={s.paintDetails}>
    <summary>{active.length ? "将带入的整图外观（" + active.length + " 项）" + (frame ? "及外框尺寸" : "") : "将带入的外框尺寸"}</summary>
    <p>这是模板保存的设置；成图使用其中哪些设置取决于图型和外框。</p>
    {active.length > 0 && <dl>{active.map(key => <div key={key}><dt>{channelNames[key]}</dt><dd>{displayValue(style, key)}</dd></div>)}</dl>}
    {frame && <FrameDimensions frame={frame} />}
  </details>;
}
