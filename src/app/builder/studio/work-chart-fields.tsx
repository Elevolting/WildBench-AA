import { useRef, type Ref, useLayoutEffect } from "react";
import { WorkConflict } from "./work-client";
import { type Item } from "../../../shared/work-items";
import { watchJoinedRead } from "../work-session-headers";
import { type ChartDocument } from "../../../shared/charts/chart-document";
import { chartDefinitions } from "../../../shared/charts/chart-definitions";
import { referenceProjection } from "../chart-library/chart-png-render";
import { exportChartPng } from "../chart-library/export-chart-png";
import { FigureCanvasViewport } from "../figure-canvas-viewport";
import type { ViewOwner } from "../saved-work-view";
import { activeFigurePaper } from "../../../shared/figure-frame";
import { chartDrawing, ChartSheet } from "../chart-library/chart-library-artwork";
import { chartBackground } from "../chart-library/chart-surface";
import { paints } from "../../../shared/figure-style";
import styles from "./work-hub.module.css";
import { verifyExportHead } from "../live-export-head";
import { ChartThemeOptions } from "../chart-library/chart-theme-options";

export function ChartFields({ card, data, update, remember, owner, ownerPending }: { card: Ref<HTMLElement>; data: ChartDocument; update: (draft: ChartDocument) => void; remember?: string; owner?:ViewOwner; ownerPending:boolean }) {
  const { appearance, spec } = data;
  const definition = chartDefinitions[spec.kind];
  const documentFrame = appearance.figureStyle?.frame;
  const frame = activeFigurePaper(documentFrame);
  const drawing = chartDrawing(spec, appearance);
  const { whole, customSkin, customMarks, position, customPalette, mode, byMeasure } = drawing;
  // Keep dormant settings in the document. The legacy provider palette
  // and column labels must not accept edits a styled chart cannot draw.
  const fixedPalette = !!appearance.figureStyle && !customMarks && (!definition.palette || byMeasure);
  const fixedPosition = !!appearance.figureStyle && mode !== "bars";
  const customPosition = mode === "bars" && paints(whole, "labelPosition");
  function style(patch: Partial<ChartDocument["appearance"]>) {
    update({ ...data, appearance: { ...appearance, ...patch } });
  }
  const view = <ChartSheet drawing={drawing} place="studio" cardRef={card} update={style}
    onSelect={selection => {
      if ("measures" in spec) update({ ...data, spec: { ...spec, selection } });
    }} onWeightsChange={weights => {
      if (spec.kind === "personality-ranking") update({ ...data, spec: { ...spec, weights } });
    }} selectionVisible />;
  return <>
    <p>{definition.family} · {definition.label}</p>
    <div className={styles.inline}>
      <label>系列配色<select id="work-chart-palette" value={customMarks ? "custom" : fixedPalette ? "fixed" : appearance.paletteMode}
        disabled={customMarks || fixedPalette}
        onChange={e => style({ paletteMode: e.target.value as typeof appearance.paletteMode })}>
        {fixedPalette && <option value="fixed">{byMeasure ? "按基准" : "图型默认"}</option>}
        {customMarks && <option value="custom">{customPalette}</option>}
        <option value="provider">按厂商</option><option value="distinct">分色</option>
      </select></label>
      <label>数值位置<select id="work-chart-position" value={fixedPosition ? "fixed" : customPosition ? position : appearance.labelPosition}
        disabled={customPosition || fixedPosition}
        onChange={e => style({ labelPosition: e.target.value as typeof appearance.labelPosition })}>
        {fixedPosition && <option value="fixed">不适用</option>}
        <option value="auto">自动</option><option value="top">顶部</option><option value="inside">内部</option>
      </select></label>
    </div>
    <label>图卡主题 <select id="work-theme" value={customSkin ? "custom" : appearance.theme} disabled={customSkin}
      onChange={e => style({ theme: e.target.value as typeof appearance.theme })}>
      <ChartThemeOptions custom={customSkin} />
    </select></label>
    {documentFrame && <p>要调整外框，请在图表库打开本图的「外框与画布」。</p>}
    {(customMarks || customPosition || (customSkin && (!frame || frame.background === "auto"))) &&
      <p>已锁定自定样式覆盖的选项。要修改或复位，请在图表库打开本图的「图表样式」。</p>}
    {frame ? <FigureCanvasViewport key={remember} rememberKey={remember} savedOwner={owner} ownerPending={ownerPending} label="图表画布">
      {view}
    </FigureCanvasViewport> : view}
  </>;
}


export function useWorkChartPng(library: string, item: Item, isCurrent: () => boolean) {
  const card = useRef<HTMLElement>(null);
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => {
    active.current?.abort(new Error("作品已切换，已取消导出。"));
  }, [library, item.id, item.version]);

  async function download(data: ChartDocument) {
    const element = card.current;
    if (!element || !element.isConnected || !isCurrent() || item.body.kind !== "chart" || item.body.id !== item.id) {
      throw new WorkConflict("图表已变化，请重新打开作品。");
    }
    if (active.current) throw new WorkConflict("正在导出这张图表，请等待完成。");
    const controller = new AbortController();
    active.current = controller;
    const release = watchJoinedRead(library, controller);
    const check = () => {
      controller.signal.throwIfAborted();
      if (!isCurrent() || card.current !== element || !element.isConnected) throw new WorkConflict("作品已变化，已取消导出。");
    };
    const verify = async (signal?: AbortSignal) => {
      check();
      await verifyExportHead({ library, id: item.id, kind: "chart", version: item.version }, signal);
      check();
    };
    try {
      await exportChartPng(element, "chart-v" + item.version + ".png", chartBackground(data.appearance), verify,
        "authored", { signal: controller.signal, before: verify, projection: referenceProjection(data, undefined) });
      return "已发起已保存图表 v" + item.version + " 的下载。";
    } finally {
      release();
      active.current = null;
    }
  }
  return { card, download };
}
