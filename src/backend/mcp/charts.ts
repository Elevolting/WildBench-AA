import { createHash } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { defaultChartAppearance, serializeChartDocument, type ChartDocument } from "../../shared/charts/chart-document";
import type { MetricChartSpec, HistogramChartSpec, ChartMeasure, ChartInfo } from "../../shared/charts/chart-spec";
import { histogramCounts } from "../../shared/charts/histogram";
import { figureLimits, figurePresets, readFigureStyle, withFigureFrame } from "../../shared/figure-style";
import { framePresets, figureTablePreset, figureAspectInkRange } from "../../shared/figure-frame";
import { compositionModeLabel } from "../../shared/public-participant";
import { unsafePublicationText } from "../../shared/publication-scope";
import { normalizeDocument } from "../../shared/work-items";
import { defaultMatrixAppearance, serializeMatrixFile } from "../../shared/matrix-document";
import { defaultMatrixPresentation } from "../../shared/matrix-presentation";
import { nativeDisplayFormat } from "../../shared/charts/native-unit-display";
import { pin, workId, type Session, type Pin } from "./access";
import { fail } from "./diagnostics";
import { change, checked, read, readOnly } from "./protocol";
import { matrixBody, rankingBody } from "./boards";
import { declarations, gain } from "./analysis";
import type { Offer } from "./approval";
import { publicLabel, verifiedEdition, type Board, type PublishedEntrant, type PublishedMeasure } from "./publications";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const publishedPin = { ...pin, digest: z.string().regex(/^[a-f0-9]{64}$/) };
const appearance = z.strictObject({
  preset: z.enum(["classic", "soft", "contrast", "accessible"]), frame: z.enum(["aa", "compact", "report", "poster"]),
  theme: z.enum(["aa", "dark"]), palette: z.array(hex).min(1).max(24).optional(),
  background: hex.optional(), text: hex.optional(), grid: hex.optional(), accent: hex.optional(),
  distribution: hex.optional(), font: z.enum(["aa", "editorial", "sans"]).optional(), fontSize: z.int().min(10).max(32).optional(),
  inkWidth: z.int().min(figureAspectInkRange[0]).max(figureAspectInkRange[1]).optional(),
  barWidth: z.int().min(figureLimits.barWidth[0]).max(figureLimits.barWidth[1]).optional(),
});
const chartOptions = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("ranking"), columnId: workId }),
  z.strictObject({ kind: z.literal("matrix"), columnIds: z.array(workId).min(1).max(64) }),
  z.strictObject({ kind: z.literal("distribution"), columnId: workId, edges: z.array(z.number()).min(2).max(65) }),
  z.strictObject({ kind: z.literal("gain"), columnId: workId, baseline: workId, combination: workId, declarations }),
]);
const chartInput = z.strictObject({ ...publishedPin, title: z.string().trim().min(1).max(100),
  style: appearance, chart: chartOptions });
type ChartRequest = z.infer<typeof chartInput>;
type GainRequest = Extract<ChartRequest["chart"], { kind: "gain" }>;
const names = { ranking: "组合榜", matrix: "对照矩阵", distribution: "直方图", gain: "增益对照图" };

export function chartProof(pin: Pin & { digest: string }, document: string) {
  return createHash("sha256").update(JSON.stringify([pin.library, pin.id, pin.version, pin.digest, document])).digest("hex");
}

function paper(args: ChartRequest) {
  const { preset, frame, theme, inkWidth, ...overrides } = args.style;
  const base = figurePresets.find(p => p.id === preset);
  const layout = framePresets.find(p => p.id === frame);
  if (!base || !layout) fail("STYLE", "请选择本版可用的配色与外框。");
  const dark = theme === "dark" ? { background: "#141418", text: "#f4f4f6", grid: "#42424c", accent: "#c4b5fd",
    positive: "#6ee7b7", neutral: "#a1a1aa", negative: "#fda4af", distribution: "#a78bfa" } : {};
  const style = readFigureStyle({ ...base.style, ...dark, ...overrides });
  const frameSettings = { ...layout.frame, aspectInkWidth: inkWidth ?? (frame === "poster" || frame === "compact" ? 680 : 960),
    ...(layout.frame.ratio === "auto" && { trimExtraPaper: true as const }),
    ...(args.chart.kind === "matrix" && { table: figureTablePreset(frame === "compact" ? "compact" : "aa") }) };
  return { ...defaultChartAppearance, theme, figureStyle: withFigureFrame(style, frameSettings) };
}

function measure(c: PublishedMeasure): ChartMeasure {
  if (c.role !== "score") fail("NOT_SCORE", "请选择得分指标，样本数和不确定度不能当作得分。");
  const format = !c.unit && (c.format === "usd" || c.format === "percent") ? "number" :
    nativeDisplayFormat({ format: c.format, unit: c.unit ?? undefined });
  return { label: c.label, format, better: c.better, reversed: false, scale: "linear",
    ...(c.unit && { unit: c.unit.trim() }) };
}

