import { Search } from "lucide-react";
import panel from "./ranking-overview.module.css";
import { clearedFilters } from "./_leaderboards/ranking-filters-data";
import { changeRankingQuery } from "./ranking-browser-state";
import type { RankedModel } from "./model-ranking";
import styles from "./builder.module.css";

export function RankingFilters({ query, models }: { query: URLSearchParams; models: readonly RankedModel[] }) {
  const vendors = [...new Set(models.map(row => row.provider))];
  const tiers = [...new Set(models.flatMap(row => row.serviceTier ? [row.serviceTier] : []))];
  const searchLabel=models.some(row=>row.participant)?"搜索模型、厂商、成员、角色或档位":"搜索模型、厂商或端点";
  const vendor = query.get("vendor");
  const tier = query.get("tier");
  const api = query.get("api");
  function field(key: string) {
    return { value: query.get(key) ?? "", onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      changeRankingQuery({ [key]: event.currentTarget.value }) };
  }
  return <div className={panel.filters} role="group" aria-label="筛选模型">
    <label className={panel.search}><Search size={16} aria-hidden="true" />
      <input id="builder-table-search" type="search" aria-label={searchLabel} placeholder={searchLabel} {...field("q")} />
    </label>
    <label className={panel.limit}>每任务预算上限（USD）
      <input id="builder-budget" type="text" inputMode="decimal" placeholder="不限" {...field("budget")} />
    </label>
    <label className={panel.limit}>每任务耗时上限（分钟）
      <input id="builder-minutes" type="text" inputMode="decimal" placeholder="不限" {...field("minutes")} />
    </label>
    <select id="builder-filter-provider" aria-label="筛选厂商" className={styles.toolSelect} {...field("vendor")}>
      <option value="">全部厂商</option>
      {vendor && !vendors.includes(vendor) && <option value={vendor} disabled>{vendor}（范围外）</option>}
      {vendors.map(vendor => <option key={vendor}>{vendor}</option>)}
    </select>
    <select id="builder-api-status" aria-label="筛选 API 状态" className={styles.toolSelect} {...field("api")}>
      <option value="">全部 API 状态</option><option value="public">公开 API</option>
      {api && !["public", "private", "unknown"].includes(api) && <option value={api} disabled>无效的 API 状态</option>}
      <option value="private">无公开 API</option><option value="unknown">状态未知</option>
    </select>
    {(tiers.length > 0 || tier) && <select id="builder-service-tier" aria-label="筛选服务档位" className={styles.toolSelect} {...field("tier")}>
      <option value="">全部服务档位</option>
      {tier && !tiers.includes(tier) && <option value={tier} disabled>{tier}（范围外）</option>}
      {tiers.map(tier => <option key={tier}>{tier}</option>)}
    </select>}
    <button id="builder-filter-clear" type="button" className={styles.chipBtn}
      onClick={() => changeRankingQuery(clearedFilters)}>清空筛选</button>
  </div>;
}
