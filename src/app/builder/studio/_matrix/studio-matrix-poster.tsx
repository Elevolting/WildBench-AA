"use client";

import { useStylePreview } from "../../chart-library/chart-preview";
import type { ChartMeasure } from "../../../../shared/charts/chart-spec";
import { useRef, useState } from "react";
import { figureSurface } from "../../figure-paint";
import { controlStyle, nativeValue, type ComparisonProps } from "./matrix-comparison";
import { MatrixImageNotice } from "./matrix-image-notice";
import { matrixPosterLayout, toolsSuffix } from "./matrix-poster-layout";
import type { MatrixOverlayPair, MatrixParticipation, MatrixPosterSettings, NewMatrixParticipant } from "../../matrix-store";
import { ModelAttributionMark } from "../../model-attribution-mark";
import { PosterVerticalBars } from "../../poster-bar-bands";
import { PosterParticipationEditor } from "../../poster-participation-editor";
import matrixStyles from "../../studio/_matrix/matrix-presentation.module.css";

interface PosterProps extends ComparisonProps {
  columnIds?: readonly string[];
  posterSettings: MatrixPosterSettings;
  overlayPair: MatrixOverlayPair | undefined;
  onPosterSettingsChange: (patch: Partial<MatrixPosterSettings>) => void;
  participation: MatrixParticipation;
  onMetricParticipationChange: (metric: number, rows: readonly number[] | null) => Promise<boolean>;
  onMetricScoreChange: (metric: number, row: number, score: number | null) => Promise<boolean>;
  onAddMetricParticipant: (metric: number, participant: NewMatrixParticipant) => Promise<boolean>;
}

function PosterControls({ posterSettings, onPosterSettingsChange: updateSettings, layout, tokens }:
  Pick<PosterProps, "posterSettings" | "onPosterSettingsChange"> & {
    layout: ReturnType<typeof matrixPosterLayout>;
    tokens: ReturnType<typeof figureSurface>;
  }) {
  const { facetBy, columns, orientation, showTopLogos, showBottomLogos, stackOverlays } = posterSettings;
  const { availablePairs, overviewOptions, selectedOverview, overview, suggestedOverview, hasVerticalPanels } = layout;
  return (
    <div data-export-exclude="true" style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
      <button id="studio-matrix-poster-preset-overview" type="button" style={controlStyle(tokens)} disabled={!suggestedOverview}
        onClick={() => updateSettings({ facetBy: "benchmark", orientation: "vertical", columns: 2,
          overviewMetricIndex: selectedOverview?.col ?? suggestedOverview.col, showTopLogos: true, showBottomLogos: false, showModelNames: true })}>总览＋分项</button>
      <button id="studio-matrix-poster-preset-four-column" type="button" style={controlStyle(tokens)}
        onClick={() => updateSettings({ facetBy: "benchmark", orientation: "vertical", columns: 4,
          overviewMetricIndex: null, showTopLogos: true, showBottomLogos: false, showModelNames: false })}>四列领域对比</button>
      <label>分面维度 <select id="studio-matrix-poster-facet" style={controlStyle(tokens)} value={facetBy} onChange={event => updateSettings({ facetBy: event.target.value === "model" ? "model" : "benchmark" })}>
        <option value="benchmark">按测评榜单（每卡=1 榜单）</option>
        <option value="model">按模型档案（每卡=1 模型）</option>
      </select></label>
      <label>海报布局 <select id="studio-matrix-poster-columns" style={controlStyle(tokens)} value={columns} onChange={event => {
        const value = Number(event.target.value);
        if (value === 2 || value === 3 || value === 4) updateSettings({ columns: value });
      }}>
        <option value={2}>2 列</option><option value={3}>3 列</option><option value={4}>4 列</option>
      </select></label>
      <label>图形 <select id="studio-matrix-poster-orientation" style={controlStyle(tokens)} value={orientation} onChange={event => updateSettings({ orientation: event.target.value === "vertical" ? "vertical" : "horizontal" })}>
        <option value="horizontal">横向条形</option><option value="vertical">竖向柱图</option>
      </select></label>
      {facetBy === "benchmark" && <>
        {availablePairs.length > 0 && <label><input id="studio-matrix-poster-stack-overlays" type="checkbox" checked={stackOverlays !== false}
          onChange={event => updateSettings({ stackOverlays: event.target.checked })} /> 堆叠增强分</label>}
        <label>跨行总览 <select id="studio-matrix-poster-overview" style={controlStyle(tokens)} value={overview ?? ""}
          onChange={event => updateSettings({ overviewMetricIndex: event.target.value === "" ? null : Number(event.target.value) })}>
          <option value="">无</option>
          {overviewOptions.map(({ measure, col }) => <option key={col} value={col}>{measure.label}</option>)}
        </select></label>
        {hasVerticalPanels && <>
          <label><input id="studio-matrix-poster-top-logos" type="checkbox" checked={showTopLogos}
            onChange={event => updateSettings({ showTopLogos: event.target.checked })} /> 柱内 Logo</label>
          <label><input id="studio-matrix-poster-bottom-logos" type="checkbox" checked={showBottomLogos}
            onChange={event => updateSettings({ showBottomLogos: event.target.checked })} /> 柱底 Logo</label>
          <label><input id="studio-matrix-poster-model-names" type="checkbox" checked={posterSettings.showModelNames}
            onChange={event => updateSettings({ showModelNames: event.target.checked })} /> 柱底模型名</label>
        </>}
      </>}
    </div>
  );
}

