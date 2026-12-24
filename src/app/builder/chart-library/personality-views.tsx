import { useChartChoice, useLegendPosition, useStylePreview } from "./chart-preview";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { figureHeaderUnit } from "../../../shared/figure-frame";
import { paints, paintValue, type FigureStyle } from "../../../shared/figure-style";
import { heatMissingInk, nativeHeatInk } from "./chart-surface";
import { figureInk } from "../figure-paint";
import { heatCell, markEdge, markRing, providerPalette } from "./metric-paint";
import { ModelAttributionMark } from "../model-attribution-mark";
import { modelBrand } from "../model-brand";
import { providerMonogram } from "../model-ranking";
import { formatValue, isScoreMeasure, type MetricChartSpec, type MetricRow } from "../../../shared/charts/chart-spec";
import styles from "./personality.module.css";

interface ZPool {
  values: (number | null)[][];
  invalid: string[];
}

interface Tree {
  members: number[];
  left: Tree | null;
  right: Tree | null;
  height: number;
  label: string;
  provider: string;
  detail?:string;
}

interface Trait {
  label: string;
  value: number;
  index: number;
}

interface ScoredRow {
  row: MetricRow;
  index: number;
  score: number;
}

/** Visual disambiguation only. The ordinal comes from the original ordered
 * pool, never the resulting rank/side or a private source/work identifier. */
function personalityIdentityLabels(rows: readonly MetricRow[]) {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.name, (counts.get(row.name) ?? 0) + 1);
  return rows.map((row, index) => (counts.get(row.name) ?? 0) > 1
    ? row.name + " · " + row.group + " · 本作品第 " + (index + 1) + " 条"
    : row.name);
}

interface PersonalityProps {
  style?: FigureStyle;
  spec: MetricChartSpec;
  onWeightsChange?: (weights: number[]) => void;
  weightsDisabled?: boolean;
}

export function standardize(measures: MetricChartSpec["measures"], rows: MetricRow[]): ZPool {
  const invalid: string[] = [];
  const columns = measures.map((measure, column) => {
    const values = rows.flatMap((row) => {
      const value = row.values[column];
      return value === null ? [] : [value];
    });
    if (!values.length) {
      invalid.push(measure.label);
      return rows.map(() => null);
    }
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const sd = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
    if (!sd) {
      invalid.push(measure.label);
      return rows.map(() => null);
    }
    return rows.map((row) => {
      const value = row.values[column];
      return value === null ? null : (value - mean) / sd;
    });
  });
  return { values: rows.map((_, row) => columns.map((column) => column[row])), invalid };
}

function heatColor(value: number): string {
  const tone = value <= 0.5 ? "var(--heat-low)" : "var(--heat-high)";
  return `color-mix(in srgb, ${tone} ${Math.abs(value - 0.5) * 200}%, var(--heat-mid))`;
}

function heatmapRawValue(value: number, format: MetricChartSpec["measures"][number]["format"]): string {
  if (format === "date") return formatValue(value, format);
  if (format === "percent") return `${value}%`;
  return format === "usd" ? `$${value}` : String(value);
}

function heatmapRowDetails(rows: readonly MetricRow[]) {
  const nameCounts = new Map<string, number>();
  const namedOrigins = new Map<string, number>();
  const key = (row: MetricRow) => JSON.stringify([row.name, row.group, row.sourceObservation]);
  for (const row of rows) {
    nameCounts.set(row.name, (nameCounts.get(row.name) ?? 0) + 1);
    const origin = key(row);
    namedOrigins.set(origin, (namedOrigins.get(origin) ?? 0) + 1);
  }
  return rows.map((row, index) => {
    const repeated = (nameCounts.get(row.name) ?? 0) > 1;
    if (row.sourceObservation === undefined && !repeated) return "";
    const fields = [row.group];
    if (row.sourceObservation !== undefined) fields.push("原点 " + row.sourceObservation);
    // A historical row may have no ordinal, or share one with a same-name
    // row in the same group. Use a clearly local display position, not a source ID.
    if (row.sourceObservation === undefined || (namedOrigins.get(key(row)) ?? 0) > 1) {
      fields.push("本作品第 " + (index + 1) + " 条");
    }
    return fields.filter(Boolean).join(" · ");
  });
}

