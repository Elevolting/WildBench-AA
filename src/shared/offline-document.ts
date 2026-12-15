import { rankPublishedRows } from "./matrix-publication-diff";
import { publishedIdentity, type PublicationSnapshot } from "./matrix-publication-snapshot";

import { offlineAnalysis, tierComparison } from "./offline-analysis";
import { offlineScript } from "./offline-runtime";

// No external assets, scripts or API dependencies. All variable strings
// are text or quoted attributes, including public URLs. Never embed the work.
function html(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

const styles = `
*,*::before,*::after{box-sizing:border-box}
html:not(.interactive) .requires-js{display:none}
.interactive #offline-static{display:none}
:root{color-scheme:light dark;--paper:#fff;--ink:#111318;--soft:#535d72;--line:#e2e5ec;--wash:#f5f6fa;--accent:#5b21b6}
@media(prefers-color-scheme:dark){:root{--paper:#141418;--ink:#f4f4f6;--soft:#b4b4c0;--line:#38383e;--wash:#1b1b21;--accent:#bca7ff}}
body{margin:0;color:var(--ink);background:var(--paper);font:16px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
main{max-width:76rem;margin:auto;padding:clamp(1rem,4vw,3rem)}
header{border-top:3px solid var(--accent);padding-top:1rem}
header strong,b{color:var(--accent)}
h1{font-size:clamp(1.5rem,4vw,2.4rem);line-height:1.2;margin:.6rem 0}
p,ul{margin:.5rem 0 1rem}small,code,p,ul{color:var(--soft)}
small{display:block;font-weight:400}code{font-size:.8rem}
#offline-table{border:1px solid var(--line);border-radius:12px;overflow:auto;max-height:70vh;scroll-padding-top:8rem;scroll-padding-bottom:1rem}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
table{border-spacing:0;width:100%;text-align:right}
th,td{padding:.75rem;border-bottom:1px solid var(--line);min-width:6rem;max-width:16rem}
thead th{position:sticky;top:0;background:var(--wash);z-index:2}
tr th:first-child{position:sticky;left:0;text-align:left;min-width:8rem;width:clamp(8rem,32vw,18rem);max-width:36vw}
thead th:first-child{z-index:3}tbody th{background:var(--paper);z-index:1}
tbody tr:hover>*{background:var(--wash)}
details{border-bottom:1px solid var(--line);padding:1rem 0}
summary{cursor:pointer;font-weight:600}li{margin-top:.65rem}footer{margin-top:1rem}
main[data-kind=ranking]{max-width:54rem}
main[data-kind=ranking] tr th:first-child{width:65%;max-width:58vw}
@media(max-width:30rem){
 body{font-size:.9rem}
 th,td{padding:.55rem;min-width:5rem}
 main[data-kind=matrix] #offline-table tr > :not(:first-child){min-width:10rem}
 main[data-kind=matrix] #offline-table tbody td{white-space:nowrap}
 main[data-kind=matrix] #offline-table thead code{display:block;font-size:.75rem;line-height:1.3}
}
.offline-toolbar{display:grid;grid-template-columns:repeat(2,minmax(0,1fr)) auto;gap:.75rem;align-items:end}
.offline-toolbar label{font-size:.85rem;color:var(--soft);font-weight:600;min-width:0}
select,button{border:1px solid var(--line);border-radius:10px;min-height:44px;max-width:100%;font:inherit;font-size:1rem;color:var(--ink);padding:.5rem .75rem;background:var(--wash);cursor:pointer}
select{display:block;width:100%;margin-top:.35rem;text-overflow:ellipsis}
button:hover,button:focus-visible,select:focus-visible{border-color:var(--accent);color:var(--accent)}
[data-pk-open]{margin-top:.4rem;color:var(--accent);font-weight:600;font-size:.9rem}
button,summary{scroll-margin-block:1rem}
#offline-count{font-size:.9rem}
#offline-analysis details[open],#offline-sources[open]{padding:.8rem;background:var(--wash);border-radius:12px}
summary{min-height:44px;display:list-item;padding:.55rem 0}
summary:focus-visible,button:focus-visible,select:focus-visible{outline-offset:1px}
h2{font-size:1.2rem;margin:1.6rem 0 .4rem}
dialog{width:min(36rem,calc(100% - 2rem));padding:0;max-height:calc(100dvh - 2rem);border:1px solid var(--line);border-radius:18px;background:var(--paper);color:var(--ink);box-shadow:0 12px 60px #0002}
dialog::backdrop{background:#11131880;backdrop-filter:blur(5px)}
dialog header{display:flex;position:sticky;top:0;align-items:center;justify-content:space-between;gap:1rem;background:var(--paper);padding:1rem;border-bottom:1px solid var(--line)}
dialog h2{margin:0;min-width:0}#pk-close{flex:none}#pk-issue{padding:1rem;margin:0}#pk-metric{margin:1rem 1rem 0}
#pk-pair:not(:empty){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem;padding:1rem}
article{min-width:0;max-width:100%;padding:.85rem;background:var(--wash);border-radius:12px}
article code{display:block}article p{margin:.5rem 0 0;color:var(--accent);font-weight:700}
@media(max-width:36rem){
 .offline-toolbar{grid-template-columns:repeat(2,minmax(0,1fr));gap:.6rem}
 #offline-clear{grid-column:1/-1}
 #pk-pair:not(:empty){grid-template-columns:minmax(0,1fr)}
 select{padding-inline:.45rem}
}
[data-note-open]{margin:.4rem .15rem 0;font-size:.9rem;max-width:100%}
#note-who,#note-text,#note-issue,.note-actions{display:block;margin:.7rem 1rem}
#note-issue{font-size:.9rem;color:var(--accent)}
#note-who{max-height:20dvh;overflow:auto}
#note-text{font:inherit;font-size:1rem;color:inherit;background:var(--wash);height:min(10rem,26dvh);width:calc(100% - 2rem);border-radius:10px;border:1px solid var(--line);padding:.65rem;resize:vertical}
.note-actions{display:flex;flex-wrap:wrap;gap:.6rem;padding:.75rem 1rem;margin:0;position:sticky;bottom:0;background:var(--paper);border-top:1px solid var(--line)}
#review-items label{cursor:pointer;display:flex;align-items:flex-start;gap:.8rem;border-bottom:1px solid var(--line);padding:1rem 0;min-height:44px}
#review-items input{width:1.25rem;height:1.25rem;flex:none;accent-color:var(--accent)}
#review-items span span{display:block;white-space:pre-wrap}
#review-download:disabled{cursor:default;color:var(--soft)}
#note-accept,#review-download:not(:disabled){color:var(--accent);font-weight:600}
@media print{.requires-js{display:none}#offline-table{overflow:visible;max-height:none}tr{break-inside:avoid}}
`;

function sources({ citations, schema }: PublicationSnapshot) {
  if (!citations?.length) return schema === 1 ? "<p>本期快照未冻结评测出处。</p>" : "<p>本期未公开评测出处。</p>";
  return `<details id="offline-sources"><summary>公开出处 · ${citations.length} 条</summary>
<p>按行 ID 和列 ID 对照。网址只作文字引用，不联网核实。</p>
<ul>${citations.map(c => `<li data-source-row="${html(c.rowId)}" data-source-column="${html(c.columnId)}">
<code>${html(c.rowId)} · ${html(c.columnId)}</code> · ${html(c.dataset)} · 版本 ${html(c.datasetVersion)} · 手改：${c.handEdited ? "是" : "否"}
<br>${html(c.sourceUrl)}</li>`).join("")}</ul></details>`;
}

/** Called by the package builder only after public-scope, score and digest checks. */
export function renderOfflineDocument(snapshot: PublicationSnapshot, version: number, digest: string, scriptHash: string) {
  const { columns, rows, kind } = snapshot;
  const title = html(snapshot.title);
  const matrix = kind === "matrix";
  const order = matrix
    ? (snapshot.mode === "normalized" ? "归一化加权" : "原值加权") + (snapshot.completeOnly ? " · 仅完整记录" : " · 按已测项计分")
    : snapshot.displayOrder === "manual" ? "手动顺序展示，名次按主指标计算" : "按主指标排序";
  const headers = columns.map(c =>
    `<th scope="col" data-column-id="${html(c.id)}">${html(c.label)}${c.unit ? " · " + html(c.unit) : ""}
<small>${c.better === "lower" ? "越低越好" : "越高越好"}${matrix ? c.role === "score" && c.weight > 0 ? "<br>权重 " + c.weight : "<br>不计分" : ""}</small>
<code>${html(c.id)}</code></th>`).join("");
  const providers = Array.from(new Set(rows.map(row => row.provider)));
  const options = providers.map(name => `<option value="${html(name)}">${html(name) || "未标注厂商"}</option>`).join("");
  const sortOptions = columns.map(c => `<option value="${html(c.id)}" data-better="${c.better}">${html(c.label)} · ${c.better === "lower" ? "低优" : "高优"} · ${html(c.id)}</option>`).join("");
  const body = rankPublishedRows(snapshot).map(({ row, position, rank }) => {
    const cells = columns.map((c, j) => {
      const n = row.values[j];
      return `<td data-column-id="${html(c.id)}" data-raw="${n ?? ""}">${n ?? "缺测"}${row.participants[j] ? "" : "<small>图示未参评</small>"}</td>`;
    }).join("");
    const match = matrix ? null : tierComparison(snapshot, row.id);
    const pk = match ? `<button class="requires-js" type="button" data-pk-open="${html(row.id)}" data-partner="${html(match.id || "")}" data-issue="${html(match.reason)}"
aria-haspopup="dialog" aria-label="${html(publishedIdentity(row))} · ${html(row.id)} 档位 PK">档位 PK</button>` : "";
    return `<tr data-row-id="${html(row.id)}" data-position="${position}" data-rank="${rank}" data-score="${row.weightedScore}" data-provider="${html(row.provider)}">
<th scope="row"><b>#${rank}</b> <span data-label>${html(publishedIdentity(row))}</span><small><code>${html(row.id)}</code></small>${pk}
<button type="button" class="requires-js" data-note-open="${html(row.id)}" aria-haspopup="dialog"
aria-label="${html(publishedIdentity(row))} · ${html(row.id)} 批注">批注</button></th>
${matrix ? `<td><strong>${row.weightedScore}</strong><small>覆盖 ${row.measured}/${row.possible}</small></td>` : ""}${cells}</tr>`;
  }).join("\n");

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src '${scriptHash}'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="format-detection" content="telephone=no,email=no,address=no">
<title>${title} · v${version} · WildBench-AA</title><style>${styles}</style></head>
<body><main data-version="${version}" data-digest="${html(digest)}" data-kind="${kind}">
<header><strong>WildBench-AA · 离线只读</strong>　v${version}
<h1>${title}</h1><p>${matrix ? "矩阵" : "单榜"} · ${rows.length} 项 · ${order}</p></header>
<div class="offline-toolbar requires-js">
<label>厂商<select id="offline-provider"><option value="">全部厂商</option>${options}</select></label>
<label>按原值排序<select id="offline-sort"><option value="">发布顺序</option>${sortOptions}</select></label>
<button type="button" id="offline-clear">清除筛选与排序</button>
</div>
<p role="status" id="offline-count" class="requires-js"></p>
<p id="offline-static">当前为静态阅读模式。使用支持本地脚本的浏览器可筛选与排序。</p>
<section id="offline-table" aria-label="本期发布榜单，可滚动查看" tabindex="0"><table aria-label="发布顺序与原值">
<thead><tr><th scope="col">名次 · 模型</th>${matrix ? '<th scope="col">综合分</th>' : ""}${headers}</tr></thead>
<tbody id="offline-body">${body}</tbody></table></section>
<p>筛选与排序不改变发布分和名次。0 是有效原值。${matrix ? "窄屏可横向滚动。本期矩阵未冻结推理档位，不能按名称推断 PK。" : "档位 PK 只比较同一端点的已发布 max 和 low。"}</p>
<dialog id="offline-pk" aria-labelledby="pk-title">
<header><h2 id="pk-title">推理档位 PK</h2><button type="button" id="pk-close" autofocus>确认并返回</button></header>
${matrix ? "" : `<p id="pk-metric">${html(columns[0].label)} · ${columns[0].better === "lower" ? "越低越好" : "越高越好"}</p>`}
<p id="pk-issue" hidden></p><div id="pk-pair"></div>
</dialog>
<div class="requires-js">
<h2>本页批注</h2>
<p>批注仅在当前页面保留，关闭或刷新前请导出。每行可写一条；筛选不改变已选项。请勿填入私有资料。</p>
<div id="review-items"></div>
<p id="review-state" role="status"></p>
<button type="button" id="review-download" disabled>导出选中批注 JSON</button>
</div>
<dialog id="offline-note" aria-labelledby="note-title">
<header><h2 id="note-title">本地批注</h2></header>
<p id="note-who"></p>
<textarea id="note-text" aria-label="批注内容" aria-describedby="note-who note-issue" maxlength="2000" placeholder="输入纯文本，最多 2000 字" autocomplete="off" spellcheck="false"></textarea>
<p id="note-issue" role="alert"></p>
<div class="note-actions"><button type="button" id="note-accept">加入批注清单</button>
<button type="button" id="note-cancel">稍后续写</button></div>
</dialog>
${sources(snapshot)}
<h2>发布分复算</h2><div id="offline-analysis">${rows.map(row => offlineAnalysis(snapshot, row.id)).join("")}</div>
<footer><small>快照 SHA-256</small><code>${html(digest)}</code></footer>
</main><script>${offlineScript}</script></body></html>\n`;
}
