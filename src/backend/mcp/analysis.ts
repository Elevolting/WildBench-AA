import { createHash } from "node:crypto";
import { z } from "zod";
import { compareWorkRevisions } from "../../shared/work-comparison";
import { benchmarkParticipantKey } from "../../shared/benchmark-participant";
import { gainWorkSource } from "../../shared/participant-gain-work-source";
import { gainOptionsByHashes } from "../../shared/participant-gain-source";
import { currentGainWork } from "../../shared/participant-gain-work";
import { gainBetween, gainProblemText, type GainOption, type GainClaim } from "../../shared/participant-gain";
import { pin, target, version, workId, type Session } from "./access";
import { fail } from "./diagnostics";
import { matrix, matrixBody, ranking, rowId, safeLabel } from "./boards";
import { page, slice } from "./protocol";

export const revisionsQuery = z.strictObject({ ...target, from: version, to: version, ...page });
export function compareVersions(session: Session, args: z.infer<typeof revisionsQuery>) {
  const { id, library, from, to } = args;
  const { version: head, kind } = session.work(id);
  if (kind !== "matrix" && kind !== "ranking") fail("NO_BOARD", "只能比较单榜和矩阵版本。");
  if (from > head || to > head) fail("VERSION_NOT_FOUND", "当前仅保存到 v" + head + "，请用 list_versions 核对要比较的两个版本。");
  const pair = session.store.revisionPair(id, kind, head, from, to);
  if (!pair) fail("WORK_NOT_FOUND", "无法读取两个指定版本。");
  if (kind === "matrix") {
    matrixBody(pair.from, library);
    matrixBody(pair.to, library);
  }
  const diff = compareWorkRevisions({ id, library, head, kind }, pair);
  const changes = diff.rows.filter(row => row.changes.length && (!row.from?.hidden && row.from || !row.to?.hidden && row.to));
  const selected = slice(changes, args);
  return { id, head, from, to, columns: diff.columns.filter(c => c.changes.length).map(c => ({ id: c.id, changes: c.changes })),
    ...selected, items: selected.items.map(({ id, from, to, changes }) => ({
      rowId: id, changes, previous: from && !from.hidden ? from.position : null, current: to && !to.hidden ? to.position : null,
    })) };
}

export const pairQuery = z.strictObject({ ...pin, left: rowId, right: rowId, columnId: workId });
export function compareRows(session: Session, args: z.infer<typeof pairQuery>) {
  const { id, version, left, right, columnId } = args;
  if (left === right) fail("SAME_ROW", "请选择不同的两行。");
  const { kind } = session.work(id);
  const missing = () => fail("ROW_NOT_FOUND", "指定行未进入这版的可见名单，请重新选行。");
  if (kind === "ranking") {
    if (columnId !== "score") fail("NO_COLUMN", "单榜只按 score 比较。");
    const board = ranking(session, { ...args, limit: 500 });
    const a = board.items.find(r => r.rowId === left) ?? missing();
    const b = board.items.find(r => r.rowId === right) ?? missing();
    const context = (r: typeof a) => {
      const e = r.reading.evaluation;
      return e && JSON.stringify([e.dataset, e.version, e.task, e.sampleCount]);
    };
    const reason = a.reading.state === "identity-unmatched" || b.reading.state === "identity-unmatched" ? "参评配置与原测不同"
      : context(a) !== context(b) ? "两行评测口径不同或缺失" : null;
    return { id, version, columnId, metric: board.metric, better: board.better, left: a, right: b,
      rightMinusLeft: reason ? null : b.score - a.score, reason, basis: "displayed-values" };
  }
  const board = matrix(session, { ...args, limit: 500 });
  const [column] = board.columns;
  const side = (key: string) => {
    const item = board.items.find(row => row.rowId === key) ?? missing();
    return { rowId: item.rowId, name: item.name, composition: item.composition, ...item.cells[0] };
  };
  const a = side(left), b = side(right);
  const context = (r: typeof a) => r.citation && JSON.stringify([r.citation.dataset, r.citation.datasetVersion]);
  const reason = a.state === "not-entered" || b.state === "not-entered" ? "未参评" :
    a.value === null || b.value === null ? "缺测" : context(a) !== context(b) ? "两行评测口径不同或缺失" : null;
  return { id, version, column, left: a, right: b, reason, basis: "displayed-values",
    rightMinusLeft: !reason && b.value !== null && a.value !== null ? b.value - a.value : null };
}

const text = z.string().trim().min(1).max(240).regex(/^[^\p{Cc}]+$/u);
const claim = z.strictObject({
  assay: z.strictObject({ benchmark: text, version: text, split: text, taskSet: text, samples: text,
    sampleCount: z.int().positive(), metric: text, unit: text, better: z.enum(["higher", "lower"]),
    aggregation: text, protocol: text, quantity: z.enum(["score", "cost", "time"]) }),
  measurementRef: text, scope: z.enum(["result", "all-actual-calls", "end-to-end", "partial", "unspecified"]),
});
export const declarations = z.strictObject({ baseline: claim, combination: claim });
export const gainQuery = pairQuery.extend({ declarations: declarations.optional() });

function boundClaim(option: GainOption | undefined, data: z.infer<typeof claim> | undefined): GainClaim | undefined {
  if (!option || option.value === null || !data) return;
  return { level: "author", record: { ...option.record, value: option.value }, ...data };
}

const sum = (key: string) => createHash("sha256").update(key).digest("hex");
export function gain(session: Session, args: z.infer<typeof gainQuery>) {
  const { id, version, library, columnId, left, right } = args;
  const saved = session.revision(args), { kind } = session.work(id);
  if (kind !== "matrix" && kind !== "ranking") fail("NO_BOARD", "增益需要同一份单榜或矩阵。");
  const draft = kind === "matrix" ? matrixBody(saved, library) : null;
  if (draft?.gainOrigin) {
    const { copyColumn, copyRows } = draft.gainOrigin;
    if (copyColumn !== columnId || copyRows[0] !== left || copyRows[1] !== right || args.declarations) {
      fail("GAIN_BINDING", "增益副本只使用保存时的单项、组合及测量声明。");
    }
    const keys = draft.spec.rows.flatMap(r => r.participant ? [benchmarkParticipantKey(r.participant)] : []);
    const current = currentGainWork(draft, new Map(keys.map(key => [key, sum(key)])));
    if (!current) fail("NO_GAIN", "没有可核对的增益记录。");
    return detail(current.result);
  }
  if (draft?.fixedSideOrigin) fail("NO_GAIN", "固定侧对照稿没有独立实测，请选用原始单榜或矩阵核对增益。");
  const input = gainWorkSource({ id, version, library, kind }, saved.body);
  const keys = input.source.roster.map(row => benchmarkParticipantKey(row.participant));
  const options = gainOptionsByHashes(input, new Map(keys.map(key => [key, sum(key)])));
  const find = (row: string) => options.find(o => o.record.row === row && o.record.column === columnId);
  const a = find(left), b = find(right);
  return detail(gainBetween(a, b, boundClaim(a, args.declarations?.baseline), boundClaim(b, args.declarations?.combination)));

  function detail(outcome: ReturnType<typeof gainBetween>) {
    const scope = { id, version, columnId, left, right };
    return outcome.kind === "blocked" ? { ...scope, ...outcome, message: gainProblemText(outcome.reason) }
      : { ...scope, ...outcome, unit: safeLabel(outcome.unit) };
  }
}
