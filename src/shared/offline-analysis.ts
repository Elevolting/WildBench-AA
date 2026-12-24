import { publishedIdentity, type PublicationSnapshot } from "./matrix-publication-snapshot";

function escapeText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

type Partner = { id: string | null; target: string; reason: string };

/** The ID comes from the full frozen roster, never the current DOM order.
 * Matrix schema 1/2 has no typed reasoning effort. Never parse a label, row ID
 * or service class as a reasoning tier. Ambiguous pairs fail in both directions. */
export function tierComparison(snapshot: PublicationSnapshot, rowId: string): Partner {
  const row = snapshot.rows.find(item => item.id === rowId);
  const effort = row?.reasoningEffort;
  if (!row || snapshot.kind !== "ranking" || (effort !== "low" && effort !== "max")) {
    return { target: "", id: null, reason: "本项未明确发布 max 或 low 推理档位。" };
  }
  const target = effort === "max" ? "low" : "max";
  if (!row.modelVersion || !row.endpoint) {
    return { target, id: null, reason: "缺少模型版本或端点，无法核对同一模型的推理档位。" };
  }
  const group = snapshot.rows.filter(peer => peer.name === row.name && peer.provider === row.provider &&
    peer.endpoint === row.endpoint && peer.modelVersion === row.modelVersion && peer.serviceTier === row.serviceTier);
  const peers = group.filter(peer => peer.reasoningEffort === target);
  if (!peers.length) return { target, id: null, reason: "本期同一版本、端点和服务档位缺少 " + target + "，不以其他项替代。" };
  if (peers.length !== 1 || group.filter(peer => peer.reasoningEffort === effort).length !== 1) {
    return { target, id: null, reason: "本期同档有多条记录，无法唯一配对。" };
  }
  return { target, id: peers[0].id, reason: "" };
}

/** HTML for an already validated, exact public projection. The ranges and
 * attribution come from that projection, even after a display-only filter. */
export function offlineAnalysis(snapshot: PublicationSnapshot, rowId: string): string {
  const row = snapshot.rows.find(item => item.id === rowId);
  if (!row) throw new TypeError("复算行不属于本期名单。");
  const sources = new Map(snapshot.citations?.filter(c => c.rowId === row.id).map(c => [c.columnId, c]));
  const normalized = snapshot.mode === "normalized";
  const total = snapshot.columns.reduce((sum, col, j) =>
    sum + (col.role === "score" && col.weight > 0 && row.values[j] !== null ? col.weight : 0), 0);
  const terms: string[] = [];
  const calculations = snapshot.columns.map((col, j) => {
    const value = row.values[j];
    const weight = col.role === "score" ? col.weight : 0;
    const range = col.range;
    const active = weight > 0 && value !== null;
    let score = value;
    let formula = "";
    if (active && normalized) {
      if (!range) throw new TypeError("缺少发布时的归一化范围。");
      const { min, max } = range;
      const higher = col.better === "higher";
      score = min === max ? 100 : ((higher ? value - min : max - value) / (max - min)) * 100;
      formula = min === max ? "同值列按 100 分计" : "(" +
        (higher ? value + " − " + min : max + " − " + value) + ") ÷ (" + max + " − " + min + ") × 100 = " + score;
    }
    const contribution = score !== null && active ? (row.measured === 1 ? score : score * weight / total) : null;
    if (active) terms.push(score + " × " + weight);
    const source = sources.get(col.id);
    const cite = source ? "出处：" + escapeText(source.dataset) + " · 版本 " + escapeText(source.datasetVersion) +
      " · 手改：" + (source.handEdited ? "是" : "否") + "<br>" + escapeText(source.sourceUrl)
      : snapshot.schema === 1 ? "本期未冻结出处" : "本项未公开出处";
    const label = escapeText(col.label);
    const raw = value === null ? "缺测" : value + (col.unit ? " " + escapeText(col.unit) : "");
    const direction = col.better === "higher" ? "越高越好" : "越低越好";
    return `<li data-analysis-column="${escapeText(col.id)}" data-value="${value ?? ""}" data-weight="${weight}" data-better="${col.better}" data-min="${range?.min ?? ""}" data-max="${range?.max ?? ""}" data-normalized="${normalized && active ? score : ""}" data-contribution="${contribution ?? ""}">
<b>${label}</b> · 原值 ${raw} · ${direction} · 权重 ${weight}
${range ? "<br>范围 [" + range.min + ", " + range.max + "]" : ""}
${formula ? "<br>" + formula : ""}
<br>${contribution === null ? weight ? "缺测，不计入分母" : "不计分" : "贡献 " + contribution}
${active ? "<small>" + cite + "</small>" : ""}</li>`;
  }).join("");
  const equation = row.measured === 1 ? "仅一项实测，直接取该项分数" : "(" + terms.join(" + ") + ") ÷ " + total;
  return `<details data-analysis-row="${escapeText(row.id)}" data-mode="${snapshot.mode}" data-measured="${row.measured}" data-possible="${row.possible}" data-result="${row.weightedScore}">
<summary>复算 · ${row.weightedScore} · ${escapeText(publishedIdentity(row))} · ${escapeText(row.id)}</summary>
<p>覆盖 ${row.measured}/${row.possible} · ${normalized ? "冻结范围归一化" : "按原值计分"} · 筛选不改发布分</p>
<ul>${calculations}</ul><p>${equation} = ${row.weightedScore}</p>
<small data-check-result>以上为发布时的计算式，尚未在本机复核。</small></details>`;
}

/** Runs inside the disconnected reader. No imported helpers or dynamic source.
 * Compute from the frozen raw cells, not from the displayed rounded terms. */
export function verifyOfflineScores() {
  document.querySelectorAll<HTMLElement>("details[data-analysis-row]").forEach(block => {
    let sum = 0, total = 0, single = 0, measured = 0, possible = 0;
    const cells = block.querySelectorAll<HTMLElement>("[data-analysis-column]");
    let valid = block.dataset.mode === "normalized" || block.dataset.mode === "raw";
    for (const cell of Array.from(cells)) {
      const data = cell.dataset;
      const weight = Number(data.weight);
      if (!data.weight || !Number.isFinite(weight) || weight < 0) valid = false;
      if (weight === 0) continue;
      possible++;
      if (data.value === "") continue;
      const value = Number(data.value);
      if (!Number.isFinite(value) || (data.better !== "higher" && data.better !== "lower")) valid = false;
      single = value;
      if (block.dataset.mode === "normalized") {
        const min = Number(data.min), max = Number(data.max);
        if (!data.min || !data.max || !Number.isFinite(min) || !Number.isFinite(max) || min > value || max < value) valid = false;
        single = min === max ? 100 : ((data.better === "higher" ? value - min : max - value) / (max - min)) * 100;
      }
      measured++;
      sum += single * weight;
      total += weight;
    }
    const score = measured === 1 ? single : sum / total;
    const ok = valid && measured === Number(block.dataset.measured) && possible === Number(block.dataset.possible) &&
      Number.isFinite(score) && !!block.dataset.result && score === Number(block.dataset.result);
    block.dataset.check = ok ? "ok" : "mismatch";
    block.dataset.computed = Number.isFinite(score) ? String(score) : "";
    const status = block.querySelector<HTMLElement>("[data-check-result]");
    if (status) status.textContent = ok ? "离线复算一致：" + score : "复算不一致，请核对原始发布包。";
  });
}