function column(board: Board, id: string) {
  const index = board.columns.findIndex(c => c.id === id);
  if (index < 0) fail("NO_COLUMN", "请从指定发布快照选择公开的列 ID。");
  const axis = measure(board.columns[index]);
  const entered = board.rows.filter(row => row.cells[index].state !== "not-entered");
  const count = entered.filter(row => row.cells[index].value !== null).length;
  const direction = axis.better === "higher" ? "越高越好" : "越低越好";
  const unit = axis.unit && !axis.label.includes(axis.unit) ? "（" + axis.unit + "）" : "";
  return { axis, index, entered, count, label: axis.label + unit + " " + direction + " · 已测 " + count + "/" + entered.length };
}

function rowName(row: PublishedEntrant) {
  const label = publicLabel(row);
  if (label.length > 120) fail("LABEL_LIMIT", "成员和角色合计超过 120 字，请先在原作缩短公开标签，再发布。");
  return { name: label, provider: row.provider };
}

function info(board: Board, args: ChartRequest, description: string, columns: string[]): ChartInfo {
  const refs = board.citations.filter(c => columns.includes(c.columnId));
  const urls = [...new Set(refs.map(c => c.sourceUrl))];
  const sources = [...new Set(refs.map(c => c.dataset + " " + c.datasetVersion))];
  const title = "发布快照 v" + args.version + " · " + args.digest.slice(0, 12);
  const source = sources.length ? title + " · " + sources.join("、") : title + " · 作者登记";
  if (description.length > 380) fail("DESCRIPTION_LIMIT", "指标说明超过图卡上限，请减少所选列数。");
  return { title: args.title, description, source: source.length <= 200 ? source : title + " · " + sources.length + " 份出处见数据表",
    referenceUrl: urls.length === 1 ? urls[0] : "#" };
}

/** Public pN/cN keys refer to positions in this exact source revision, never the current head. */
function gainSpec(session: Session, args: ChartRequest, board: Board, plan: GainRequest): MetricChartSpec {
  if (board.schema !== 5 && board.schema !== 6) fail("NO_GAIN", "请选择已公开单项和组合原值的快照。");
  const lookup = (id: string) => board.rows.find(r => r.id === id) ?? fail("NO_ROW", "所选行不在本次发布名单。");
  const a = lookup(plan.baseline), b = lookup(plan.combination);
  const { index, axis } = column(board, plan.columnId);
  const source = session.revision(args);
  const matrix = board.schema === 6 ? matrixBody(source, args.library) : null;
  const rowIds = matrix ? matrix.rowIds : rankingBody(source).dataset.models.map(r => r.rowId);
  const left = rowIds[Number(a.id.slice(1)) - 1], right = rowIds[Number(b.id.slice(1)) - 1];
  const columnId = matrix ? matrix.columnIds[Number(plan.columnId.slice(1)) - 1] : "score";
  if (!left || !right || !columnId) fail("NO_GAIN", "无法核对本次发布的行列映射。");
  const outcome = gain(session, { ...args, columnId, left, right, declarations: plan.declarations });
  if (outcome.kind === "blocked") fail("GAIN_BLOCKED", outcome.message ?? "测量口径不一致。");
  if (outcome.baseline !== a.cells[index].value || outcome.combination !== b.cells[index].value) {
    fail("GAIN_BINDING", "增益两端与已发布原值不一致。");
  }
  const label = "发布时组合减单项 " + (outcome.delta > 0 ? "+" : "") + outcome.delta + " " + outcome.unit +
    " · 作者声明同口径 · " + (outcome.better === "higher" ? "越高越好" : "越低越好");
  return { ...info(board, args, label, [plan.columnId]), kind: "baseline",
    measures: [{ ...axis, unit: plan.declarations.baseline.assay.unit }],
    reference: { label: "单项基线", value: outcome.baseline },
    rows: [a, b].map((row, i) => ({ ...rowName(row), group: i === 0 ? "单项" : "组合", values: [row.cells[index].value] })) };
}

