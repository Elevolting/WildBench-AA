import { useState } from "react";
import { formatExactValue } from "./chart-library/chart-spec";
import { chartSurfaceTokens } from "./chart-theme";
import type { RankedModel, SortDirection } from "./model-ranking";
import { ProviderMark } from "./provider-mark";
import { serviceLabel } from "./ranking-browser-state";
import styles from "./studio-provider-distribution.module.css";

type ColoredModel = RankedModel & { color: string };

interface Observation {
  model: ColoredModel;
  position: number;
  key: string;
}
interface Group {
  provider: string;
  markers: Marker[];
  total: number;
  part: number;
}
interface Marker extends Observation {
  coincident: readonly Observation[];
}
interface Dot extends Marker {
  x: number;
  lane: number;
}

const plotWidth = 432;
const margin = 13;
const laneSize = 11;
const minimumDx = 11;
const markerLimit = 100;
const countLabelSpace = 34;
const grid = [0, .25, .5, .75, 1];
const at = (fraction: number) => margin + fraction * (plotWidth - 2 * margin);

function providerGroups(models: readonly ColoredModel[]): Group[] {
  const groups = new Map<string, Observation[]>();
  models.forEach((model, position) => {
    const group = groups.get(model.provider) ?? [];
    group.push({ model, position, key: model.rowId ?? `row-${position}` });
    groups.set(model.provider, group);
  });
  return [...groups].flatMap(([provider, observations]) => {
    const byScore = new Map<number, Observation[]>();
    for (const observation of observations) {
      const sameScore = byScore.get(observation.model.score) ?? [];
      sameScore.push(observation);
      byScore.set(observation.model.score, sameScore);
    }
    const markers: Marker[] = observations.flatMap(observation => {
      const sameScore = byScore.get(observation.model.score) ?? [observation];
      if (sameScore.length <= 32) return [{ ...observation, coincident: [observation] }];
      return sameScore[0] === observation ? [{ ...observation, coincident: sameScore }] : [];
    });
    const total = observations.length;
    return Array.from({ length: Math.ceil(markers.length / markerLimit) }, (_, part) => {
      const offset = part * markerLimit;
      return { provider, markers: markers.slice(offset, offset + markerLimit), total, part };
    });
  });
}

interface Strip extends Group {
  dots: Dot[];
  lanes: number;
  rowHeight: number;
}

function chartPanels(groups: readonly Strip[]): Strip[][] {
  const panels: Strip[][] = [];
  let panel: Strip[] = [];
  let height = 0;
  const targetHeight = Math.max(1240, Math.ceil(groups.reduce((sum, group) => sum + group.rowHeight, 0) / 7));
  for (const group of groups) {
    if (panel.length && height + group.rowHeight > targetHeight && panels.length < 6) {
      panels.push(panel);
      panel = [];
      height = 0;
    }
    panel.push(group);
    height += group.rowHeight;
  }
  if (panel.length) panels.push(panel);
  return panels;
}

function placeDots(markers: readonly Marker[], position: (score: number) => number) {
  const sorted = markers.map(observation => ({ ...observation, x: position(observation.model.score) }))
    .sort((a, b) => a.x - b.x || a.position - b.position);
  const laneEnds: number[] = [];
  const dots: Dot[] = sorted.map(observation => {
    const grouped = observation.coincident.length > 1;
    const start = observation.x - (grouped && observation.x > plotWidth - 38 ? countLabelSpace : 0);
    const end = observation.x + (grouped && observation.x <= plotWidth - 38 ? countLabelSpace : 0);
    let lane = laneEnds.findIndex(taken => start - taken >= minimumDx);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = end;
    return { ...observation, lane };
  });
  return { dots, laneCount: laneEnds.length };
}

