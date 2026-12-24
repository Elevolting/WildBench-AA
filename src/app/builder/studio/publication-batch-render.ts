import { batchTemplates, type BatchTemplate } from "../../../shared/publication-batch";
import { rankPublishedRows } from "../../../shared/matrix-publication-diff";
import { rankingImageCaption } from "../../../shared/publication-native-svg";
import { publishedIdentity, type PublicationRecord } from "../../../shared/matrix-publication-snapshot";
import { publicationPngBlob } from "../chart-library/export-chart-png";

export function batchTemplateLabel(kind: string | undefined, template: BatchTemplate) {
  if (!kind) return template === "bars" ? "条形图" : "明细表";
  if (kind === "ranking") return template === "bars" ? "主指标条形" : "原值明细";
  return batchTemplates[template];
}

function block(parent: HTMLElement, style: string, text?: string) {
  const el = document.createElement("div");
  el.style.cssText = style;
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}

/** Render only the frozen public projection. Never mount a live editor, fetch a
 * vendor logo, or infer values from a draft. Text is not interpreted as markup. */
export function batchCard(parent: HTMLElement, record: PublicationRecord, template: BatchTemplate) {
  const { snapshot, digest, version } = record;
  const bars = template === "bars";
  const ranking = snapshot.kind === "ranking" ? snapshot : null;
  const paper = block(parent, "box-sizing:border-box;width:1040px;padding:36px 40px;background:#fff;color:#142942;" +
    "font:500 18px/1.4 var(--font-suisse-intl,system-ui);font-variant-numeric:tabular-nums;overflow-wrap:anywhere");
  block(paper, "font-size:17px;font-weight:700;color:#275cca", "WILDBENCH    /    " + batchTemplateLabel(snapshot.kind, template) + "    ·    v" + version);
  block(paper, "margin:10px 0;font-size:34px;line-height:1.3;font-weight:700", snapshot.title);
  block(paper, "padding-bottom:20px;color:#506480;font-size:16px",
    ranking ? ranking.columns[0].label + " · " + rankingImageCaption(ranking) +
      (bars ? " · 条长表示原值绝对值，负值标红。" : "") :
    (snapshot.mode === "normalized" ? "归一化加权" : "原值加权") + " · 同分同名次 · " +
    (bars ? "条长表示综合分绝对值；负分标红。" : "覆盖按计分列统计；— 为缺测，0 为有效原值。"));
  const max = Math.max(...snapshot.rows.map(r => Math.abs(r.weightedScore))) || 1;
  for (const { rank, row, position } of rankPublishedRows(snapshot)) {
    const line = block(paper, "display:grid;grid-template-columns:76px 340px 1fr 158px;align-items:center;gap:12px;" +
      "min-height:78px;padding:14px 0;border-top:1px solid #d8e0ec");
    block(line, "font-size:23px;color:#275cca;font-weight:700", "#" + rank);
    const id = block(line, "min-width:0");
    block(id, "font-size:20px;font-weight:700", ranking ? publishedIdentity(row) : row.name);
    block(id, "font-size:15px;color:#536683", ranking ? row.id : row.provider + " · " + row.id);
    const values = block(line, "min-width:0");
    if (bars) {
      const rail = block(values, "height:16px;border-radius:6px;background:#e9eef7;overflow:hidden");
      block(rail, "height:16px;border-radius:6px;background:" + (row.weightedScore < 0 ? "#af3f30" : "#356be0") +
        ";width:" + Math.abs(row.weightedScore) / max * 100 + "%");
    } else if (ranking) {
      block(values, "font-size:16px", ranking.columns[0].label);
    } else {
      snapshot.columns.forEach((col, i) => {
        if (col.weight > 0 && col.role === "score") {
          const v = row.values[i];
          block(values, "font-size:16px", col.label + "   " + (v === null ? "—" : v + (col.unit ? " " + col.unit : "")));
        }
      });
    }
    const scores = block(line, "text-align:right");
    block(scores, "font-size:22px;font-weight:700", ranking ? String(row.values[0]) : String(+row.weightedScore.toPrecision(8)));
    block(scores, "font-size:15px;color:#536683", ranking ? "展示位置 " + position : "覆盖 " + row.measured + "/" + row.possible);
  }
  block(paper, "margin-top:14px;font-size:14px;color:#536683", (ranking ? "主指标原值" : "综合分显示至 8 位有效数字") + "  ·  SHA-256  " + digest);
  return paper;
}

export async function renderBatchPng(record: PublicationRecord, template: BatchTemplate) {
  const host = block(document.body, "position:fixed;top:0;left:-100000px;pointer-events:none");
  host.inert = true;
  host.setAttribute("aria-hidden", "true");
  host.dataset.batchStage = template;
  try {
    return await publicationPngBlob(batchCard(host, record, template));
  } finally {
    host.remove();
  }
}