function chartSpec(session: Session, args: ChartRequest, board: Board): MetricChartSpec | HistogramChartSpec {
  const plan = args.chart;
  if (plan.kind === "gain") return gainSpec(session, args, board, plan);
  if (plan.kind === "matrix") {
    if (board.rows.length > 200) fail("MATRIX_LIMIT", "对照矩阵最多保留 200 行，请先缩小发布名单。");
    if (new Set(plan.columnIds).size !== plan.columnIds.length) fail("DUPLICATE_COLUMN", "对照矩阵中每列只能出现一次。");
    const cols = plan.columnIds.map(id => column(board, id));
    const description = cols.map(c => c.label).join("　");
    return { ...info(board, args, description, plan.columnIds), kind: "matrix", measures: cols.map(c => c.axis),
      rows: board.rows.map(row => ({ ...rowName(row), group: row.composition ? compositionModeLabel[row.composition.mode] : "原值",
        values: cols.map(c => row.cells[c.index].value) })) };
  }
  const { index, axis, entered, count, label } = column(board, plan.columnId);
  if (!count) fail("NO_MEASUREMENTS", "本列没有可绘制的实际数值。");
  const summary = label + " · 未参评 " + (board.rows.length - entered.length) + " · 缺测 " + (entered.length - count);
  const header = info(board, args, summary, [plan.columnId]);
  if (plan.kind === "distribution") {
    if (axis.format === "date") fail("HISTOGRAM_AXIS", "直方图需要数值指标，请选择非日期列。");
    const edges = plan.edges;
    const rows = entered.map((row, i) => ({ ...rowName(row), id: "bin-row-" + (i + 1), value: row.cells[index].value }));
    let scope: ReturnType<typeof histogramCounts>;
    try { scope = histogramCounts(edges, rows.map(row => row.value)); }
    catch (error) {
      if (error instanceof TypeError || error instanceof RangeError) fail("HISTOGRAM_EDGES", error.message);
      throw error;
    }
    return { ...header, description: summary + " · 分箱外 " + (scope.below + scope.above),
      kind: "histogram", measure: axis, edges, rows };
  }
  const rows = entered.map(row => ({ ...rowName(row), group: row.provider, values: [row.cells[index].value] }));
  if (rows.length > 200) fail("CHART_LIMIT", "当前柱图最多支持 200 行。请先在工作台筛选并冻结发布名单。");
  if (board.displayOrder === "manual") {
    return { ...header, kind: "baseline", reference: { label: "按发布顺序排列，零基线", value: 0 }, measures: [axis], rows };
  }
  return { ...header, kind: "column", measures: [axis], rows: rows.map((row, i) => ({ ...row, galleryRowId: "bar-" + (i + 1) })) };
}

/** Studio owns editable rosters. A gallery heatmap cannot distinguish absence from a missing value. */
function editable(args: ChartRequest, board: Board, spec: MetricChartSpec | HistogramChartSpec) {
  const appearance = paper(args);
  if (spec.kind === "matrix" && args.chart.kind === "matrix") {
    const { columnIds } = args.chart;
    const cols = columnIds.map(id => board.columns.findIndex(c => c.id === id));
    const participation = Object.fromEntries(cols.map((col, i) => [i,
      board.rows.flatMap((row, r) => row.cells[col].state === "not-entered" ? [] : [r])]));
    const citations = board.citations.filter(c => columnIds.includes(c.columnId));
    const matrix = serializeMatrixFile({ spec, presetId: "custom-saved", rowIds: board.rows.map(row => row.id), columnIds,
      weights: cols.map(i => board.columns[i].weight), sortByWeighted: false, completeOnly: false,
      appearance: { ...defaultMatrixAppearance, participation },
      presentation: { ...defaultMatrixPresentation("table"), theme: appearance.theme, figureStyle: appearance.figureStyle,
        showObservationMetadata: true, showAverage: false, footerMode: "show" },
      ...(citations.length && { publicMeasurements: citations }), artwork: { logos: [], entries: [] } });
    return { kind: "matrix" as const, document: normalizeDocument("matrix", matrix) };
  }
  const draft: ChartDocument = { spec, appearance };
  return { kind: "chart" as const, document: normalizeDocument("chart", serializeChartDocument(draft)) };
}

export function registerCharts(server: McpServer, session: Session, offer: Offer) {
  server.registerTool("chart_presets", {
    description: "列出工作台配色、外框与可制图类型。", inputSchema: z.strictObject({}), annotations: readOnly,
  }, () => read(session, session.library, () => ({ kinds: names,
    presets: figurePresets.map(p => ({ id: p.id, name: p.name, palette: p.style.palette })),
    frames: framePresets.map(f => ({ id: f.id, name: f.name, ratio: f.frame.ratio })) })));
  server.registerTool("preview_chart", {
    description: "从已确认的发布快照生成独立可编辑图表预览。仅接受公开行列 ID，不补入其他稿的测量。确认后保存新图，不会发布。",
    inputSchema: chartInput, annotations: change,
  }, args => checked(session, args.library, () => {
    if (!session.create.has(args.id)) fail("NOT_AUTHORIZED", "未授权从此作品创建图表。");
    if (unsafePublicationText(args.title)) fail("TITLE", "图表标题请使用不含链接、路径或凭据的文字。");
    const { board } = verifiedEdition(session, args);
    const spec = chartSpec(session, args, board);
    const { kind, document } = editable(args, board, spec);
    const { id, library, version, digest } = args;
    return offer({ source: { library, id, version }, action: "chart", chartProof: chartProof(args, document),
      summary: "按发布快照 " + digest.slice(0, 12) + " 新建" + names[args.chart.kind] + " " + JSON.stringify(spec.title) + "，共 " + spec.rows.length +
        " 行。配色 " + args.style.preset + "，外框 " + args.style.frame + "。原作品不变。",
      effect: { title: spec.title, description: spec.description, source: spec.source, kind: args.chart.kind,
        digest, rows: spec.rows.length, style: args.style, creates: 1, workKind: kind },
      write: (store, operationId, targetId) => {
        verifiedEdition(session, args);
        return store.save({ id: targetId, operationId, baseVersion: 0,
          body: { id: targetId, kind, document } }, undefined, undefined, library).snapshot;
      } });
  }));
}
