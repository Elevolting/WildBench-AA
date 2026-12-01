"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowUpRight, Info, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { ProviderMark } from "./chart-tooltip";
import { ModelCapsuleContent } from "./model-capsule-editor";
import { useCustomProviders } from "./custom-logos";
import { addCustomModel, deleteCustomModel, modelIdentityKey, updateCustomModel, useCustomModelLibrary } from "./custom-models";
import { modelColorOverride, resolveModelBrandColor, saveModelColor, type ModelColorsSnapshot } from "./model-colors";
import { ModelLibraryRankingAdd } from "./model-library-ranking-add";
import { MODEL_CATEGORIES } from "./model-preset-catalog";
import type { ModelPreset } from "./model-preset-entries";
import { providerBrand } from "./model-ranking";
import { ProviderCapsuleField } from "./provider-capsule-picker";
import styles from "./model-library.module.css";

const prefix = "studio-model-library";
const pickerPageSize = 12;

function isFirstParty(model: ModelPreset): boolean {
  return model.details?.sourceKind === "first-party" && Boolean(model.details.sourceUrl);
}

function sourceLabel(model: ModelPreset, category: string): string {
  if (isFirstParty(model)) return "一手资料卡";
  if (category === "custom") return "自建卡";
  if (category === "entertainment" || category === "wai") return category === "wai" ? "自定义版本位" : "娱乐预设";
  return model.details?.sourceUrl ? "参考资料卡" : "名称预设";
}

interface CatalogCard {
  model: ModelPreset;
  category: string;
  categoryLabel: string;
}

function ModelColorFields({ modeId, inputId, customColor, baseColor, baseColorLabel }: {
  modeId: string;
  inputId: string;
  customColor: string | undefined;
  baseColor: string;
  baseColorLabel: string;
}) {
  const [mode, setMode] = useState(customColor ? "custom" : "provider");
  return <div className={styles.colorOptions}>
    <label htmlFor={modeId}>配色方式</label>
    <select name="colorMode" id={modeId} value={mode} onChange={event => setMode(event.target.value)}>
      <option value="provider">{baseColorLabel}</option>
      <option value="custom">自定义</option>
    </select>
    {mode === "custom" && <label className={styles.colorPicker}>
      <input name="color" id={inputId} type="color" defaultValue={customColor ?? baseColor} aria-label="自定义模型颜色" />
    </label>}
  </div>;
}

function ModelColorSettings({ model, settings }: { model: ModelPreset; settings: ModelColorsSnapshot }) {
  const customColor = modelColorOverride(model, settings.colors);
  const { color: baseColor, colorSource: baseColorSource } = providerBrand(model.provider);
  const resolved = (customColor ?? baseColor).toUpperCase();
  const baseColorLabel = baseColorSource === "provider" ? "厂商色" : "通用色";
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function write(color: string | null) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await saveModelColor(model, color);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setPending(false);
    }
  }
  return <form className={styles.modelColorSettings} onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void write(fields.get("colorMode") === "custom" ? String(fields.get("color")) : null);
  }}>
    <span className={styles.colorReadout} id={`${prefix}-detail-color`} data-model-color-source={customColor ? "custom" : baseColorSource}>
      <i aria-hidden="true" className={styles.swatch} style={{ backgroundColor: resolved }} />
      <code>{resolved}</code> · {customColor ? "自定义" : baseColorLabel}
    </span>
    <fieldset disabled={pending || Boolean(settings.error)} className={styles.colorControl}>
      <ModelColorFields key={customColor ?? "provider"} modeId={`${prefix}-detail-color-mode`} inputId={`${prefix}-detail-color-custom`}
        customColor={customColor} baseColor={resolved} baseColorLabel={baseColorLabel} />
      <button id={`${prefix}-detail-color-save`} type="submit" className={styles.customToggle}>保存颜色</button>
      {customColor && <button id={`${prefix}-detail-color-reset`} type="button" className={styles.customToggle} onClick={() => write(null)}>恢复{baseColorLabel}</button>}
    </fieldset>
    {(error || settings.error) && <p role="alert" className={styles.error}>{error || settings.error}</p>}
  </form>;
}

