"use client";

import { type ChangeEvent, useState } from "react";
import { ImagePlus, Plus, RotateCcw, Trash2, X } from "lucide-react";

import {
  fileToLogoDataUrl,
  removeCustomProvider,
  upsertCustomProvider,
  useCustomProviders,
} from "./custom-logos";
import { providerBrand } from "./model-ranking";
import {
  PROVIDER_CATALOG,
  PROVIDER_CATEGORIES,
  type ProviderCategory,
} from "./provider-catalog";
import styles from "./builder.module.css";

type FilterCategory = "all" | "custom" | ProviderCategory;

export function ProviderLibraryModal({ onClose }: { onClose: () => void }) {
  const customProviders = useCustomProviders();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#2563eb");
  const [logo, setLogo] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FilterCategory>("all");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const builtinMap = new Map(PROVIDER_CATALOG.map((entry) => [entry.name, entry]));
  const customOnlyNames = Object.keys(customProviders).filter((key) => !builtinMap.has(key));
  const totalCount = customOnlyNames.length + PROVIDER_CATALOG.length;

  const normalizedQuery = query.trim().toLowerCase();

  const visibleItems: { name: string; alias: string; isBuiltin: boolean }[] = [
    ...customOnlyNames.map((providerName) => ({ name: providerName, alias: "自定义新增", isBuiltin: false })),
    ...PROVIDER_CATALOG.map((entry) => ({ name: entry.name, alias: entry.alias, isBuiltin: true })),
  ].filter((item) => {
    const isCustomized = Object.hasOwn(customProviders, item.name);
    if (category === "custom") {
      if (item.isBuiltin && !isCustomized) return false;
    } else if (category !== "all") {
      if (!item.isBuiltin) return false;
      const entry = builtinMap.get(item.name);
      if (entry?.category !== category) return false;
    }
    if (normalizedQuery) {
      const matchName = item.name.toLowerCase().includes(normalizedQuery);
      const matchAlias = item.alias.toLowerCase().includes(normalizedQuery);
      if (!matchName && !matchAlias) return false;
    }
    return true;
  });

  async function handleNewLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    try {
      const dataUrl = await fileToLogoDataUrl(file);
      setLogo(dataUrl);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  async function handleReplaceLogo(providerName: string, currentColor: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    try {
      const dataUrl = await fileToLogoDataUrl(file);
      upsertCustomProvider(providerName, currentColor, dataUrl);
      setNotice(`已更新「${providerName}」的 Logo，全站图表实时生效。`);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  function handleAddProvider() {
    setError("");
    setNotice("");
    try {
      const cleanName = name.trim();
      if (!cleanName) throw new Error("请输入厂商或品牌名称。");
      upsertCustomProvider(cleanName, color, logo);
      setName("");
      setLogo(null);
      setNotice(`已将「${cleanName}」加入全局厂商库，全站图表与下拉选项已同步生效。`);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    }
  }

  return (
    <div className={styles.presetOverlay} role="dialog" aria-modal="true" aria-labelledby="provider-lib-title">
      <div className={styles.presetModal}>
        <div className={styles.editorHead}>
          <div>
            <h2 id="provider-lib-title">厂商 / 品牌预设库（共 {totalCount} 家 · 离线 SVG 全覆盖）</h2>
            <p className={styles.scoreCaption}>
              整合 LobeHub Icons 与 Simple Icons 离线本地 SVG，支持中英文别名搜索、6 大分类筛选、随时改色或上传自定义 Logo
            </p>
          </div>
          <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="关闭厂商库">
            <X size={16} /> 关闭
          </button>
        </div>

        <div className={styles.editorBody}>
          {error && <p className={styles.error} role="alert">{error}</p>}
          {notice && (
            <div className={styles.notice}>
              <span>{notice}</span>
              <button type="button" className={styles.chipBtn} onClick={() => setNotice("")}>知道了</button>
            </div>
          )}

          <section className={styles.editorSection}>
            <h3>新增自定义厂商 / 品牌</h3>
            <div className={styles.providerAddRow}>
              <input
                id="provider-lib-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="输入新厂商或品牌名（如 米哈游、霸王茶姬、自家团队）"
                maxLength={60}
              />
              <label className={styles.colorChip} title="选择品牌主色">
                <input
                  id="provider-lib-color"
                  type="color"
                  value={color}
                  onChange={(event) => setColor(event.target.value)}
                />
                <span>{color}</span>
              </label>
              <label className={styles.chipBtn} style={{ cursor: "pointer" }}>
                <ImagePlus size={14} />
                <span>{logo ? "已选 Logo" : "上传 Logo"}</span>
                <input
                  id="provider-lib-file"
                  type="file"
                  accept="image/png,image/svg+xml,image/jpeg,image/webp"
                  onChange={(event) => void handleNewLogo(event)}
                  hidden
                />
              </label>
              {logo && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={logo} alt="预览" width={24} height={24} className={styles.logoPreview} />
              )}
              <button type="button" id="provider-lib-add" className={styles.presetApplyBtn} onClick={handleAddProvider}>
                <Plus size={14} /> 加入厂商库
              </button>
            </div>
          </section>

          <section className={styles.editorSection}>
            <div className={styles.providerFilterBar}>
              <div className={styles.presetTabs} role="tablist" aria-label="厂商分类筛选">
                {PROVIDER_CATEGORIES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={category === item.id}
                    className={styles.tabBtn}
                    onClick={() => setCategory(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <input
                id="provider-lib-search"
                type="search"
                className={styles.searchInput}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索中英文名（如 智谱 / 硅基 / AMD）…"
                aria-label="搜索公司名称"
              />
            </div>

            <div className={styles.providerCardGrid}>
              {visibleItems.map((item) => {
                const resolved = providerBrand(item.name);
                const customEntry = customProviders[item.name];
                return (
                  <div key={item.name} className={styles.providerLibCard}>
                    <div className={styles.providerLibMain}>
                      <input
                        type="color"
                        aria-label={`${item.name} 品牌色`}
                        value={resolved.color}
                        onChange={(event) =>
                          upsertCustomProvider(item.name, event.target.value, customEntry?.logo ?? null)
                        }
                      />
                      {resolved.logo ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={resolved.logo} alt="" width={22} height={22} className={styles.logoPreview} />
                      ) : (
                        <span className={styles.providerMonoBadge} style={{ backgroundColor: resolved.color }}>
                          {item.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <div className={styles.providerLibMeta}>
                        <strong>{item.name}</strong>
                        <span>{!item.isBuiltin ? "自定义新增" : customEntry ? `${item.alias} · 已修改` : item.alias}</span>
                      </div>
                    </div>
                    <div className={styles.toolRow}>
                      <label className={styles.logoUploadBtn}>
                        <ImagePlus size={12} />
                        <span>{resolved.logo ? "换 Logo" : "传 Logo"}</span>
                        <input
                          type="file"
                          accept="image/png,image/svg+xml,image/jpeg,image/webp"
                          onChange={(event) => void handleReplaceLogo(item.name, resolved.color, event)}
                          hidden
                        />
                      </label>
                      {customEntry && (
                        <button
                          type="button"
                          className={`${styles.chipBtn} ${!item.isBuiltin ? styles.dangerBtn : ""}`}
                          onClick={() => removeCustomProvider(item.name)}
                          title={item.isBuiltin ? "恢复默认颜色与 Logo" : `删除 ${item.name}`}
                          aria-label={item.isBuiltin ? `恢复 ${item.name} 默认` : `删除 ${item.name}`}
                        >
                          {item.isBuiltin ? <RotateCcw size={12} /> : <Trash2 size={13} />}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
