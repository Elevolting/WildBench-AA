import { archivedAstraSelections } from "../../../shared/catalog/astra-archived-selections";
import { AA_ASTRA_OBSERVATION as snapshot, type AstraCardReference } from "../../../shared/catalog/astra-standard-observations";

export function AstraArchivedPanel({source,className}:{source:AstraCardReference;className?:string}) {
  return <details className={className} aria-label="Astra 历史精选" id="studio-astra-archived-selections">
      <summary>查看历史精选：2026-12-16 与 2026-11-29</summary>
      <p>这是当时选入原榜的记录。旧榜没有登记指数版本；未从其他日期或同月耗时表补值。</p>
      {archivedAstraSelections(source).map(s => <div key={s.snapshot}>
        <h4>{s.selectedOn} · {s.metric}</h4>
        {!s.observations.length ? <p>这份历史精选没有对应的配置行。</p> :
          <ul>{s.observations.map(r => <li key={r.referenceKey}>
            <strong>{r.configuration} · {r.kind === "run-mode" ? "运行模式" : "推理档位"}</strong>
            <span>{snapshot.measures.map(m => r[m.key] === null ? `${m.label}：原榜行未登记` : `${m.label}：${r[m.key]} ${m.unit}`).join("；")}</span>
            {r.sourceUrl !== s.sourceUrl && <a href={r.sourceUrl} rel="noopener noreferrer" target="_blank">{r.source}</a>}
          </li>)}</ul>}
        <p>{s.source} · <a href={s.sourceUrl} rel="noopener noreferrer" target="_blank">原榜所引页面</a></p>
      </div>)}
    </details>;
}
