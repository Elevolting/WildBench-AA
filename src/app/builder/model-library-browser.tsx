"use client";

import { historicalAverage } from "./historical-model-library";
import { modelBrand } from "./model-brand";
import { ModelAttributionMark, visibleBasePublishers } from "./model-attribution-mark";
import { catalogDisplayName, catalogPublisherLabel } from "./catalog-display-name";
import { modelLineage } from "./model-lineage";
import { isCompanyPostTraining, isVendorModel, type PublisherScope } from "./model-publisher-scope";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type RefObject } from "react";
import { splitModelLabel } from "./model-label";
import { browseDate, browseGroups, dateLabels, publisherName, type BrowseMode, type CatalogItem, type DateKind } from "./catalog-browse-groups";
import { benchmarksForModel } from "./model-benchmark-library";
import { ModelBenchmarkPanel } from "./model-benchmark-panel";
import { relatedOpenRouterEndpoints } from "./openrouter-directory";
import { ArrowLeft, ArrowUpRight, Info, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { ModelCapsuleMark } from "./model-capsule-editor";
import { useCustomProviders } from "./custom-logos";
import {
  addCustomModel, deleteCustomModel, modelDescription, modelIdentityKey, setModelDescriptionOverride,
  updateCustomModel, updateCustomModelDescription, useCustomModelLibrary,
  type ModelDescriptionOverride, type ModelDescriptionOverrides,
} from "./custom-models";
import { modelColorOverride, resolveModelBrandColor, saveModelColor, type ModelColorsSnapshot } from "./model-colors";
import { ModelLibraryRankingAdd } from "./model-library-ranking-add";
import { ModelLibraryNavigator, modelLibrarySectionId } from "./model-library-navigator";
import { MODEL_CATEGORIES, RECORD_CATEGORIES } from "./model-preset-catalog";
import type { ModelPreset } from "./model-preset-entries";
import { providerBrand } from "./model-ranking";
import { ProviderCapsuleField } from "./provider-capsule-picker";
import { ProviderLibraryPanel } from "./provider-library-modal";
import { UNIVERSITY_CATEGORY, UNIVERSITY_SEARCH_HINT, UNIVERSITY_LABEL, universityByName, universityCount, universityMatchesMembership, type UniversityEntry, type UniversityFilter } from "./university-entries";
import { UniversityCardLabel } from "./university-card-label";
import { UniversityMembershipSelect } from "./university-membership-select";
import capsuleStyles from "./model-capsule-editor.module.css";
import styles from "./model-library.module.css";
import motion from "./motion.module.css";

const prefix = "studio-model-library";
const subscribeHydration = () => () => {};
const modelBlockSize = 24;
const historicalCount = RECORD_CATEGORIES.find(category => category.id === "historical")!.models.length;
const libraryViews = [
  { id: "objects", label: "模型库" },
  { id: "providers", label: "厂商与图标库" },
  { id: "evaluations", label: "评测记录" },
] as const;
type LibraryView = typeof libraryViews[number]["id"];
type SourceScope = "all" | "first-party" | "measured" | "openrouter" | "historical" | "omnidoc";
const evaluationSections = RECORD_CATEGORIES.filter(section => !["openrouter", "release-history"].includes(section.id));
const recordSectionIds = new Set(RECORD_CATEGORIES.map(section => section.id));
const objectTypes = [
  { id: "models", label: "模型", categories: ["language", "coding-model", "document", "image", "anime", "video", "speech", "embedding", "structured"] },
  { id: "tools", label: "Agent 与软件工具", categories: ["agent", "harness", "agent-sdk", "agent-platform", "document-tools"] },
  { id: "subscriptions", label: "订阅与套餐", categories: ["coding-plans"] },
  { id: "other", label: "娱乐与自建", categories: ["entertainment", "custom"] },
];
const modelTypes = new Set(objectTypes[0].categories);

function canRank(category: string): boolean {
  return !recordSectionIds.has(category) || category === "agent-config";
}

function isFirstParty(model: ModelPreset): boolean {
  return model.details?.sourceKind === "first-party" && Boolean(model.details.sourceUrl);
}

interface CatalogCard {
  model: ModelPreset;
  category: string;
  categoryLabel: string;
}

function descriptionOverrideFor(overrides: ModelDescriptionOverrides, id: string): ModelDescriptionOverride | undefined {
  return Object.hasOwn(overrides, id) ? overrides[id] : undefined;
}

function ModelListDescription({ model, overrides }: { model: ModelPreset; overrides: ModelDescriptionOverrides }) {
  const variants = model.family?.variants.filter(variant => descriptionOverrideFor(overrides, variant.id)) ?? [];
  return [model, ...variants].map(item => {
    const { summary, useCase } = modelDescription(item, descriptionOverrideFor(overrides, item.id));
    const description = [useCase, summary].filter(Boolean).join(" · ");
    if (!description) return null;
    const text = item === model ? description : `${splitModelLabel(item.name).effort} · ${description}`;
    return <small key={item.id} className="truncate" data-testid={`${prefix}-list-description-${item.id}`} title={text}>{text}</small>;
  });
}

function CatalogModelBlock({ scrollRoot, items, showDate, colors, descriptions, onSelect, onDetail, onDelete, returnModelId }: {
  returnModelId: string | null;
  scrollRoot: RefObject<HTMLDivElement | null> | null;
  items: readonly CatalogItem[];
  showDate: boolean;
  colors: ModelColorsSnapshot["colors"];
  descriptions: ModelDescriptionOverrides;
  onSelect: ((model: ModelPreset) => void) | null;
  onDetail: (model: ModelPreset, section: string, trigger: string) => void;
  onDelete: (model: ModelPreset) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [showMarks, setShowMarks] = useState(false);
  const [opened, setOpened] = useState(false);
  const keyboardEntry = useRef<"first" | "last" | null>(null);
  const renderCards = opened || items.some(item => item.model.id === returnModelId);
  useLayoutEffect(() => {
    if (!renderCards || !keyboardEntry.current) return;
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>("button");
    buttons?.[keyboardEntry.current === "first" ? 0 : buttons.length - 1]?.focus();
    keyboardEntry.current = null;
  }, [renderCards]);
  useEffect(() => {
    const target = list.current;
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => {
      setShowMarks(entry.isIntersecting);
      if (entry.isIntersecting) setOpened(true);
    }, {
      root: scrollRoot?.current ?? null,
      rootMargin: "240px 0px",
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [scrollRoot]);
  return <ul ref={list} className={styles.modelBlock} data-schools={items[0]?.category === UNIVERSITY_CATEGORY || undefined}>{!renderCards ? items.map(({ model }, index) =>
    <li key={model.id} aria-hidden={index !== 0 || undefined} className={styles.blockPlaceholder}>
      {index === 0 && <button type="button" className={styles.blockFocus}
        aria-label={`浏览从 ${model.name} 开始的模型`}
        onFocus={event => {
          const previous = event.relatedTarget;
          keyboardEntry.current = previous instanceof Node && (event.target.compareDocumentPosition(previous) & Node.DOCUMENT_POSITION_FOLLOWING) ? "last" : "first";
          setOpened(true);
        }}>浏览模型</button>}
    </li>) : items.map(({ model, category, date }) => {
    const detailId = `studio-model-detail-${model.id}`;
    const university = category === UNIVERSITY_CATEGORY ? universityByName(model.name) : undefined;
    const average = !onSelect && !university ? historicalAverage(model) : undefined;
    const mainId = onSelect ? `studio-model-preset-${model.id}` : detailId;
    const color = !onSelect && showMarks ? resolveModelBrandColor(model, colors) : undefined;
    const sourceMark = showMarks && modelBrand(model).sourceOnly;
    const basePublishers = showMarks && !university ? visibleBasePublishers(model) : [];
    const base = basePublishers.length ? modelLineage(model).find(item => item.publisher === basePublishers[0]) : undefined;
    return <li key={category + ":" + model.id} className={styles.modelItem}>
      <button type="button" className={`${onSelect ? styles.pickerCapsule : styles.model} ${motion.interactiveCard}`} data-testid={mainId} data-university={university ? "" : undefined}
        onClick={() => onSelect && !model.family && canRank(category) ? onSelect(model) : onDetail(model, category, mainId)}>
        {onSelect ? <CatalogPickerContent model={model} showMarks={showMarks} descriptions={descriptions} university={university} /> : <>
          <span className={styles.cardMark}>{showMarks && <ModelAttributionMark model={model} size={university ? 33 : 28} />}</span>
          {university ? <UniversityCardLabel university={university} /> : <>
            <span className={styles.cardSource}>
              <i aria-hidden="true" className={styles.swatch} data-model-color={color?.toUpperCase()} style={{ backgroundColor: color }} />
              {catalogPublisherLabel(model)}
              {sourceMark && " · Hugging Face 来源标"}
            </span>
            <span className={styles.cardContent}>
              <strong>{catalogDisplayName(model)}</strong>
              {model.family && <small className={styles.effortCount}>{model.family.variants.length} 个思考档位</small>}
              {category === "custom" && <small>自建卡</small>}
              {base && <small>基座 {base.repo.split("/").at(-1)}{basePublishers.length > 1 ? " 等" : ""}</small>}
              {average !== undefined && <span className={styles.historical} title="Hugging Face Open LLM Leaderboard v2 · 2025-03-20 快照 · 0–100">
                <span>Open LLM v2 · 历史均分</span>
                <b>{average}</b>
              </span>}
              {(average === undefined || descriptionOverrideFor(descriptions, model.id)) &&
                <ModelListDescription model={model} overrides={descriptions} />}
            </span>
          </>}
          <ArrowUpRight className={styles.detailArrow} size={16} aria-hidden="true" />
        </>}
        {!university && showDate && date && <small className={styles.dateCaption}>{date.value} · {dateLabels[date.kind]}</small>}
      </button>
      {onSelect && <button type="button" className={styles.itemAction} data-testid={detailId}
        aria-label={`查看 ${model.name} 详情`} title={university ? "查看高校资料" : "查看版本与来源"} onClick={() => onDetail(model, category, detailId)}><Info size={15} /></button>}
      {category === "custom" && <button type="button" className={styles.remove} data-testid={`studio-model-delete-${model.id}`}
        aria-label={`删除 ${model.name}`} title="移除自建模型卡" onClick={() => onDelete(model)}><Trash2 size={15} aria-hidden="true" /></button>}
    </li>;
  })}</ul>;
}

function CatalogPickerContent({ model, showMarks, descriptions, university }: {
  university: UniversityEntry | undefined;
  model: ModelPreset;
  showMarks: boolean;
  descriptions: ModelDescriptionOverrides;
}) {
  return <span className={capsuleStyles.content}>
    {showMarks ? <ModelCapsuleMark name={model.name} provider={model.provider} />
      : <span aria-hidden="true" className={styles.capsuleMarkPlaceholder} />}
    {university ? <UniversityCardLabel university={university} /> : <span className={capsuleStyles.words}>
      <span className={capsuleStyles.name}>{catalogDisplayName(model)}</span>
      <span className={capsuleStyles.caption}>{catalogPublisherLabel(model)}{showMarks && modelBrand(model).sourceOnly && " · Hugging Face 来源标"}</span>
      <ModelListDescription model={model} overrides={descriptions} />
    </span>}
  </span>;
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
  const { color: baseColor, colorSource: baseColorSource } = modelBrand(model);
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

function ModelDescriptionSettings({ model, override, isCustom, storageError }: {
  model: ModelPreset;
  override: ModelDescriptionOverride | undefined;
  isCustom: boolean;
  storageError: string;
}) {
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const editButton = useRef<HTMLButtonElement>(null);
  const { summary, useCase } = modelDescription(model, override);

  function closeEditor() {
    setEditing(false);
    setError("");
    editButton.current?.focus({ preventScroll: true });
  }

  async function saveDescription(description: ModelDescriptionOverride | null) {
    setPending(true);
    setError("");
    try {
      if (isCustom && description) {
        await updateCustomModelDescription(model.id, description);
      } else {
        await setModelDescriptionOverride(model.id, description);
      }
      closeEditor();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const nextSummary = String(fields.get("summary") ?? "").trim();
    const nextUseCase = String(fields.get("useCase") ?? "").trim();
    const defaults = modelDescription(model, undefined);
    const description = {
      summary: isCustom || nextSummary !== (defaults.summary ?? "") ? nextSummary : undefined,
      useCase: isCustom || nextUseCase !== (defaults.useCase ?? "") ? nextUseCase : undefined,
    };
    void saveDescription(description.summary === undefined && description.useCase === undefined ? null : description);
  }

  return <section aria-label="模型简介">
    {(summary || useCase) && <dl className={styles.detailFacts}>
      {useCase && <><dt>用途</dt><dd id={`${prefix}-detail-use-case`}>{useCase}</dd></>}
      {summary && <><dt>简介</dt><dd id={`${prefix}-detail-summary`}>{summary}</dd></>}
    </dl>}
    <div className={styles.controls}>
      <button ref={editButton} id={`${prefix}-description-edit`} type="button" className={styles.customToggle}
        aria-expanded={editing} aria-controls={editing ? `${prefix}-description-form` : undefined}
        onClick={() => editing ? closeEditor() : setEditing(true)}><Pencil size={15} aria-hidden="true" /> 编辑简介</button>
    </div>
    {editing && <form id={`${prefix}-description-form`} className={`${styles.customForm} ${motion.detailReveal}`} onSubmit={handleSubmit}>
      <label htmlFor={`${prefix}-description-use-case`}>用途</label>
      <input id={`${prefix}-description-use-case`} name="useCase" defaultValue={useCase} disabled={pending} autoFocus />
      <label htmlFor={`${prefix}-description-summary`}>简介</label>
      <textarea id={`${prefix}-description-summary`} name="summary" rows={3} defaultValue={summary} disabled={pending} />
      <div className={styles.controls}>
        <button type="submit" id={`${prefix}-description-save`} className={styles.customToggle} disabled={pending || Boolean(storageError)}>保存简介</button>
        {override && <button type="button" id={`${prefix}-description-reset`} className={styles.customToggle}
          disabled={pending || Boolean(storageError)} onClick={() => void saveDescription(null)}>恢复默认</button>}
        <button type="button" id={`${prefix}-description-cancel`} className={styles.customToggle} disabled={pending} onClick={closeEditor}>取消</button>
      </div>
      {(error || storageError) && <p role="alert" className={styles.error}>{error || storageError}</p>}
    </form>}
  </section>;
}

function CardDetails({ card, colorSettings, descriptions, onBack, onSelect, onEdit }: {
  card: CatalogCard;
  colorSettings: ModelColorsSnapshot;
  descriptions: ModelDescriptionOverrides;
  onBack: () => void;
  onSelect: ((model: ModelPreset) => void) | null;
  onEdit: (model: ModelPreset) => void;
}) {
  const { model: parent, category, categoryLabel } = card;
  const [variantId, setVariantId] = useState("");
  const family = parent.family;
  const variant = family?.variants.find(item => item.id === variantId);
  const model = variant ?? family?.base ?? parent;
  const selectable = !family || Boolean(variant || family.base);
  const details = model.details;
  const isUniversity = category === UNIVERSITY_CATEGORY;
  const lineage = isUniversity ? [] : modelLineage(model);
  const references = model.references ?? parent.references;
  const endpoints = references?.endpoints ?? (isUniversity || recordSectionIds.has(category) ? [] : relatedOpenRouterEndpoints(model));
  return <section id={`${prefix}-details`} className={`${styles.details} ${motion.detailReveal}`} aria-labelledby={`${prefix}-detail-title`}>
    <div className={styles.detailToolbar}>
      <button id={`${prefix}-detail-back`} type="button" className={styles.customToggle} onClick={onBack}><ArrowLeft size={16} /> 返回预设库</button>
      {category === "custom" && <span className={styles.sourceBadge}>自建卡</span>}
    </div>
    <div className={styles.detailIdentity}>
      <ModelAttributionMark model={model} size={36} />
      <div><h2 id={`${prefix}-detail-title`}>{catalogDisplayName(variant ?? parent)}</h2><p>{!isUniversity && `${catalogPublisherLabel(model)} · `}{categoryLabel}{modelBrand(model).sourceOnly && " · Hugging Face 来源标"}</p></div>
    </div>
    {family && <div className={styles.efforts} role="group" aria-label="思考强度">
      <strong>思考强度</strong>
      {family.base && <button type="button" className={motion.interactivePill} aria-pressed={!variant} onClick={() => setVariantId("")}>基础卡</button>}
      {family.variants.map(item => <button type="button" key={item.id} data-testid={`model-effort-${item.id}`}
        className={motion.interactivePill}
        aria-pressed={item.id === variantId} onClick={() => setVariantId(item.id)}>{splitModelLabel(item.name).effort}</button>)}
    </div>}
    <ModelDescriptionSettings key={model.id} model={model} override={descriptionOverrideFor(descriptions, model.id)}
      isCustom={category === "custom"} storageError={colorSettings.error} />
    {references?.releases?.length ? <details className={`${styles.measurements} ${motion.detailsDisclosure}`} id="studio-model-release-links">
      <summary>发布记录 · {references.releases.length}</summary>
      <ul>{references.releases.map(release => <li key={release.id}>
        <strong>{release.timelineDate?.value} · {release.name}</strong>
        <span>{release.details?.purpose}</span>
        <a href={release.details?.sourceUrl} target="_blank" rel="noopener noreferrer">发布方公告</a>
      </li>)}</ul>
    </details> : null}
    {endpoints.length > 0 && <details className={`${styles.measurements} ${motion.detailsDisclosure}`} id="studio-model-api-links">
      <summary>API 端点 · {endpoints.length}</summary>
      <ul>{endpoints.map(endpoint => <li key={endpoint.id}><details className={motion.detailsDisclosure}>
        <summary>{endpoint.details?.version}</summary>
        <span>{endpoint.details?.purpose}</span>
        <dl className={styles.detailFacts}>{endpoint.details?.facts?.map(({ label, value }) => <Fragment key={JSON.stringify([label, value])}><dt>{label}</dt><dd>{value}</dd></Fragment>)}</dl>
        <a href={endpoint.details?.sourceUrl} target="_blank" rel="noopener noreferrer">OpenRouter 端点资料</a>
      </details></li>)}</ul>
    </details>}
    {!selectable && <p>选择一个思考档位，即可查看对应成绩或将它加入榜单。</p>}
    {selectable && <Fragment key={`details:${model.id}`}>
    {lineage.length > 0 && <section className={styles.measurements} id="studio-model-base-lineage">
      <h3>基座模型</h3>
      <ul>{lineage.map(base => <li key={base.repo}>
        <a href={base.modelUrl} target="_blank" rel="noopener noreferrer">{base.repo}</a>
        <span>基座发布方 · {base.publisher}</span>
        {base.intermediates?.map(hop => <a key={hop.repo} href={hop.sourceUrl} target="_blank" rel="noopener noreferrer">中间版本 · {hop.repo}</a>)}
        <a href={base.sourceUrl} target="_blank" rel="noopener noreferrer">查看派生关系依据</a>
      </li>)}</ul>
    </section>}
    <dl className={styles.detailFacts}>
      {catalogDisplayName(model) !== model.name && <><dt>原始名称</dt><dd><code>{model.name}</code></dd></>}
      {catalogPublisherLabel(model) !== model.provider && <><dt>发布方原标识</dt><dd><code>{model.provider}</code></dd></>}
      {details?.version && <><dt>版本</dt><dd>{details.version}</dd></>}
      {details?.facts?.map(({ label, value }) => <Fragment key={JSON.stringify([label, value])}><dt>{label}</dt><dd>{value}</dd></Fragment>)}
      {details?.sourceUrl && <><dt>来源</dt><dd>
        <a id={`${prefix}-detail-source`} href={details.sourceUrl} target="_blank" rel="noopener noreferrer">
          {isUniversity ? "学校官网" : isFirstParty(model) ? "官方页面" : category === "custom" ? "打开来源" : "查看来源"} <ArrowUpRight size={14} />
        </a>
      </dd></>}
      {details?.relatedSources?.map(link => <Fragment key={link.url}><dt>补充来源</dt><dd>
        <a href={link.url} target="_blank" rel="noopener noreferrer">{link.label} <ArrowUpRight size={14} /></a>
      </dd></Fragment>)}
    </dl>
    {!isUniversity && <ModelBenchmarkPanel records={benchmarksForModel(model)} />}
    {canRank(category) && <ModelColorSettings model={model} settings={colorSettings} />}
    {canRank(category) && (onSelect || category === "custom") && <div className={styles.controls}>
      {category === "custom" && <button id={`${prefix}-detail-edit`} type="button" className={styles.customToggle} onClick={() => onEdit(model)}><Pencil size={15} /> 编辑自建卡</button>}
      {onSelect && <button id={`${prefix}-detail-use`} type="button" className={styles.customToggle} onClick={() => onSelect(model)}><Plus size={15} /> 使用此预设</button>}
    </div>}
    {canRank(category) && !onSelect && <ModelLibraryRankingAdd model={model} />}
    </Fragment>}
  </section>;
}

export function ModelLibraryBrowser({ onSelect }: { onSelect: ((model: ModelPreset) => void) | null }) {
  const interactive = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const custom = useCustomModelLibrary();
  useCustomProviders();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [membership, setMembership] = useState<UniversityFilter>("all");
  const [view, setView] = useState<LibraryView>("objects");
  const [modelScope, setModelScope] = useState<PublisherScope>("vendors");
  const [browseMode, setBrowseMode] = useState<BrowseMode>("category");
  const [publisher, setPublisher] = useState("");
  const [dateKind, setDateKind] = useState<"all" | DateKind>("all");
  const [sourceScope, setSourceScope] = useState<SourceScope>("all");
  const [detail, setDetail] = useState<{ id: string; category: string } | null>(null);
  const [editing, setEditing] = useState<{ model: ModelPreset | null } | null>(null);
  const [editingProvider, setEditingProvider] = useState("");
  const [deleting, setDeleting] = useState<ModelPreset | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [customPending, setCustomPending] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const lastListView = useRef<{ top: number; trigger: string } | null>(null);
  const [returnModelId, setReturnModelId] = useState<string | null>(null);
  const modal = onSelect !== null;
  const scrollRoot = modal ? resultsRef : null;
  const categories = useMemo(() => {
    if (view === "objects") return [...MODEL_CATEGORIES, { id: "custom", label: "自建模型", models: custom.models }];
    return view === "evaluations" ? evaluationSections : [];
  }, [view, custom.models]);
  const firstParty = useMemo(() => new Set(categories.flatMap(section => section.models.filter(isFirstParty).map(modelIdentityKey))).size, [categories]);
  const publishers = useMemo(() => [...new Set(categories.flatMap(group => group.models.map(publisherName)))].sort((a,b) => a.localeCompare(b, "zh-Hans")), [categories]);
  const filters = useMemo(() => query.trim().toLowerCase().split(/\s+/).filter(Boolean), [query]);
  const sections = useMemo(() => {
    const visibleDocumented = new Set<string>();
    const broad = objectTypes.find(group => category === "type-" + group.id);
    return categories.filter(({ id }) => category === "all" || id === category || broad?.categories.includes(id)).map(section => ({
      ...section,
      models: section.models.filter(model => {
        const isUniversity = section.id === UNIVERSITY_CATEGORY;
        if (isUniversity && category === UNIVERSITY_CATEGORY && !universityMatchesMembership(model.name, membership)) return false;
        if (view === "objects" && category !== UNIVERSITY_CATEGORY) {
          if (modelScope === "posttrained" && (!modelTypes.has(section.id) || !isCompanyPostTraining(model))) return false;
          if (modelScope === "vendors" && modelTypes.has(section.id) && !isVendorModel(model)) return false;
        }
        if (browseMode === "publisher" && publisher && publisherName(model) !== publisher) return false;
        if (browseMode === "date" && dateKind !== "all" && !browseDate(model, dateKind)) return false;
        if (sourceScope === "first-party" && (!isFirstParty(model) || visibleDocumented.has(modelIdentityKey(model)))) return false;
        const members = model.family ? [model, ...model.family.variants] : [model];
        if (sourceScope === "openrouter" && !model.references?.endpoints?.length) return false;
        if (sourceScope === "historical" && !model.references?.historical) return false;
        if (sourceScope === "omnidoc" && !model.references?.omniDoc) return false;
        if (sourceScope === "measured" && (isUniversity || !members.some(item => benchmarksForModel(item).length))) return false;
        if (filters.length) {
          const text = [catalogDisplayName(model), model.name, catalogPublisherLabel(model), model.provider, publisherName(model), model.timelineDate?.value, model.keywords, model.note, model.details?.version,
            model.details?.facts?.map(fact => fact.value).join(" "),
            ...members.flatMap(item => {
              const { summary, useCase } = modelDescription(item, descriptionOverrideFor(custom.descriptions, item.id));
              return [summary, useCase];
            }),
            ...(model.references?.endpoints?.map(item => item.details?.version) ?? []),
            ...(model.references?.releases?.map(item => item.name) ?? []),
            model.references?.historical?.keywords, model.references?.omniDoc?.name,
            ...(isUniversity ? [] : members.flatMap(item => benchmarksForModel(item).map(record => record.title)))].join(" ").toLowerCase();
          if (!filters.every(filter => text.includes(filter))) return false;
        }
        if (sourceScope === "first-party") visibleDocumented.add(modelIdentityKey(model));
        return true;
      }),
    })).filter(({ models }) => models.length > 0);
  }, [categories, category, membership, filters, sourceScope, browseMode, publisher, dateKind, view, modelScope, custom.descriptions]);
  const groups = useMemo(() => browseGroups(sections, browseMode, dateKind), [sections, browseMode, dateKind]);
  const resultCount = sections.reduce((count, section) => count + section.models.length, 0);
  const detailSection = detail && categories.find(section => section.id === detail.category);
  const detailModel = detailSection && detailSection.models.find(model => model.id === detail?.id);
  const detailId = detailModel?.id;
  const editingBrand = providerBrand(editingProvider.trim());

  useLayoutEffect(() => {
    if (detailId) {
      if (!modal) window.scrollTo({ top: 0, behavior: "instant" });
      document.getElementById(`${prefix}-detail-back`)?.focus({ preventScroll: true });
      return;
    }
    const restore = lastListView.current;
    if (editing || !restore) return;
    lastListView.current = null;
    if (modal) resultsRef.current?.scrollTo({ top: restore.top, behavior: "instant" });
    else window.scrollTo({ top: restore.top, behavior: "instant" });
    resultsRef.current?.querySelector<HTMLElement>(`[data-testid="${CSS.escape(restore.trigger)}"]`)?.focus({ preventScroll: true });
  }, [detailId, editing, modal]);

  function showEditor(model: ModelPreset | null) {
    setError("");
    setNotice("");
    setDetail(null);
    setEditing({ model });
    setEditingProvider(model?.provider ?? "");
  }

  function showDetail(model: ModelPreset, section: string, trigger: string) {
    setReturnModelId(model.id);
    lastListView.current = { top: modal ? resultsRef.current?.scrollTop ?? 0 : window.scrollY, trigger };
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
      lastListView.current = null;
      resultsRef.current?.scrollTo({ top: 0, behavior: "instant" });
      setQuery("");
      setCategory("custom");
      setView("objects");
      setBrowseMode("category");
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

  if (detailModel && detailSection) return <CardDetails key={detailModel.id} card={{ model: detailModel, category: detailSection.id, categoryLabel: detailSection.label }} colorSettings={custom}
    descriptions={custom.descriptions} onBack={() => setDetail(null)} onSelect={onSelect} onEdit={showEditor} />;

  const viewNavigation = <nav className={styles.catalogViews} aria-label="资料视图">
    {libraryViews.filter(item => !modal || item.id !== "providers").map(item =>
      <button type="button" key={item.id} id={`${prefix}-view-${item.id}`} disabled={!interactive}
        className={motion.interactivePill}
        aria-pressed={view === item.id} onClick={() => {
          if (item.id === view) return;
          setView(item.id); setCategory("all"); setSourceScope("all"); setPublisher(""); setDateKind("all"); setEditing(null);
          scrollRoot?.current?.scrollTo({ top: 0 });
        }}>{item.label}</button>)}
  </nav>;

  if (!modal && view === "providers") return <>
    {viewNavigation}
    <div className={`${styles.providerPanel} ${motion.panelSwitch}`}>
      <ProviderLibraryPanel
        onBrowseModels={(providerName) => {
          setView("objects");
          const university = universityByName(providerName);
          setCategory(university ? UNIVERSITY_CATEGORY : "all");
          setQuery(providerName);
          if (university) {
            setMembership("all");
            setBrowseMode("category");
            setSourceScope("all");
            const card = MODEL_CATEGORIES.find(section => section.id === UNIVERSITY_CATEGORY)?.models.find(model => model.name === providerName);
            if (card) showDetail(card, UNIVERSITY_CATEGORY, `studio-model-detail-${card.id}`);
          }
        }}
      />
    </div>
  </>;

  return <>
    {viewNavigation}
    <div className={styles.filters} inert={!interactive} aria-busy={!interactive}>
      <label className={styles.search}>
        <Search size={17} aria-hidden="true" />
        <input id={`${prefix}-search`} disabled={!interactive} aria-label={category === UNIVERSITY_CATEGORY ? UNIVERSITY_SEARCH_HINT : "搜索模型名称、厂商、版本或用途"} type="search" value={query}
          placeholder={category === UNIVERSITY_CATEGORY ? UNIVERSITY_SEARCH_HINT : "搜索模型、厂商、高校或评测"} onChange={event => {
            setQuery(event.target.value);
            scrollRoot?.current?.scrollTo({ top: 0, behavior: "instant" });
          }} autoFocus={modal && returnModelId === null} />
      </label>
      <select id={`${prefix}-browse-mode`} disabled={!interactive} aria-label="浏览方式" value={browseMode} onChange={event => {
        const next = event.target.value;
        setBrowseMode(next === "publisher" || next === "date" ? next : "category");
        scrollRoot?.current?.scrollTo({ top: 0, behavior: "instant" });
      }}>
        <option value="category">按类别</option><option value="publisher">按厂商</option><option value="date">按日期</option>
      </select>
      {view === "objects" && category !== UNIVERSITY_CATEGORY && <select id={`${prefix}-model-scope`} disabled={!interactive} aria-label="模型收录范围" value={modelScope}
        onChange={event => {
          const next = event.target.value;
          setModelScope(next === "posttrained" || next === "all" ? next : "vendors");
          scrollRoot?.current?.scrollTo({ top: 0 });
        }}>
        <option value="vendors">厂商模型（含公司后训练）</option>
        <option value="posttrained">只看已核实的公司后训练</option>
        <option value="all">全部模型（含社区微调）</option>
      </select>}
      {browseMode === "publisher" && <select id={`${prefix}-publisher`} aria-label="筛选厂商或发布方" value={publisher}
        onChange={event => { setPublisher(event.target.value); scrollRoot?.current?.scrollTo({ top: 0 }); }}>
        <option value="">全部厂商与发布方</option>
        {publishers.map(name => <option key={name} value={name}>{name}</option>)}
      </select>}
      {browseMode === "date" && <select id={`${prefix}-date-kind`} aria-label="筛选日期口径" value={dateKind}
        onChange={event => { const kind = event.target.value; setDateKind(Object.hasOwn(dateLabels, kind) ? kind as DateKind : "all"); scrollRoot?.current?.scrollTo({ top: 0 }); }}>
        <option value="all">全部日期口径</option>
        {Object.entries(dateLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>}
      {categories.length > 1 && <select id={`${prefix}-category`} disabled={!interactive} aria-label="条目类别" value={category} onChange={event => {
        const next = event.target.value;
        setCategory(next);
        if (next === UNIVERSITY_CATEGORY) {
          setBrowseMode("category");
          setSourceScope("all");
        }
        scrollRoot?.current?.scrollTo({ top: 0, behavior: "instant" });
      }}>
        <option value="all">全部类别</option>
        {view === "objects" && <option value={UNIVERSITY_CATEGORY}>{UNIVERSITY_LABEL}</option>}
        {view === "objects" ? objectTypes.map(group => <optgroup key={group.id} label={group.label}>
          <option value={"type-" + group.id}>{group.label} · 全部</option>
          {categories.filter(section => group.categories.includes(section.id)).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </optgroup>) : categories.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>}
      {category === UNIVERSITY_CATEGORY && <UniversityMembershipSelect id={`${prefix}-university-membership`} value={membership}
        onChange={value => { setMembership(value); scrollRoot?.current?.scrollTo({ top: 0 }); }} />}
      <select id={`${prefix}-source-scope`} disabled={!interactive} aria-label="资料范围" value={sourceScope}
        onChange={event => {
          const scope = event.target.value;
          setSourceScope(scope === "first-party" || scope === "measured" || scope === "omnidoc" || scope === "openrouter" || scope === "historical" ? scope : "all");
          scrollRoot?.current?.scrollTo({ top: 0, behavior: "instant" });
        }}>
        <option value="all">全部来源</option>
        <option value="first-party">有官方资料（{firstParty}）</option>
        {category !== UNIVERSITY_CATEGORY && <option value="measured">有评测记录</option>}
        {view === "objects" && category !== UNIVERSITY_CATEGORY && <>
          <option value="openrouter">来源 · OpenRouter</option><option value="historical">来源 · Open LLM Leaderboard</option>
          <option value="omnidoc">来源 · OmniDocBench</option>
        </>}
      </select>
      <button type="button" id={`${prefix}-custom-toggle`} className={`${styles.customToggle} ${motion.interactivePill}`}
        aria-expanded={editing !== null} aria-controls={editing ? `${prefix}-custom-form` : undefined}
        disabled={customPending || Boolean(custom.error)} onClick={() => editing ? setEditing(null) : showEditor(null)}><Plus size={15} aria-hidden="true" /> 新建模型卡</button>
    </div>
    <div className={styles.catalogBody} inert={!interactive} data-has-section-rail={!editing && sections.length > 0 ? "" : undefined}>
    <div ref={resultsRef} className={styles.results} id={`${prefix}-results`}>
      <p className={styles.inventory} id={`${prefix}-counts`}>{category === UNIVERSITY_CATEGORY ? universityCount(resultCount) : `${view === "objects" ? "当前对象" : "当前记录"} ${resultCount} 项`}
        {view === "evaluations" && ` · 历史模型快照 ${historicalCount} 个仓库`}</p>
      {(custom.error || error) && <p className={styles.error} role="alert">{error || custom.error}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {deleting && <div className={styles.confirmDelete} role="group" aria-label="确认删除自建模型卡">
        <p>从自建模型卡移除「{deleting.name}」？</p>
        <button type="button" id={`${prefix}-delete-cancel`} disabled={customPending} className={styles.customToggle} onClick={() => setDeleting(null)}>取消</button>
        <button type="button" id={`${prefix}-delete-confirm`} disabled={customPending} className={styles.customToggle} onClick={() => removeModel(deleting)}>移除</button>
      </div>}
      {editing && <form key={editing.model?.id ?? "new"} id={`${prefix}-custom-form`} className={`${styles.customForm} ${motion.detailReveal}`} onSubmit={saveModel}>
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
      {!editing && <div key={JSON.stringify([view, category, modelScope, browseMode, publisher, dateKind, sourceScope])} className={motion.gridSwitch}>
        {sections.length === 0 && <p className={styles.empty} role="status">
          {category === UNIVERSITY_CATEGORY ? "没有匹配的高校。" : category === "custom" && filters.length === 0 ? "还没有自建模型卡。" : "没有匹配的模型卡。"}
          {view === "objects" && category !== UNIVERSITY_CATEGORY && modelScope !== "all" && <button id={`${prefix}-search-all-models`} type="button" className={styles.customToggle}
            onClick={() => setModelScope("all")}>搜索全部模型（含社区微调）</button>}
        </p>}
        {groups.map(({ id, label, groups: subgroups }) => <section key={id}
          aria-labelledby={modelLibrarySectionId(id)} className={modal ? `${styles.section} ${styles.pickerSection}` : styles.section}>
          <h3 id={modelLibrarySectionId(id)}>{label}</h3>
          {subgroups.map(group => <Fragment key={group.label}>
            {group.label && <h4 className={styles.subgroup}>{group.label}</h4>}
            {Array.from({ length: Math.ceil(group.items.length / modelBlockSize) }, (_, block) =>
              <CatalogModelBlock key={block} returnModelId={returnModelId} showDate={browseMode === "date"} scrollRoot={scrollRoot} colors={custom.colors} descriptions={custom.descriptions} onSelect={onSelect}
                items={group.items.slice(block * modelBlockSize, (block + 1) * modelBlockSize)} onDetail={showDetail}
                onDelete={model => { setDeleting(model); setNotice(""); setError(""); }} />
            )}
          </Fragment>)}
        </section>)}
      </div>}
    </div>
    {!editing && groups.length > 0 && <ModelLibraryNavigator sections={groups} scrollRoot={scrollRoot} />}
    </div>
  </>;
}