function CardDetails({ card, colorSettings, onBack, onSelect, onEdit }: {
  card: CatalogCard;
  colorSettings: ModelColorsSnapshot;
  onBack: () => void;
  onSelect: ((model: ModelPreset) => void) | null;
  onEdit: (model: ModelPreset) => void;
}) {
  const { model, category, categoryLabel } = card;
  const details = model.details;
  return <section id={`${prefix}-details`} className={styles.details} aria-labelledby={`${prefix}-detail-title`}>
    <div className={styles.detailToolbar}>
      <button id={`${prefix}-detail-back`} type="button" className={styles.customToggle} onClick={onBack}><ArrowLeft size={16} /> 返回预设库</button>
      <span className={styles.sourceBadge}>{sourceLabel(model, category)}</span>
    </div>
    <div className={styles.detailIdentity}>
      <ProviderMark provider={model.provider} size={36} />
      <div><h2 id={`${prefix}-detail-title`}>{model.name}</h2><p>{model.provider} · {categoryLabel}</p></div>
    </div>
    <dl className={styles.detailFacts}>
      <dt>版本</dt><dd>{details?.version || "未记录"}</dd>
      <dt>用途</dt><dd>{details?.purpose || "未记录"}</dd>
      {details?.description && <><dt>说明</dt><dd>{details.description}</dd></>}
      {!details?.description && model.note && <><dt>说明</dt><dd>{model.note}</dd></>}
      <dt>来源</dt><dd>{details?.sourceUrl
        ? <a id={`${prefix}-detail-source`} href={details.sourceUrl} target="_blank" rel="noopener noreferrer">
          {isFirstParty(model) ? "查看一手来源" : category === "custom" ? "打开自建卡来源" : "查看参考来源"} <ArrowUpRight size={14} />
        </a>
        : "未提供来源链接"}</dd>
    </dl>
    <ModelColorSettings key={`${category}:${model.id}`} model={model} settings={colorSettings} />
    {(onSelect || category === "custom") && <div className={styles.controls}>
      {category === "custom" && <button id={`${prefix}-detail-edit`} type="button" className={styles.customToggle} onClick={() => onEdit(model)}><Pencil size={15} /> 编辑自建卡</button>}
      {onSelect && <button id={`${prefix}-detail-use`} type="button" className={styles.customToggle} onClick={() => onSelect(model)}><Plus size={15} /> 使用此预设</button>}
    </div>}
    {!onSelect && <ModelLibraryRankingAdd key={model.id} model={model} />}
  </section>;
}

