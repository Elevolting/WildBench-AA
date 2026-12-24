import type { CombinationRankingPublication } from "../../shared/participant-ranking-publication";
import type { CombinationMatrixPublication } from "../../shared/public-combination-matrix";
import type { PublicationSnapshot } from "../../shared/matrix-publication-snapshot";
import { compositionJoin, compositionModeLabel, publicCompositionCaption, type PublicComposition } from "../../shared/public-participant";
import { participantSettingView } from "../../shared/astra-standard-identity";
import type { PublicMeasurement } from "../../shared/matrix-public-sources";
import { rankedPublicationRows } from "../../shared/ranking-publication-snapshot";
import { checkPublicationScope, unsafePublicationText } from "../../shared/publication-scope";
import { csvCell } from "../../shared/matrix-publication-package";
import { safeComposition, safeLabel } from "./boards";
import { type Session, type Pin } from "./access";
import { fail } from "./diagnostics";
import { slice } from "./protocol";

type Frozen = CombinationRankingPublication | CombinationMatrixPublication | PublicationSnapshot;

export interface Edition {
  id: string;
  version: number;
  digest: string;
  publishedAt: string;
  snapshot: Frozen;
}

export function edition(session: Session, { id, version }: Pin): Edition {
  const { store } = session, { kind } = session.work(id);
  if (kind !== "ranking" && kind !== "matrix") fail("NO_BOARD", "请选择已发布的单榜或矩阵。");
  const record = (kind === "ranking" ? store.combinationRankingPublication(id, version)
    : store.combinationMatrixPublication(id, version)) ?? store.publication(id, version, kind);
  if (!record) fail("NOT_PUBLISHED", "这个修订没有已确认的发布快照，请从版本列表选择已发布版本。");
  const { snapshot } = record;
  if (snapshot.schema === 5 || snapshot.schema === 6) {
    const labels = [snapshot.title, ...snapshot.rows.flatMap(row => [row.name, row.provider]),
      ...(snapshot.schema === 5 ? [snapshot.metric.label] : snapshot.columns.flatMap(c => [c.label, c.unit, c.displayUnit]))];
    if (labels.some(s => s && unsafePublicationText(s)) || snapshot.rows.some(row => row.composition && !safeComposition(row.composition))) {
      fail("PRIVATE_TEXT", "快照包含私有字段，请在工作台核对原始文字。");
    }
  } else checkPublicationScope(snapshot, "json");
  return record;
}

export interface PublishedCell {
  state: "registered" | "missing" | "not-entered";
  value: number | null;
  rank: number | null;
}

export interface PublishedEntrant {
  id: string;
  name: string;
  provider: string;
  composition: PublicComposition | null;
  variant: number | null;
  status: string;
  cells: PublishedCell[];
  weightedScore?: number;
}

export interface PublishedMeasure {
  id: string;
  label: string;
  better: "higher" | "lower";
  unit: string | null;
  role: "score" | "uncertainty" | "sample-count";
  format: "number" | "percent" | "usd" | "date";
  weight: number;
}

export interface Board {
  schema: Frozen["schema"];
  displayOrder: "manual" | "score" | "matrix";
  title: string;
  columns: PublishedMeasure[];
  rows: PublishedEntrant[];
  citations: PublicMeasurement[];
}

/** Consume only the confirmed public projection, never supplement it from a newer draft. */
export function publishedData(snapshot: Frozen): Board {
  const { schema, title, citations } = snapshot;
  const displayOrder: Board["displayOrder"] = snapshot.kind === "ranking" ? snapshot.displayOrder : "matrix";
  const base = { schema, title: safeLabel(title), citations: citations ?? [], displayOrder };
  if (snapshot.schema === 5) {
    const { metric } = snapshot;
    return { ...base, columns: [{ id: metric.id, label: metric.label, better: metric.better,
      unit: metric.displaySuffix, role: "score", weight: 1, format: "number" }],
      rows: snapshot.rows.map(({ value, rank, ...row }) => ({ ...row, cells: [{ state: "registered", value, rank }] })) };
  }
  if (snapshot.schema === 6) {
    return { ...base, columns: snapshot.columns, rows: snapshot.rows.map(row => ({ ...row, status: "author-value" })) };
  }
  const ranking = snapshot.schema === 3 ? rankedPublicationRows(snapshot) : null;
  return { ...base, columns: snapshot.columns.map(({ id, label, unit, better, role, format, weight }) =>
    ({ id, label: safeLabel(label), unit, better, role, format, weight })),
    rows: snapshot.rows.map((row, i) => ({ id: row.id, name: safeLabel(row.name), provider: safeLabel(row.provider),
      composition: null, variant: null, status: "published", weightedScore: row.weightedScore,
      cells: row.values.map((value, j) => ({ state: !row.participants[j] ? "not-entered" : value === null ? "missing" : "registered",
        value: row.participants[j] ? value : null, rank: ranking?.[i].rank ?? null })) })) };
}

