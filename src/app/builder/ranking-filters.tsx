import { Search } from "lucide-react";
import panel from "./ranking-overview.module.css";
import { changeRankingQuery } from "./ranking-browser-state";
import type { RankedModel } from "./model-ranking";
import styles from "./builder.module.css";

export function RankingFilters({ query, models }: { query: URLSearchParams; models: readonly RankedModel[] }) {
  const vendors = [...new Set(models.map(row => row.provider))];
  const tiers = [...new Set(models.flatMap(row => row.serviceTier ? [row.serviceTier] : []))];
  function field(key: string) {
    return { value: query.get(key) ?? "", onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      changeRankingQuery({ [key]: event.currentTarget.value }) };
  }
  return <div className={panel.filters} role="group" aria-label="筛选模型">
    <label className={panel.search}><Search size={16} aria-hidden="true" />
      <input id="builder-table-search" type="search" aria-label="搜索模型、厂商或端点" placeholder="搜索模型、厂商或端点" {...field("q")} />
    </label>
    <label className={panel.limit}>每任务预算上限（USD）
      <input id="builder-budget" type="number" placeholder="不限" min="0" step="any" {...field("budget")} />
    </label>
    <label className={panel.limit}>每任务耗时上限（分钟）
      <input id="builder-minutes" type="number" placeholder="不限" min="0" step="any" {...field("minutes")} />
    </label>
    <select id="builder-filter-provider" aria-label="筛选厂商" className={styles.toolSelect} {...field("vendor")}>
      <option value="">全部厂商</option>
      {vendors.map(vendor => <option key={vendor}>{vendor}</option>)}
    </select>
    <select id="builder-api-status" aria-label="筛选 API 状态" className={styles.toolSelect} {...field("api")}>
      <option value="">全部 API 状态</option><option value="public">公开 API</option>
      <option value="private">无公开 API</option><option value="unknown">状态未知</option>
    </select>
    {tiers.length > 0 && <select id="builder-service-tier" aria-label="筛选服务档位" className={styles.toolSelect} {...field("tier")}>
      <option value="">全部服务档位</option>{tiers.map(tier => <option key={tier}>{tier}</option>)}
    </select>}
    <button id="builder-filter-clear" type="button" className={styles.chipBtn}
      onClick={() => changeRankingQuery({ q: "", budget: "", minutes: "", vendor: "", api: "", tier: "" })}>清空筛选</button>
  </div>;
}
