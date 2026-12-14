import type { MatrixPublicationDiff, MatrixPublicationDiffRow } from "../../../shared/matrix-publication-diff";
import { publishedIdentity, type PublicationRecord } from "../../../shared/matrix-publication-snapshot";

function reference({ version, digest, snapshot }: PublicationRecord) {
  return { version, digest, title: snapshot.title, columns: snapshot.columns,
    mode: snapshot.mode, completeOnly: snapshot.completeOnly };
}

// Only frozen public fields: do not serialize the WorkSummary or the record envelope.
export function publicationReport(previous: PublicationRecord, current: PublicationRecord, diff: MatrixPublicationDiff) {
  return { schema: 1, from: reference(previous), to: reference(current), convention: "competition",
    warnings: diff.warnings, methodChanged: diff.methodChanged, rangesChanged: diff.rangesChanged,
    rosterChanged: diff.rosterChanged, rows: diff.rows };
}
export type PublicationReport = ReturnType<typeof publicationReport>;

export function movement(row: MatrixPublicationDiffRow) {
  if (row.kind === "entered") return "本期新增上榜";
  if (row.kind === "exited") return "本期未上榜";
  const delta = row.rankDelta;
  if (delta === null) return "—";
  return delta > 0 ? "↑ " + delta : delta < 0 ? "↓ " + -delta : "持平";
}

export function labels({ before, after }: MatrixPublicationDiffRow) {
  const row = (after ?? before)!;
  const result = [publishedIdentity(row)];
  if (before && publishedIdentity(before) !== result[0]) result.push("原：" + publishedIdentity(before));
  return result;
}

export const rankRule = "同分同名次，按目标版顺序展示，末尾列出仅基准版上榜的行。";
export const identityRule = "仅按行 ID 对照。端点与档位以公开文字为准，未上榜不代表删除。";

function xml(text: string) {
  return Array.from(text, char => {
    const n = char.codePointAt(0)!;
    return (n < 32 && n !== 9 && n !== 10 && n !== 13) ||
      (n >= 0xd800 && n <= 0xdfff) || n === 0xfffe || n === 0xffff ? "�" : char;
  }).join("")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function lines(text: string, count: number) {
  const chars = Array.from(text);
  const parts: string[] = [];
  for (let i = 0; i < chars.length; i += count) parts.push(chars.slice(i, i + count).join(""));
  return parts;
}

function compact(value: number | null | undefined) {
  return value == null ? "—" : String(+value.toPrecision(7));
}

export function publicationPoster({ from, to, rows, warnings }: PublicationReport) {
  const ink = "#122843", blue = "#2259c5", muted = "#435d79";
  const chunks: string[] = [];
  function line(text: string, x: number, y: number, size = 20, color = ink, weight = 500) {
    return '<text x="' + x + '" y="' + y + '" fill="' + color + '" font-size="' + size +
      '" font-weight="' + weight + '">' + xml(text) + '</text>';
  }
  let y = 68;
  chunks.push(line("WILDBENCH   /   更新榜       v" + from.version + " → v" + to.version, 52, y, 26, blue, 700));
  for (const title of lines(to.title, 26)) chunks.push(line(title, 52, y += 52, 40, ink, 700));
  y += 12;
  for (const note of [rankRule, identityRule, ...warnings, "综合分与分差最多显示 7 位有效数字；名次按未舍入分数计算，分差缺省见数据表。"]) {
    for (const part of lines(note, 55)) chunks.push(line(part, 52, y += 28, 19, muted));
  }
  y += 58;
  [ "模型与行 ID", "名次", "变化", "综合分", "分差" ].forEach((t, i) => {
    chunks.push(line(t, [52, 514, 678, 832, 1072][i], y, 20, blue, 700));
  });
  y += 18;
  rows.forEach((row, i) => {
    const names = labels(row).flatMap(text => lines(text, 20));
    const ids = lines(row.rowId, 26);
    const h = Math.max(90, names.length * 27 + ids.length * 21 + 32);
    const color = row.rankDelta === null ? blue : row.rankDelta > 0 ? "#006345" : row.rankDelta < 0 ? "#a32e23" : muted;
    chunks.push('<g data-diff-row="' + xml(row.rowId) + '"><rect x="32" y="' + y +
      '" width="1176" height="' + h + '" rx="8" fill="' + (i % 2 ? "#f2f6fb" : "#ffffff") + '"/>');
    names.forEach((name, n) => chunks.push(line(name, 52, y + 33 + 27 * n, 21, ink, 700)));
    ids.forEach((id, n) => chunks.push(line(id, 52, y + 30 + 27 * names.length + 21 * n, 16, muted)));
    chunks.push(line((row.beforeRank ?? "—") + " → " + (row.afterRank ?? "—"), 514, y + 43),
      line(movement(row), 678, y + 43, 20, color, 700),
      line("前  " + compact(row.before?.weightedScore), 832, y + 34, 18, muted),
      line("后  " + compact(row.after?.weightedScore), 832, y + 62, 18, ink, 700),
      line((row.scoreDelta !== null && row.scoreDelta > 0 ? "+" : "") + compact(row.scoreDelta), 1072, y + 43, 17), "</g>");
    y += h + 2;
  });
  chunks.push(line("SHA-256   /   v" + from.version + "   " + from.digest, 52, y + 38, 16, muted),
    line("SHA-256   /   v" + to.version + "   " + to.digest, 52, y + 64, 16, muted));
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="' + (y + 100) +
    '" font-family="system-ui,sans-serif" viewBox="0 0 1240 ' + (y + 100) +
    '"><rect width="100%" height="100%" fill="#ebf1fa"/>' + chunks.join("") + "</svg>";
}