export function publicationPage(session: Session, args: Pin & { limit?: number; offset?: number }) {
  const { id, version, digest, publishedAt, snapshot } = edition(session, args);
  const { schema, title, columns, rows, citations, displayOrder } = publishedData(snapshot);
  const selected = slice(rows, args);
  const visible = new Set(selected.items.map(row => row.id));
  return { id, version, digest, publishedAt, schema, title, columns, displayOrder, ...selected,
    citations: citations.filter(c => visible.has(c.rowId)) };
}

export function verifiedEdition(session: Session, args: Pin & { digest: string }) {
  const record = edition(session, args);
  if (record.digest !== args.digest) fail("SNAPSHOT_CONFLICT", "发布摘要不匹配，请重新打开指定版本的发布快照。");
  return { record, board: publishedData(record.snapshot) };
}

export function publicLabel(row: PublishedEntrant) {
  const p = row.composition;
  if (!p) return row.name;
  const member = p.members.map(m => {
    const { caption, notice } = participantSettingView(m, "档位");
    const effort = notice ? caption : m.effort && !m.name.toLowerCase().includes("(" + m.effort.toLowerCase() + ")") ? m.effort : null;
    const version = m.version && !m.name.endsWith(" " + m.version) ? m.version : null;
    return [[m.name, version].filter(Boolean).join(" "), effort, m.serviceTier, m.role].filter(Boolean).join(" · ");
  });
  const label = member.join(compositionJoin[p.mode]);
  return label + (row.variant === null ? "" : " #" + row.variant);
}

/** Long form keeps each measurement next to its own denominator and citation. */
export function publicationCsv(board: Board, version: number) {
  const head = ["版本", "行标识", "对象", "厂商", "参评配置", "协作", "列标识", "指标", "方向", "单位", "已测", "参评",
    "状态", "原值", "名次", "数据集", "数据集版本", "出处", "手改"];
  const counts = board.columns.map((_, j) => ({
    entered: board.rows.filter(r => r.cells[j].state !== "not-entered").length,
    measured: board.rows.filter(r => r.cells[j].state === "registered").length,
  }));
  const citations = new Map(board.citations.map(c => [JSON.stringify([c.rowId, c.columnId]), c]));
  const lines = board.rows.flatMap(r => board.columns.map((c, j) => {
    const cell = r.cells[j], source = citations.get(JSON.stringify([r.id, c.id]));
    return [version, r.id, r.name, r.provider, r.composition ? publicCompositionCaption(r.composition, r.name) : r.name,
      r.composition ? compositionModeLabel[r.composition.mode] : null, c.id, c.label,
      c.better === "higher" ? "越高越好" : "越低越好", c.unit, counts[j].measured, counts[j].entered,
      cell.state === "registered" ? "已测" : cell.state === "missing" ? "缺测" : "未参评", cell.value, cell.rank,
      source?.dataset ?? null, source?.datasetVersion ?? null, source?.sourceUrl ?? null,
      source ? (source.handEdited ? "是" : "否") : r.status === "edited-value" ? "是" : null];
  }));
  return "\uFEFF" + [head, ...lines].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function versions(session: Session, args: { id: string; limit?: number; offset?: number }) {
  const { id, kind, version: head } = session.work(args.id), { store } = session;
  const offset = args.offset ?? 0, count = Math.max(0, Math.min(args.limit ?? 20, head - offset));
  const ordinary = new Set(kind === "matrix" || kind === "ranking" ? store.publications(id, kind)?.versions : []);
  const confirmed = kind === "matrix" ? store.combinationMatrixPublications(id) :
    kind === "ranking" ? store.combinationRankingPublications(id) : kind === "chart" ? store.nativeChartPublications(id) : null;
  const publications = new Map(confirmed?.publications.map(entry => [entry.version, entry]));
  const items = Array.from({ length: count }, (_, i) => {
    const version = head - offset - i;
    const record = publications.get(version);
    return { version, published: ordinary.has(version) || !!record, digest: record?.digest, publishedAt: record?.publishedAt };
  });
  return { id, kind, head, offset, total: head, nextOffset: offset + count < head ? offset + count : null, items };
}