export function MatrixMultiPanelPosterView(props: PosterProps) {
  const sample = useStylePreview();
  const { spec, dark, rowColors, protagonistIndex, comparisonIndex, participation, posterSettings,
    onPosterSettingsChange: updateSettings, onMetricParticipationChange, onAddMetricParticipant, onMetricScoreChange } = props;
  const tokens = figureSurface(dark, props.figureStyle);
  const [editingMetric, setEditingMetric] = useState<number | null>(null);
  const returnTo = useRef<{ button: HTMLButtonElement; columnId?: string; measure: ChartMeasure } | null>(null);
  function openParticipants(index: number, button: HTMLButtonElement) {
    returnTo.current = { button, columnId: props.columnIds?.[index], measure: spec.measures[index] };
    setEditingMetric(index);
  }
  function closeParticipants() {
    const owner = returnTo.current;
    returnTo.current = null;
    setEditingMetric(null);
    if (!owner || editingMetric === null ||
      (owner.columnId === undefined ? spec.measures[editingMetric] !== owner.measure : props.columnIds?.[editingMetric] !== owner.columnId)) return;
    // Restore only the actual trigger, never another control that reuses its index.
    requestAnimationFrame(() => {
      const button = owner.button;
      if (!returnTo.current && document.activeElement === document.body &&
        button.isConnected && button.dataset.posterColumnId === owner.columnId && !button.disabled &&
        !button.closest("[inert]") && button.getClientRects().length > 0) button.focus({ preventScroll: true });
    });
  }
  const { facetBy } = posterSettings;
  const layout = matrixPosterLayout(props);
  const {
    order, vertical, overview, panels, visibleOrder, gridCount, bandSize, numbered,
    panelWidth, participatingRows, normalizedCols, ranksByCol,
  } = layout;
  const barCorners = vertical ? `${tokens.barRadius}px ${tokens.barRadius}px 0 0` : `0 ${tokens.barRadius}px ${tokens.barRadius}px 0`;

  return (
    <div style={{ color: tokens.ink, fontVariantNumeric: "tabular-nums" }}>
      {!sample && <PosterControls posterSettings={posterSettings} onPosterSettingsChange={updateSettings} layout={layout} tokens={tokens} />}
      {facetBy === "benchmark" && visibleOrder.length > 0 && <ul className={matrixStyles.posterLegend} aria-label="模型图例">
        {visibleOrder.map(index => <li key={index} data-legend-row={index}>
          <span aria-hidden="true" style={{ background: rowColors[index] }} />
          {numbered && <small>#{index + 1}</small>}
          <strong>{spec.rows[index].name}</strong>
        </li>)}
      </ul>}
      {!visibleOrder.length && <MatrixImageNotice>各领域均无可见参评对象，请先选择参评名单。</MatrixImageNotice>}
      <p data-testid="studio-poster-coverage-legend" style={{ fontSize: 12, color: tokens.muted }}>已测数按本领域参评名单统计。— 为未测，0 为有效分数。</p>
      <div style={{ overflowX: "auto" }}>
        <div id={sample ? undefined : "studio-matrix-poster-grid"} style={{ display: "grid", gridTemplateColumns: `repeat(${gridCount}, minmax(0, 1fr))`, minWidth: panelWidth * gridCount + 12 * (gridCount - 1), gap: 12, paddingBlock: 12 }}>
          {facetBy === "model" ? order.map(rowIndex => {
            const row = spec.rows[rowIndex];
            const color = rowColors[rowIndex];
            const isHero = rowIndex === protagonistIndex;
            return (
              <section key={rowIndex} style={{ border: `1px solid ${isHero ? color : tokens.border}`, borderTop: `3px solid ${color}`, borderRadius: 8, padding: 12 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 10 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: 14 }}>
                    <ModelAttributionMark model={row} size={18} />
                    <span>{row.name}</span>
                  </span>
                  <span style={{ fontSize: 11, color: tokens.muted }}>{isHero ? "★ 主角" : rowIndex === comparisonIndex ? "对照" : row.provider}</span>
                </div>
                <div style={{ display: "grid", gap: 8, gridTemplateColumns: vertical ? `repeat(${spec.measures.length}, minmax(0, 1fr))` : "1fr" }}>
                  {spec.measures.map((measure, col) => {
                    const included = participatingRows[col].has(rowIndex);
                    const value = included ? row.values[col] ?? null : null;
                    const norm = normalizedCols[col][rowIndex] ?? null;
                    const pct = norm === null ? 0 : Math.max(8, Math.round(norm * 100));
                    const rankIdx = value === null ? -1 : ranksByCol[col].indexOf(value);
                    const rankTag = rankIdx >= 0 ? `#${rankIdx + 1}` : "—";
                    const bar = (
                      <div style={{ position: "relative", height: vertical ? 92 : 8, background: tokens.subtleSurface, borderRadius: barCorners, margin: vertical ? "0 auto" : "4px 0", width: vertical ? 28 : "100%", overflow: "hidden" }}>
                        {value !== null && (
                          <span style={{ position: "absolute", background: color, borderRadius: barCorners, ...(vertical ? { left: 0, bottom: 0, width: "100%", height: `${pct}%` } : { left: 0, top: 0, height: "100%", width: `${pct}%` }) }} />
                        )}
                      </div>
                    );
                    const amount = <strong>{included ? nativeValue(value, measure) : "未参评"} {rankIdx >= 0 && <small style={{ fontWeight: 500, opacity: 0.72 }}>{rankTag}</small>}</strong>;
                    return (
                      <div key={col} style={{ fontSize: 11, textAlign: vertical ? "center" : "left" }}>
                        {vertical ? <><div style={{ marginBottom: 4 }}>{amount}</div>{bar}<div className={matrixStyles.posterBenchmarkBadge}>{measure.label}</div></>
                          : <><div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 6 }}><span>{measure.label}</span>{amount}</div>{bar}</>}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          }) : panels.map(({ measure, col, members, enhancedCol, scores, min, max, span, zero }) => {
            const columnIndices = enhancedCol === undefined ? [col] : [col, enhancedCol];
            const enhancedMeasure = enhancedCol === undefined ? undefined : spec.measures[enhancedCol];
            return (
              <section key={col} data-poster-metric={col} data-poster-overview={col === overview ? "true" : undefined}
                data-poster-enhanced-metric={enhancedCol} aria-labelledby={`${sample ? "figure-" : ""}studio-poster-benchmark-title-${col}`}
                className={matrixStyles.posterPanel} style={{ gridColumn: col === overview ? "1 / -1" : undefined }}>
                {!sample && <div className={matrixStyles.posterPanelToolbar} data-export-exclude="true">{columnIndices.map((index, position) => {
                  const label = spec.measures[index].label;
                  const count = participatingRows[index].size;
                  return <button key={index} id={`studio-matrix-poster-participants-${index}`} type="button"
                    aria-haspopup="dialog" aria-label={`${label} 参评对象，${count} 项`} data-poster-column-id={props.columnIds?.[index]}
                    style={{ ...controlStyle(tokens), padding: "2px 7px", cursor: "pointer" }} onClick={event => openParticipants(index, event.currentTarget)}>
                    {enhancedCol === undefined ? "参评对象" : position === 0 ? "基础参评" : "增强参评"} · {count} 项
                  </button>;
                })}</div>}
                <small data-testid={`studio-poster-coverage-${col}`} style={{ color: tokens.muted }}>
                  {columnIndices.map((index, position) => {
                    const measured = ranksByCol[index].length;
                    const label = enhancedCol === undefined ? "" : position === 0 ? "基础" : "增强";
                    return `${label}已测 ${measured}/${participatingRows[index].size}`;
                  }).join(" · ")}
                </small>
                {members.length === 0 ? <p data-poster-empty-roster style={{ margin: 0, fontSize: 12, color: tokens.muted }}>暂无参评对象</p>
                  : vertical || enhancedCol !== undefined ? <PosterVerticalBars {...props} col={col} enhancedCol={enhancedCol} scores={scores} order={members} numbered={numbered}
                    range={{ min, max }} overview={col === overview} capacity={bandSize * (col === overview ? gridCount : 1)} /> :
                <div style={{ display: "grid", gap: 8 }}>
                  {members.map(index => {
                    const row = spec.rows[index];
                    const value = row.values[col] ?? null;
                    const start = Math.min(zero, ((value ?? 0) - min) / span * 100);
                    const length = Math.abs(value ?? 0) / span * 100;
                    const bar = <div style={{ position: "relative", height: 8, background: tokens.subtleSurface, margin: "4px 0" }}>
                      {value !== null && <span style={{ position: "absolute", background: rowColors[index], borderRadius: barCorners, boxShadow: dark ? `inset 0 0 0 1px ${tokens.muted}` : undefined,
                        left: `${start}%`, width: `${length}%`, height: "100%" }} />}
                      <span style={{ position: "absolute", background: tokens.baseline, left: `${zero}%`, width: 1, height: "100%" }} />
                      {value !== null && <i style={{ position: "absolute", background: rowColors[index], border: `1px solid ${tokens.ink}`, borderRadius: "50%", width: 6, height: 6,
                        top: "50%", left: `${(value - min) / span * 100}%`, transform: "translate(-50%,-50%)" }} />}
                    </div>;
                    const identity = <span style={{ display: "inline-flex", alignItems: "center", gap: 4, overflowWrap: "anywhere" }}>
                      <ModelAttributionMark model={row} size={15} />{row.name}
                    </span>;
                    const amount = <strong data-poster-score>{nativeValue(value, measure)}</strong>;
                    return <div key={index} data-poster-model={row.name} style={{ fontSize: 11 }}>
                      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 6 }}>{identity}{amount}</div>{bar}
                    </div>;
                  })}
                </div>}
                <div className={matrixStyles.posterPanelCaption}>
                  <h3 id={`${sample ? "figure-" : ""}studio-poster-benchmark-title-${col}`} data-poster-benchmark-badge className={matrixStyles.posterBenchmarkBadge}>{measure.label}</h3>
                  {enhancedMeasure && !toolsSuffix.test(enhancedMeasure.label) && <small>{enhancedMeasure.label}</small>}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      {editingMetric !== null && spec.measures[editingMetric] && <PosterParticipationEditor key={editingMetric}
        measure={spec.measures[editingMetric]} metricIndex={editingMetric} rows={spec.rows} selected={participation[editingMetric]}
        onClose={closeParticipants} onChange={members => onMetricParticipationChange(editingMetric, members)}
        onAdd={participant => onAddMetricParticipant(editingMetric, participant)}
        onScoreChange={(row, score) => onMetricScoreChange(editingMetric, row, score)} />}
    </div>
  );
}