function Heatmap({ spec, style }: PersonalityProps) {
  const position = useLegendPosition("bottom");
  const scale = <div data-frame-role="legend" className={styles.heatLegend}><span>低 0</span><span aria-hidden="true" /><span>0.5</span><span aria-hidden="true" /><span>高 1</span></div>;
  const missingInk = heatMissingInk(style);
  const inkAt = nativeHeatInk(style);
  const rowDetails = heatmapRowDetails(spec.rows);
  const ranges = spec.measures.map((_, index) => {
    const values = spec.rows.flatMap((row) => {
      const value = row.values[index];
      return value === null ? [] : [value];
    });
    return values.length ? [Math.min(...values), Math.max(...values)] : null;
  });
  return (
    <>
      <p className={styles.note}>逐指标对完整输入池做最小—最大归一化：(值 − 最小值) / (最大值 − 最小值)。一列的有效值全相等时记为 0.5；缺测不参与归一化。</p>
      <div className={styles.heatPalette} style={style ? {
        "--heat-low": paintValue(style, "negative"), "--heat-mid": paintValue(style, "neutral"), "--heat-high": paintValue(style, "positive"),
      } as CSSProperties : undefined}>
      {position === "top" && scale}
      <div className={`${styles.scroll} ${styles.heatScroll}`} tabIndex={0} role="region" aria-label="可横向浏览的热力图数值表" data-testid="heatmap-values">
        <table className={styles.heatmap}>
          <thead><tr><th scope="col">模型</th>{spec.measures.map((measure, index) => {
            const unit = figureHeaderUnit(measure.label, measure.unit);
            return <th scope="col" key={index}>{measure.label}{unit && `（${unit}）`}
              <small className={styles.heatMeta}>{isScoreMeasure(measure)
                ? measure.better === "higher" ? "↑ 越高越好" : "↓ 越低越好"
                : "统计信息 · 不计分"}</small>
            </th>;
          })}</tr></thead>
          <tbody>{spec.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              <th scope="row"><span className={styles.modelIdentity}><i style={{ backgroundColor: modelBrand(row).color }} /><ModelAttributionMark model={row} size={18} />
                <span>{row.name}{rowDetails[rowIndex] && <small className={styles.heatMeta}>{rowDetails[rowIndex]}</small>}</span>
              </span></th>
              {spec.measures.map((measure, index) => {
                const value = row.values[index];
                const range = ranges[index];
                if (value === null || !range) return <td key={index} className={styles.missing} style={missingInk ? { color: missingInk } : undefined}>缺测</td>;
                const normalized = range[0] === range[1] ? 0.5 : (value - range[0]) / (range[1] - range[0]);
                const painted = style && (paints(style, "neutral") || paints(style, normalized <= .5 ? "negative" : "positive"));
                // Native scales still use their unrounded CSS mix. A text or
                // paper edit must contrast with the cell, not just the page.
                const cell = style && painted ? heatCell(style, normalized)
                  : { backgroundColor: heatColor(normalized), color: inkAt?.(normalized) ?? "var(--ink)" };
                return (
                  <td key={index} style={cell}>
                    <strong>{normalized.toFixed(2)}</strong>
                    <small style={painted || inkAt ? { color: "inherit" } : undefined}>原值 {heatmapRawValue(value, measure.format)}</small>
                  </td>
                );
              })}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {position === "bottom" && scale}</div>
      <p className={styles.note}>每格上方为归一化值，下方为原值。色阶只表示各列数值从低到高，不表示优劣。</p>
    </>
  );
}

function correlationDistance(a: number[], b: number[]): number | null {
  const am = a.reduce((x, y) => x + y, 0) / a.length;
  const bm = b.reduce((x, y) => x + y, 0) / b.length;
  const numerator = a.reduce((sum, x, index) => sum + (x - am) * (b[index] - bm), 0);
  const denominator = Math.sqrt(a.reduce((sum, x) => sum + (x - am) ** 2, 0) * b.reduce((sum, x) => sum + (x - bm) ** 2, 0));
  return denominator ? Math.max(0, Math.min(2, 1 - numerator / denominator)) : null;
}

function cluster(rows: MetricRow[], values: number[][]): Tree | null {
  const distances = values.map((a) => values.map((b) => correlationDistance(a, b)));
  if (distances.some((row) => row.some((distance) => distance === null))) return null;
  const counts=new Map<string,number>();for(const row of rows)counts.set(row.name,(counts.get(row.name)??0)+1);
  const trees: Tree[] = rows.map((row,index)=>({members:[index],left:null,right:null,height:0,label:row.name,provider:row.provider,
    ...((counts.get(row.name)??0)>1||row.sourceObservation!==undefined?{detail:row.group+" · "+(row.sourceObservation===undefined?"本作品第 "+(index+1)+" 条":"来源记录 "+row.sourceObservation)}:{})}));
  while (trees.length > 1) {
    let best = Infinity;
    let pair: [number, number] = [0, 1];
    for (let i = 0; i < trees.length; i++) {
      for (let j = i + 1; j < trees.length; j++) {
        const between = trees[i].members.flatMap((a) => trees[j].members.map((b) => distances[a][b]));
        const mean = between.reduce<number>((sum, value) => {
          if (value === null) throw new Error("Correlation distance is undefined.");
          return sum + value;
        }, 0) / between.length;
        if (mean < best) { best = mean; pair = [i, j]; }
      }
    }
    const [i, j] = pair;
    const left = trees[i];
    const right = trees[j];
    trees.splice(j, 1);
    trees.splice(i, 1);
    trees.push({ members: [...left.members, ...right.members], left, right, height: best, label: "", provider: "" });
  }
  return trees[0] ?? null;
}

function createTree(spec: MetricChartSpec, pool: ZPool): Tree | null {
  if (spec.measures.length !== 30 || spec.rows.length < 2 || pool.invalid.length) return null;
  const values: number[][] = [];
  for (const row of pool.values) {
    const complete = row.filter((value): value is number => value !== null);
    if (complete.length !== row.length) return null;
    values.push(complete);
  }
  return cluster(spec.rows, values);
}

function TreeGraphic({ tree, style }: { tree: Tree; style?: FigureStyle }) {
  const leaves: Tree[] = [];
  function gather(node: Tree): void {
    if (!node.left || !node.right) { leaves.push(node); return; }
    gather(node.left);
    gather(node.right);
  }
  gather(tree);
  const height = Math.max(160, leaves.length * 34 + 30);
  const width = Math.max(700, ...leaves.map(leaf => 460 + Array.from(leaf.label + (leaf.detail?" · "+leaf.detail:"")).length * 12));
  const max = Math.max(tree.height, 0.01);
  const elements: ReactNode[] = [];
  const branch = style?.accent ?? "#755096";
  const outline = markEdge(style, branch);
  function draw(node: Tree): { x: number; y: number } {
    const x = 390 - node.height / max * 350;
    if (!node.left || !node.right) {
      const y = 20 + leaves.indexOf(node) * 34;
      const brand = modelBrand({ name: node.label, provider: node.provider });
      elements.push(
        <g key={`label-${y}`} data-tree-leaf={node.members[0]}>
          <title>{node.label + " · " + node.provider + (node.detail?" · "+node.detail:"")}</title>
          <rect x={404} y={y - 8} width={3} height={16} fill={brand.color} stroke={markEdge(style, brand.color)} />
          {brand.logo ? <image href={brand.logo} x={412} y={y - 8} width={16} height={16} preserveAspectRatio="xMidYMid meet" /> : <text data-tree-fallback="" x={412} y={y + 4} style={{fontSize:10}} fill={style ? figureInk(style, brand.color) : brand.color}>{providerMonogram(node.provider)}</text>}
          <text data-tree-name="" fill="var(--ink)" x={brand.logo?433:444} y={y + 4}>{node.label}{node.detail?" · "+node.detail:""}</text>
        </g>,
      );
      return { x, y };
    }
    const a = draw(node.left);
    const b = draw(node.right);
    const y = (a.y + b.y) / 2;
    const d = `M ${a.x} ${a.y} H ${x} V ${b.y} H ${b.x}`;
    if (outline) elements.push(<path key={`edge-${node.members.join("-")}`} d={d} fill="none" stroke={outline} strokeWidth={4} aria-hidden />);
    elements.push(<path key={`node-${node.members.join("-")}`} d={d} fill="none" stroke={outline ? "currentColor" : branch} color={outline && branch} strokeWidth="2"><title>{`平均相关距离 ${node.height.toFixed(3)}`}</title></path>);
    return { x, y };
  }
  draw(tree);
  return <div className={styles.scroll}><svg className={styles.tree} style={{ minWidth: width }} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="人格特质层次聚类树">{elements}</svg></div>;
}

function Dendrogram({ spec, style }: PersonalityProps) {
  const pool = useMemo(() => standardize(spec.measures, spec.rows), [spec.measures, spec.rows]);
  const tree = useMemo(() => createTree(spec, pool), [spec, pool]);
  if (!tree) return <p className={styles.empty}>聚类需要至少两个模型、恰好 30 个完整且有变化的特质，每个模型的标准分轮廓也不能为常数。</p>;
  return <><p className={styles.note}>输入池逐特质标准化后，以 30 维轮廓的相关距离（1 − Pearson r）和平均连接聚类。枝长表示距离，并非时间。<span data-export-exclude="true"> 切换输入池会重算树。</span></p><TreeGraphic tree={tree} style={style} /></>;
}

export function weightedScores(rows: MetricRow[], pool: ZPool, weights: number[]): ScoredRow[] {
  const active = weights.map((weight, index) => ({ weight, index })).filter((item) => item.weight !== 0);
  const total = active.reduce((sum, item) => sum + Math.abs(item.weight), 0);
  if (!total) return [];
  return rows.flatMap((row, index) => {
    let score = 0;
    for (const item of active) {
      const value = pool.values[index][item.index];
      if (value === null) return [];
      score += item.weight * value;
    }
    return [{ row, index, score: score / total }];
  });
}

export function eloWinPercent(a: number, b: number) {
  return 100 / (1 + 10 ** ((b - a) / 400));
}

export function percentile(score: number, scores: ScoredRow[]): number {
  if (scores.length === 1) return 50.5;
  const below = scores.filter((item) => item.score < score).length;
  const equal = scores.filter((item) => item.score === score).length;
  const middleIndex = below + (equal - 1) / 2;
  return 1 + 99 * middleIndex / (scores.length - 1);
}

function Ranking({ spec, onWeightsChange, weightsDisabled, style }: PersonalityProps) {
  const sample = useStylePreview();
  const colors = providerPalette(style, spec.rows);
  const pool = useMemo(() => standardize(spec.measures, spec.rows), [spec.measures, spec.rows]);
  const [localWeights, setLocalWeights] = useState(() => spec.weights ?? spec.measures.map(() => 1));
  const weights = spec.weights ?? localWeights;
  function updateWeights(next: number[]): void {
    setLocalWeights(next);
    onWeightsChange?.(next);
  }
  const scores = weightedScores(spec.rows, pool, weights);
  const ordered = [...scores].sort((a, b) => b.score - a.score);
  const identity = personalityIdentityLabels(spec.rows);
  const active = weights.some((weight) => weight !== 0);
  return (
    <>
      <p className={styles.note}>特质 Elo 按完整输入池逐列转换为 z 分数，加权和除以权重绝对值之和。缺测或所选常量列的模型不参与排名。本工具将可计算池的升序中秩线性映射至 1–100：最低 1、最高 100，同分取中秩；仅一个可计算模型为 50.5。</p>
      {!sample && weightsDisabled && <p className={styles.note} id="library-weight-edit-notice" data-export-exclude="true">应用或取消编辑后可调整预览权重。</p>}
      {!sample && <>
      <div data-frame-control="true" className={styles.buttons}>
        <button id="personality-weights-all" disabled={weightsDisabled} type="button" onClick={() => updateWeights(spec.measures.map(() => 1))}>全部设为 1</button>
        <button id="personality-weights-reset" disabled={weightsDisabled} type="button" onClick={() => updateWeights(spec.measures.map(() => 0))}>全部归零</button>
      </div>
      <div className={styles.weights}>
        {spec.measures.map((measure, index) => (
          <label key={index} htmlFor={`personality-weight-${index}`}>
            {measure.label}
            <select id={`personality-weight-${index}`} disabled={weightsDisabled} value={weights[index]} onChange={(event) => updateWeights(weights.map((weight, i) => i === index ? Number(event.target.value) : weight))}>
              {[-2, -1, 0, 1, 2].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
        ))}
      </div>
      </>}
      {!active ? <p className={styles.empty}>请至少设置一个非零权重。</p> : !ordered.length ? <p className={styles.empty}>没有完整数据可用于计算；所选特质也必须在输入池中有变化。</p> : (
        <>
          <p className={styles.note}>纳入 {scores.length} / {spec.rows.length} 个模型</p>
          <ol className={styles.ranking}>
            {ordered.map(({ row, score, index }) => {
              const rank = percentile(score, scores);
              const fill = colors?.get(row.provider) ?? modelBrand(row).color;
              return <li key={index}><span className={styles.modelIdentity}><ModelAttributionMark model={row} size={18} />{identity[index]}</span><span className={styles.track}><span style={{ width: `${rank}%`, backgroundColor: fill, boxShadow: rank ? markRing(style, fill) : undefined }} /></span><strong>{rank.toFixed(1)} 百分位</strong><small>加权 z {score.toFixed(2)}</small></li>;
            })}
          </ol>
        </>
      )}
    </>
  );
}

function TraitList({ title, items, style }: { title: string; items: Trait[]; style?: FigureStyle }) {
  return <section><h3 style={style && { borderInlineStart: `4px solid ${style.accent}`, paddingInlineStart: 8 }}>{title}</h3>{items.length ? items.map((item) => <div key={item.index} className={styles.fingerprint} style={style && { borderColor: style.grid }}><span>{item.label}</span><strong>{item.value > 0 ? "+" : ""}{item.value.toFixed(2)} σ</strong></div>) : <p className={styles.note}>无符合方向的特质。</p>}</section>;
}

function Fingerprint({ spec, style }: PersonalityProps) {
  const sample = useStylePreview();
  const [selected, setSelected] = useChartChoice("fingerprint", 0);
  const identity = personalityIdentityLabels(spec.rows);
  const pool = useMemo(() => standardize(spec.measures, spec.rows), [spec.measures, spec.rows]);
  const ranked = spec.measures.flatMap((measure, index) => {
    const value = pool.values[selected]?.[index];
    return value === null || value === undefined ? [] : [{ label: measure.label, value, index }];
  }).sort((a, b) => b.value - a.value);
  const top = ranked.filter((item) => item.value > 0).slice(0, 5);
  const bottom = ranked.filter((item) => item.value < 0).reverse().slice(0, 5);
  return (
    <>
      <p className={styles.note}>相对完整输入池的特质均值和总体标准差，展示正向最高和负向最低各至多五项；正负只表示相对均值的方向。</p>
      {!sample && <label data-frame-control="true" className={styles.select} htmlFor="personality-fingerprint-model">模型 <select id="personality-fingerprint-model" value={selected} onChange={(event) => setSelected(Number(event.target.value))}>{identity.map((label, index) => <option key={index} value={index}>{label}</option>)}</select></label>}
      <p className={styles.modelIdentity} style={{ borderInlineStart: "4px solid " + modelBrand(spec.rows[selected]).color, paddingInlineStart: 8 }}><ModelAttributionMark model={spec.rows[selected]} size={20} />{identity[selected]}</p>
      <div className={styles.fingerprints}><TraitList style={style} title="高于均值" items={top} /><TraitList style={style} title="低于均值" items={bottom} /></div>
      {pool.invalid.length > 0 && <p className={styles.note}>缺测或无方差的特质无法标准化：{pool.invalid.join("、")}</p>}
    </>
  );
}

function TraitElo({ spec, style }: PersonalityProps) {
  const sample = useStylePreview();
  const [first, setFirst] = useChartChoice("first", 0);
  const [second, setSecond] = useChartChoice("second", 1);
  if (spec.rows.length < 2) return <p className={styles.empty}>配对比较需要至少两个模型。</p>;
  const identity = personalityIdentityLabels(spec.rows);
  const sameName = spec.rows[first].name === spec.rows[second].name;
  const leftLabel = sameName ? "A · " + spec.rows[first].name : spec.rows[first].name;
  const rightLabel = sameName ? "B · " + spec.rows[second].name : spec.rows[second].name;
  const colors = providerPalette(style, spec.rows);
  const fill = (index: number) => colors?.get(spec.rows[index].provider) ?? modelBrand(spec.rows[index]).color;
  function chooseFirst(value: number): void {
    if (value === second) setSecond(first);
    setFirst(value);
  }
  function chooseSecond(value: number): void {
    if (value === first) setFirst(second);
    setSecond(value);
  }
  return (
    <>
      <p className={styles.note}>各特质的预测胜率 = 1 / (1 + 10^((对手 Elo − 本方 Elo) / 400))。50% 表示双方相当；这不是全池百分位，也不能将各特质胜率相加。</p>
      {!sample && <div data-frame-control="true" className={styles.buttons}>
        <label htmlFor="personality-elo-first">模型 A <select id="personality-elo-first" value={first} onChange={(event) => chooseFirst(Number(event.target.value))}>{identity.map((label, index) => <option key={index} value={index}>{label}</option>)}</select></label>
        <label htmlFor="personality-elo-second">模型 B <select id="personality-elo-second" value={second} onChange={(event) => chooseSecond(Number(event.target.value))}>{identity.map((label, index) => <option key={index} value={index}>{label}</option>)}</select></label>
      </div>}
      <div className={styles.pairModels}>
        <span className={styles.modelIdentity}><ModelAttributionMark model={spec.rows[first]} size={20} />{identity[first]}</span>
        <span className={styles.modelIdentity}><ModelAttributionMark model={spec.rows[second]} size={20} />{identity[second]}</span>
      </div>
      {spec.rows[first].provider === spec.rows[second].provider && <p className={styles.note}>同一厂商：{identity[Math.min(first, second)]} 使用斜纹，{identity[Math.max(first, second)]} 使用点纹，交换左右位置时纹理随模型保持。</p>}
      <div className={styles.pairs}>
        {spec.measures.map((measure, index) => {
          const a = spec.rows[first].values[index];
          const b = spec.rows[second].values[index];
          if (a === null || b === null) return <div key={index}>{measure.label}：缺测</div>;
          const p = eloWinPercent(a, b);
          const sameProvider = spec.rows[first].provider === spec.rows[second].provider;
          const distinguish = sameProvider || Boolean(colors && fill(first) === fill(second));
          const stripe = "repeating-linear-gradient(135deg, transparent 0 4px, #ffffff99 4px 6px)";
          const dots = "radial-gradient(#ffffffbb 1px, transparent 1.5px)";
          const leftPattern = distinguish ? (first < second ? stripe : dots) : "none";
          const rightPattern = distinguish ? (second < first ? stripe : dots) : "none";
          return (
            <div key={index}>
              <div className={styles.pairLabel}><span>{leftLabel} {p.toFixed(1)}%</span><strong>{measure.label}</strong><span>{(100 - p).toFixed(1)}% {rightLabel}</span></div>
              <div className={styles.pairTrack}>
                <span style={{ width: `${p}%`, backgroundColor: fill(first), boxShadow: markRing(style, fill(first)), backgroundImage: leftPattern, backgroundSize: distinguish && first > second ? "6px 6px" : undefined }} />
                <span style={{ width: `${100 - p}%`, backgroundColor: fill(second), boxShadow: markRing(style, fill(second)), backgroundImage: rightPattern, backgroundSize: distinguish && second > first ? "6px 6px" : undefined }} />
                <i />
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

export function PersonalityView({ spec, onWeightsChange, weightsDisabled, style }: PersonalityProps) {
  switch (spec.kind) {
    case "heatmap": return <Heatmap spec={spec} style={style} />;
    case "personality-tree": return <Dendrogram spec={spec} style={style} />;
    case "personality-ranking": return <Ranking spec={spec} style={style} onWeightsChange={onWeightsChange} weightsDisabled={weightsDisabled} />;
    case "fingerprint": return <Fingerprint spec={spec} style={style} />;
    case "trait-elo": return <TraitElo spec={spec} style={style} />;
    default: return <p className={styles.empty}>不支持的人格图类型。</p>;
  }
}

