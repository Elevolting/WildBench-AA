import { AA_ASTRA_OBSERVATION as snapshot, ASTRA_RELEASE_NOTES, type AstraCardReference } from "../../../shared/catalog/astra-standard-observations";

export function AstraObservationPanel({ source, className }: { source: AstraCardReference; className?: string }) {
  const aaFamily = `https://artificialanalysis.ai/models/gpt-${source.generation.replace(".","-")}-astra`;
  const docs = `https://developers.openai.com/api/docs/models/${source.modelId}`;
  return <section id="studio-astra-dated-observations" className={className} aria-label="Astra 标准服务的有日期资料">
    <h3>AA {snapshot.metric} {snapshot.version} · 标准服务</h3>
    <p>来源核验：{snapshot.checkedOn} UTC。分数越高越好；每任务成本和耗时越低越好。</p>
    <ul>{source.observations.map(r => <li key={r.cardId}>
      <strong>{r.configuration} · {r.kind === "run-mode" ? "运行模式" : "推理档位"}</strong>
      <span>{snapshot.measures.map(m => {
        const value = r[m.key];
        if (value === null) return `${m.label}：本次未列`;
        const text = m.key === "usdPerTask" ? value.toFixed(2) : m.key === "minutesPerTask" ? value.toFixed(1) : String(value);
        return `${m.label}：${text} ${m.unit}`;
      }).join("；")}</span>
    </li>)}</ul>
    <p>这是 AA 公布的汇总，不是单次运行。未列不是零，也不代表停止服务。v5.1 更换了部分评测，不能拿它与 12 月 16 日精选直接算涨跌。</p>
    <p><a href={snapshot.source} target="_blank" rel="noopener noreferrer">AA 厂商表：三个指标的出处</a> · <a href={snapshot.methodology} target="_blank" rel="noopener noreferrer">v5.1 口径</a> · <a href={aaFamily} target="_blank" rel="noopener noreferrer">AA 模型页</a></p>
    <p><a href="/builder/charts#release-astra-standard-editions-20261223" target="_blank" rel="noopener noreferrer">在新窗口查看两期原值对照图</a>（独立参考图，不修改当前资料或作品）。</p>
    <p>厂商模型 ID：<a href={docs} target="_blank" rel="noopener noreferrer"><code>{source.modelId}</code></a>；<a href={ASTRA_RELEASE_NOTES} target="_blank" rel="noopener noreferrer">API 发布于 {source.apiReleasedOn}</a>。发布日期不是评测日期，模型 ID 不代表锁定的后端版本。</p>
  </section>;
}