export function ModelLibraryBrowser({ onSelect }: { onSelect: ((model: ModelPreset) => void) | null }) {
  const custom = useCustomModelLibrary();
  useCustomProviders();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [category, setCategory] = useState("all");
  const [sourceScope, setSourceScope] = useState<"all" | "first-party">("all");
  const [detail, setDetail] = useState<{ id: string; category: string } | null>(null);
  const [editing, setEditing] = useState<{ model: ModelPreset | null } | null>(null);
  const [editingProvider, setEditingProvider] = useState("");
  const [deleting, setDeleting] = useState<ModelPreset | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [customPending, setCustomPending] = useState(false);
  const categories = [{ id: "custom", label: "自建模型卡", models: custom.models }, ...MODEL_CATEGORIES];
  const filters = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visibleDocumented = new Set<string>();
  const sections = categories.filter(({ id }) => category === "all" || id === category).map(section => ({
    ...section,
    models: section.models.filter(model => {
      if (sourceScope === "first-party" && (!isFirstParty(model) || visibleDocumented.has(modelIdentityKey(model)))) return false;
      const text = [model.name, model.provider, model.keywords, model.note, model.details?.version, model.details?.purpose,
        model.details?.description, sourceLabel(model, section.id)].join(" ").toLowerCase();
      if (!filters.every(filter => text.includes(filter))) return false;
      if (sourceScope === "first-party") visibleDocumented.add(modelIdentityKey(model));
      return true;
    }),
  })).filter(({ models }) => models.length > 0);
  const resultCount = sections.reduce((count, section) => count + section.models.length, 0);
  const pages = Math.max(1, Math.ceil(resultCount / pickerPageSize));
  const currentPage = Math.min(page, pages - 1);
  let sectionStart = 0;
  const visibleSections = onSelect === null ? sections : sections.map(section => {
    const first = currentPage * pickerPageSize - sectionStart;
    sectionStart += section.models.length;
    return { ...section, models: section.models.slice(Math.max(0, first), Math.max(0, first + pickerPageSize)) };
  }).filter(section => section.models.length > 0);
  const allPresets = MODEL_CATEGORIES.flatMap(section => section.models);
  const totalPresets = new Set(allPresets.map(modelIdentityKey)).size;
  const firstParty = new Set(allPresets.filter(isFirstParty).map(modelIdentityKey)).size;
  const customCount = new Set(custom.models.map(modelIdentityKey)).size;
  const detailSection = detail && categories.find(section => section.id === detail.category);
  const detailModel = detailSection && detailSection.models.find(model => model.id === detail?.id);
  const editingBrand = providerBrand(editingProvider.trim());

  function showEditor(model: ModelPreset | null) {
    setError("");
    setNotice("");
    setDetail(null);
    setEditing({ model });
    setEditingProvider(model?.provider ?? "");
  }

  function showDetail(model: ModelPreset, section: string) {
    setError("");
    setNotice("");
    setEditing(null);
    setDetail({ id: model.id, category: section });
  }

  async function saveModel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (customPending) return;
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? "").trim();
    const name = value("name");
    const provider = value("provider");
    const previous = editing?.model;
    if (custom.models.some(model => model.id !== previous?.id && modelIdentityKey(model) === modelIdentityKey({ name, provider }))) {
      setError("同名同厂商的自建卡已存在，可在自建模型卡分类找到并编辑。");
      return;
    }
    setCustomPending(true);
    try {
      const color = value("colorMode") === "custom" ? value("color") : previous ? null : undefined;
      const input = { name, provider, color, details: { version: value("version"), purpose: value("purpose"),
        description: value("description"), sourceUrl: value("sourceUrl") } };
      if (previous) await updateCustomModel(previous.id, input);
      else await addCustomModel(input);
      setQuery("");
      setCategory("custom");
      setSourceScope("all");
      setEditing(null);
      setError("");
      setNotice(previous ? "已更新自建模型卡。" : "已保存自建模型卡。");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setCustomPending(false);
    }
  }

  async function removeModel(model: ModelPreset) {
    if (customPending) return;
    setCustomPending(true);
    try {
      await deleteCustomModel(model.id);
      setDeleting(null);
      setError("");
      setNotice(`已从自建模型卡移除「${model.name}」。`);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setCustomPending(false);
    }
  }

  if (detailModel && detailSection) return <CardDetails card={{ model: detailModel, category: detailSection.id, categoryLabel: detailSection.label }} colorSettings={custom}
    onBack={() => setDetail(null)} onSelect={onSelect} onEdit={showEditor} />;

  return <>
    <div className={styles.filters}>
      <label className={styles.search}>
        <Search size={17} aria-hidden="true" />
        <input id={`${prefix}-search`} aria-label="搜索模型名称、厂商、版本或用途" type="search" value={query}
          placeholder="搜索模型、厂商、版本或用途" onChange={event => { setQuery(event.target.value); setPage(0); }} autoFocus={onSelect !== null} />
      </label>
      <select id={`${prefix}-category`} aria-label="模型类别" value={category} onChange={event => { setCategory(event.target.value); setPage(0); }}>
        <option value="all">全部类别</option>
        {categories.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>
      <select id={`${prefix}-source-scope`} aria-label="资料范围" value={sourceScope}
        onChange={event => { setSourceScope(event.target.value === "first-party" ? "first-party" : "all"); setPage(0); }}>
        <option value="all">全部资料范围</option>
        <option value="first-party">仅一手资料卡（{firstParty}）</option>
      </select>
      <button type="button" id={`${prefix}-custom-toggle`} className={styles.customToggle}
        aria-expanded={editing !== null} aria-controls={editing ? `${prefix}-custom-form` : undefined}
        disabled={customPending || Boolean(custom.error)} onClick={() => editing ? setEditing(null) : showEditor(null)}><Plus size={15} aria-hidden="true" /> 新建模型卡</button>
    </div>
    {onSelect && !editing && pages > 1 && <nav className={styles.pickerPages} aria-label="模型库翻页">
      <span aria-live="polite">{resultCount} 项 · 第 {currentPage + 1} / {pages} 页</span>
      <button type="button" id={`${prefix}-previous-page`} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</button>
      <button type="button" id={`${prefix}-next-page`} disabled={currentPage === pages - 1} onClick={() => setPage(currentPage + 1)}>下一页</button>
    </nav>}
    <div className={styles.results}>
      <p className={styles.inventory} id={`${prefix}-counts`}>{totalPresets} 个内置预设 · {firstParty} 个有一手来源 · {customCount} 个自建模型卡</p>
      {(custom.error || error) && <p className={styles.error} role="alert">{error || custom.error}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {deleting && <div className={styles.confirmDelete} role="group" aria-label="确认删除自建模型卡">
        <p>从自建模型卡移除「{deleting.name}」？</p>
        <button type="button" id={`${prefix}-delete-cancel`} disabled={customPending} className={styles.customToggle} onClick={() => setDeleting(null)}>取消</button>
        <button type="button" id={`${prefix}-delete-confirm`} disabled={customPending} className={styles.customToggle} onClick={() => removeModel(deleting)}>移除</button>
      </div>}
      {editing && <form key={editing.model?.id ?? "new"} id={`${prefix}-custom-form`} className={styles.customForm} onSubmit={saveModel}>
        <h3>{editing.model ? "编辑自建模型卡" : "新建模型卡"}</h3>
        <label htmlFor={`${prefix}-custom-name`}>模型 / Agent 名称</label>
        <input id={`${prefix}-custom-name`} name="name" required maxLength={120} defaultValue={editing.model?.name} />
        <label htmlFor={`${prefix}-custom-provider`}>厂商 / 图标</label>
        <ProviderCapsuleField id={`${prefix}-custom-provider`} name="provider" required maxLength={60}
          ariaLabel="模型卡厂商" value={editingProvider} onChange={setEditingProvider} disabled={customPending} />
        <label htmlFor={`${prefix}-custom-version`}>版本（选填）</label>
        <input id={`${prefix}-custom-version`} name="version" defaultValue={editing.model?.details?.version} />
        <label htmlFor={`${prefix}-custom-purpose`}>用途（选填）</label>
        <input id={`${prefix}-custom-purpose`} name="purpose" defaultValue={editing.model?.details?.purpose} />
        <label htmlFor={`${prefix}-custom-description`}>说明（选填）</label>
        <textarea id={`${prefix}-custom-description`} name="description" rows={3} defaultValue={editing.model?.details?.description} />
        <label htmlFor={`${prefix}-custom-source`}>来源链接（选填）</label>
        <input id={`${prefix}-custom-source`} name="sourceUrl" type="url" placeholder="https://…" defaultValue={editing.model?.details?.sourceUrl} />
        <ModelColorFields modeId={`${prefix}-custom-color-mode`} inputId={`${prefix}-custom-color`}
          customColor={editing.model ? modelColorOverride(editing.model, custom.colors) : undefined}
          baseColor={editingBrand.color} baseColorLabel={editingBrand.colorSource === "provider" ? "厂商色" : "通用色"} />
        <div className={styles.controls}>
          <button type="button" id={`${prefix}-custom-cancel`} className={styles.customToggle} disabled={customPending} onClick={() => setEditing(null)}>取消</button>
          <button type="submit" id={`${prefix}-custom-save`} className={styles.customToggle} disabled={customPending}>保存模型卡</button>
        </div>
      </form>}
      {!editing && sections.length === 0 && <p className={styles.empty} role="status">
        {category === "custom" && filters.length === 0 ? "还没有自建模型卡。" : "没有匹配的模型卡。"}
      </p>}
      {!editing && visibleSections.map(({ id, label, models }) => <section key={id} className={onSelect ? `${styles.section} ${styles.pickerSection}` : styles.section}>
        <h3>{label}</h3>
        <ul>{models.map(model => <li key={model.id} className={styles.modelItem}>
          <button type="button" className={onSelect ? styles.pickerCapsule : styles.model} data-testid={onSelect ? `studio-model-preset-${model.id}` : `studio-model-detail-${model.id}`}
            onClick={() => onSelect ? onSelect(model) : showDetail(model, id)}>
            {onSelect ? <ModelCapsuleContent name={model.name} provider={model.provider} showProvider /> : <><ProviderMark provider={model.provider} size={23} />
            <span><strong>{model.name}</strong><small className={styles.cardSource}><i aria-hidden="true" className={styles.swatch}
              data-model-color={resolveModelBrandColor(model, custom.colors).toUpperCase()} style={{ backgroundColor: resolveModelBrandColor(model, custom.colors) }} />
              {model.provider} · {sourceLabel(model, id)}{model.note && ` · ${model.note}`}</small></span>
            <Info size={16} aria-hidden="true" /></>}
          </button>
          {onSelect && <button type="button" className={styles.itemAction} data-testid={`studio-model-detail-${model.id}`}
            aria-label={`查看 ${model.name} 详情`} title="查看版本与来源" onClick={() => showDetail(model, id)}><Info size={15} /></button>}
          {id === "custom" && <button type="button" className={styles.remove} data-testid={`studio-model-delete-${model.id}`}
            aria-label={`删除 ${model.name}`} title="移除自建模型卡" onClick={() => { setDeleting(model); setNotice(""); setError(""); }}><Trash2 size={15} aria-hidden="true" /></button>}
        </li>)}</ul>
      </section>)}
    </div>
  </>;
}