export function StudioProviderDistribution({ models, dark, metric, sortDirection, scoreSuffix }: {
  models: readonly ColoredModel[];
  dark: boolean;
  metric: string;
  sortDirection: SortDirection;
  scoreSuffix: string;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const tokens = chartSurfaceTokens(dark);
  if (!models.length) return <p>暂无可见模型。</p>;
  const groups = providerGroups(models);
  const observations = groups.flatMap(group => group.markers.flatMap(marker => marker.coincident)).sort((a, b) => a.position - b.position);
  const chosen = observations.find(item => item.key === selectedKey) ?? observations[0];
  const scores = models.map(model => model.score);
  const low = Math.min(...scores);
  const high = Math.max(...scores);
  const range = high - low;
  const midpoint = low + range / 2;
  const position = (score: number) => at(range ? (score - low) / range : .5);
  const ticks = range ? grid.map(at) : [at(.5)];
  const countProviders = new Set(models.map(model => model.provider)).size;
  const scoreLabel = (score: number) => `${formatExactValue(score, "number")}${scoreSuffix}`;
  const strips = groups.map(group => {
    const { dots, laneCount } = placeDots(group.markers, position);
    return { ...group, dots, lanes: laneCount, rowHeight: Math.max(26, Math.ceil(group.provider.length / 14) * 14 + 18, laneCount * 6 + 12) };
  });
  const panels = chartPanels(strips);
  const hasClusters = strips.some(group => group.dots.some(dot => dot.coincident.length > 1));

  return <section data-testid="studio-provider-distribution" className={styles.figure} style={{ color: tokens.ink }} aria-label="厂商得分点阵">
    <h3>厂商得分点阵</h3>
    <p className={styles.note} style={{ color: tokens.muted }}>
      {metric}{scoreSuffix && ` · 单位 ${scoreSuffix.trim()}`} · {sortDirection === "asc" ? "越低越好" : "越高越好"} · {countProviders} 家厂商 · {models.length} 个配置
    </p>
    <p className={styles.note} style={{ color: tokens.muted }}>
      横向位置为配置的原始得分，纵向错开便于辨认相近点。{hasClusters && "大量同分时标出重合数量，可在配置选择器中逐项查看。"}
    </p>
    <div className={styles.scroll} tabIndex={panels.length > 1 ? 0 : undefined} role="region" aria-label="按厂商分组的得分刻度">
      <div className={styles.panels} style={{ gridTemplateColumns: `repeat(${panels.length}, minmax(0, 1fr))`, minWidth: panels.length > 1 ? panels.length * 318 : undefined }}>
        {panels.map((panel, panelIndex) => <div key={panelIndex}>
          <div className={styles.axis} style={{ color: tokens.inkSecondary }}>
            <span>共用分数刻度</span>
            <div className={styles.axisLabels}>
              {range ? <><span>{scoreLabel(low)}</span>
                {midpoint > low && midpoint < high && <span className={styles.midpoint}>{scoreLabel(midpoint)}</span>}
                <span>{scoreLabel(high)}</span></> : <span className={styles.constant}>{scoreLabel(low)}</span>}
            </div>
          </div>
          <ul className={styles.groups}>
            {panel.map(group => {
              const height = Math.max(27, group.lanes * laneSize + 8);
              const count = group.dots.reduce((total, dot) => total + dot.coincident.length, 0);
              return <li className={styles.group} key={group.provider + group.part} data-strip-provider={group.provider}>
                <div className={styles.provider}>
                  <strong><ProviderMark provider={group.provider} size={16} />{group.provider}</strong>
                  <small style={{ color: tokens.muted }}>{group.total} 个配置{count !== group.total && ` · 第 ${group.part + 1} 组显示 ${count} 个`}</small>
                </div>
                <svg className={styles.strip} role="img" aria-label={`${group.provider} 得分点阵 · ${count} 个配置`} viewBox={`0 0 ${plotWidth} ${height}`}>
                  <path d={ticks.map(x => `M${x} 1V${height - 1}`).join("")} fill="none" stroke={tokens.grid} strokeDasharray={tokens.gridDash} />
                  {low < 0 && high > 0 && <line x1={position(0)} x2={position(0)} y1={1} y2={height - 1} stroke={tokens.baseline} />}
                  {group.dots.map(({ model, position, key, x, lane, coincident }) => {
                    const active = coincident.some(item => item.key === chosen.key);
                    const y = (height - (group.lanes - 1) * laneSize) / 2 + lane * laneSize;
                    return <g key={key} data-strip-point={position} data-strip-score={model.score} data-strip-count={coincident.length} onClick={() => setSelectedKey(key)}>
                      <title>{coincident.length > 1 ? `${coincident.length} 个配置 · ${scoreLabel(model.score)}` : `${serviceLabel(model)} · ${model.provider} · ${scoreLabel(model.score)}`}</title>
                      {active && <circle cx={x} cy={y} r={6.1} fill={tokens.surface} stroke={tokens.ink} strokeWidth={1.3} />}
                      <circle data-strip-marker cx={x} cy={y} r={4} fill={model.color} stroke={tokens.inkSecondary} strokeWidth={.8} />
                      {coincident.length > 1 && <text x={x + (x > plotWidth - 38 ? -7 : 7)} y={y + 3.5} textAnchor={x > plotWidth - 38 ? "end" : "start"} fontSize={12} fill={tokens.ink}>×{coincident.length}</text>}
                    </g>;
                  })}
                </svg>
              </li>;
            })}
          </ul>
        </div>)}
      </div>
    </div>
    <label className={styles.inspect} data-export-exclude="true">查看配置
      <select id="studio-provider-distribution-model" value={chosen.key} onChange={event => setSelectedKey(event.target.value)}>
        {observations.map(({ model, key }) => <option key={key} value={key}>{model.provider} · {serviceLabel(model)} · {scoreLabel(model.score)}</option>)}
      </select>
    </label>
    <p id="studio-provider-distribution-selected" aria-live="polite" className={styles.note}>
      当前配置 · <strong>{serviceLabel(chosen.model)}</strong> · {chosen.model.provider} · <strong>{scoreLabel(chosen.model.score)}</strong>
    </p>
  </section>;
}
