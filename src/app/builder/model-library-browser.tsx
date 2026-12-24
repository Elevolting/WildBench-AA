"use client";

import type { CatalogSelect } from "./_catalog/participant-member";
import { participantCatalogKind } from "./_catalog/model-library-filter";
import { JoinedCatalogControls } from "./joined-catalog-controls";
import { useUnsavedWarning } from "./use-unsaved-warning";
import { changedCatalogField, useDescriptionGuard, type CatalogEditGuard } from "./_catalog/catalog-edit-guard";
import { CatalogModelBlock, createCatalogObserver } from "./_catalog/model-library-block";
import { combinationEvidenceLinks, type CombinationEvidenceLink } from "./_catalog/combination-evidence-links";
import { archivedFallbackQueryNotice, catalogIdentityNotice, catalogSearchIndex, filterCatalog, isFirstParty, libraryPublisher, objectTypes, searchCatalog } from "./_catalog/model-library-filter";
import { useModelLibraryPosition } from "./_catalog/use-model-library-position";
import { initialCatalogSearch, useCatalogHistory, type CatalogSearch } from "./_catalog/use-catalog-history";
import { useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { browseGroups, catalogBlocks, catalogPublishers, dateLabels, type DateKind } from "./catalog-browse-groups";
import { Plus, Search } from "lucide-react";
import { useCustomProviders } from "./custom-logos";
import { ActionDownload } from "./_catalog/action-backups";
import type { ActionFile, ActionSource } from "./_catalog/action-recovery";
import { actionSource, prepareAction, addCustomModel, deleteCustomModel, updateCustomModel, useCustomModelLibrary } from "./custom-models";
import { modelColorOverride, modelIdentityKey } from "./_catalog/model-card-records";
import { ModelLibraryNavigator, modelLibrarySectionId } from "./model-library-navigator";
import { MODEL_CATEGORIES, RECORD_CATEGORIES } from "./model-preset-catalog";
import type { ModelPreset } from "./model-preset-entries";
import { providerBrand } from "./model-ranking";
import { ProviderCapsuleField } from "./provider-capsule-picker";
import { ProviderLibraryPanel, type ProviderLibraryExit } from "./provider-library-modal";
import { UNIVERSITY_CATEGORY, UNIVERSITY_SEARCH_HINT, UNIVERSITY_LABEL, universityByName, universityCount } from "./university-entries";
import { UniversityMembershipSelect } from "./university-membership-select";
import { ModelColorFields, ModelLibraryDetails, modelLibraryPrefix as prefix } from "./_catalog/model-library-details";
import styles from "./model-library.module.css";
import motion from "./motion.module.css";

const subscribeHydration = () => () => {};
const historicalCount = RECORD_CATEGORIES.find(category => category.id === "historical")!.models.length;
const libraryViews = [
  { id: "objects", label: "模型库" },
  { id: "providers", label: "厂商与图标库" },
  { id: "evaluations", label: "评测记录" },
] as const;
const evaluationSections = RECORD_CATEGORIES.filter(section => !["openrouter", "release-history"].includes(section.id));

function catalogSections(view: CatalogSearch["view"], custom: ModelPreset[]) {
  if (view === "objects") return [...MODEL_CATEGORIES, { id: "custom", label: "自建模型", models: custom }];
  return view === "evaluations" ? evaluationSections : [];
}

export function ModelLibraryBrowser({ onSelect, pickerGuard, participantOnly=false }: {
  onSelect: CatalogSelect | null;
  participantOnly?:boolean;
  pickerGuard?: CatalogEditGuard;
}) {
  const interactive = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const pageGuard = useDescriptionGuard();
  const providerPanel = useRef<ProviderLibraryExit>(null);
  const guard = pickerGuard ?? pageGuard;
  const { formRef, confirmation, leave } = guard;
  const custom = useCustomModelLibrary();
  const providers = useCustomProviders();
  const [search, setCurrentSearch] = useState(initialCatalogSearch);
  const { query, category, membership, view, modelScope, browseMode, publisher, dateKind, sourceScope } = search;
  const variants = useRef(new Map<string, string>());
  const [variantId, setVariantId] = useState("");
  const [detail, setDetail] = useState<{ original: ModelPreset; category: string } | null>(null);
  const [editing, setEditing] = useState<{ model: ModelPreset | null; color: string | undefined; source: ActionSource | null; file?: ActionFile } | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [editingProvider, setEditingProvider] = useState("");
  const [deleting, setDeleting] = useState<{ model: ModelPreset; source: ActionSource | null; file?: ActionFile } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [customPending, setCustomPending] = useState(false);
  useUnsavedWarning(customPending || (editing !== null && (formDirty || editingProvider !== (editing.model?.provider ?? ""))));
  const modal = onSelect !== null;
  const categories = useMemo(() => participantOnly?catalogSections("objects",[]).filter(s=>participantCatalogKind(s.id)):catalogSections(view, custom.models), [view, custom.models,participantOnly]);
  const firstParty = useMemo(() => new Set(categories.flatMap(section => section.models.filter(isFirstParty).map(modelIdentityKey))).size, [categories]);
  const publishers = useMemo(() => browseMode === "publisher" ? catalogPublishers(categories) : [], [browseMode, categories]);
  const filters = useMemo(() => query.trim().toLowerCase().split(/\s+/).filter(Boolean), [query]);
  const searching = filters.length > 0;
  const filtered = useMemo(() => filterCatalog(categories, {
    category, membership, sourceScope, browseMode, publisher, dateKind, view, modelScope,
  }), [categories, category, membership, sourceScope, browseMode, publisher, dateKind, view, modelScope]);
  const index = useMemo(() => searching ? catalogSearchIndex(filtered, custom.descriptions, providers) : null,
    [filtered, custom.descriptions, providers, searching]);
  const unsearched = useMemo(() => {
    const sections = searchCatalog(filtered, sourceScope, null, []);
    return { sections, groups: browseGroups(sections, browseMode, dateKind) };
  }, [filtered, sourceScope, browseMode, dateKind]);
  const { sections, groups } = useMemo(() => {
    if (!filters.length) return unsearched;
    const sections = searchCatalog(filtered, sourceScope, index, filters);
    return { sections, groups: browseGroups(sections, browseMode, dateKind) };
  }, [filtered, sourceScope, index, filters, unsearched, browseMode, dateKind]);
  const blocks = useMemo(() => groups.map(({ id, label, groups }) => ({
    id, label, pages: catalogBlocks(groups),
  })), [groups]);
  const resultCount = sections.reduce((count, section) => count + section.models.length, 0);
  const identityNotice = view==="objects" || view==="evaluations"
    ? archivedFallbackQueryNotice(filters) || (view==="objects" ? catalogIdentityNotice(filters,sections) : "") : "";
  const detailSection = detail && categories.find(section => section.id === detail.category);
  const liveModel = detailSection && detailSection.models.find(model => model.id === detail?.original.id);
  const detailModel = liveModel ?? detail?.original;
  const detailId = detailModel?.id;
  const shownId=detailModel?.family?.variants.find(v=>v.id===variantId)?.id ?? detailModel?.family?.base?.id ?? detailId;
  const evidenceLinks=useMemo(()=>!modal && !participantOnly && liveModel && detailSection && shownId ?
    combinationEvidenceLinks(detailSection.id,shownId,MODEL_CATEGORIES):[],[modal,participantOnly,liveModel,detailSection,shownId]);
  const editingBrand = providerBrand(editingProvider.trim());

  const filterKey = JSON.stringify([
    view, category, category === UNIVERSITY_CATEGORY ? membership : "all", modelScope, browseMode,
    browseMode === "publisher" ? publisher : "", browseMode === "date" ? dateKind : "all", sourceScope,
  ]);
  const { resultsRef, rememberFilters, markSearchEdit, rememberDetail, restoreDetail, forgetDetail, returnModelId } =
    useModelLibraryPosition(modal, detailId, Boolean(editing), filterKey, searching);
  const scrollRoot = modal ? resultsRef : null;
  const firstCard = returnModelId ?? (interactive ? groups[0]?.groups[0]?.items[0]?.model.id : null);
  const observe = useMemo(() => createCatalogObserver(), []);

  const history = useCatalogHistory(interactive && !modal,
    () => customPending || [formRef.current, guard.colorRef.current, guard.scoreRef.current].some(form => form?.getAttribute("aria-busy") === "true"),
    entry => {
      setCurrentSearch(entry.search);
      setEditing(null);
      setDeleting(null);
      setError("");
      if (entry.position) restoreDetail(entry.position);
      else forgetDetail();
      if (entry.page === "list") {
        setDetail(null);
        setNotice("");
        return;
      }
      const section = catalogSections(entry.search.view, custom.models).find(group => group.id === entry.section);
      const original = section?.models.find(item => item.id === entry.position.modelId);
      setNotice(original ? "" : "原卡已更名或移除，请从列表重新选择。");
      setDetail(original ? { original, category: entry.section } : null);
      setVariantId(entry.variant);
    });

  function setSearch(next: CatalogSearch) {
    history.rememberList(next, null);
    setCurrentSearch(next);
  }

  function updateSearch(change: Partial<CatalogSearch>) {
    setSearch({ ...search, ...change });
  }

  function closeDetail() {
    history.returnToList(() => setDetail(null));
  }

  function chooseVariant(id: string) {
    if (detailId) variants.current.set(detailId, id);
    history.choose(id);
    setVariantId(id);
  }

  function showEditor(model: ModelPreset | null, source: ActionSource | null = null) {
    setError("");
    setNotice("");
    setDetail(null);
    setFormDirty(false);
    setDeleting(null);
    setEditing({ model, source, color: model ? modelColorOverride(model, custom.colors) : undefined });
    setEditingProvider(model?.provider ?? "");
  }

  function showDetail(model: ModelPreset, section: string, trigger: string, list?: CatalogSearch) {
    const position = rememberDetail(model.id, trigger);
    const selected = variants.current.get(model.id) ?? "";
    history.open(list ?? search, section, position, selected);
    setVariantId(selected);
    setError("");
    setNotice("");
    setEditing(null);
    setDetail({ original: model, category: section });
  }

  function followEvidence(link:CombinationEvidenceLink) {
    if(modal||participantOnly||!detailSection||!detailId||!evidenceLinks.includes(link))return;
    const next:CatalogSearch={...initialCatalogSearch,view:link.view,category:link.section,modelScope:"all"};
    const position={modelId:link.parent.id,trigger:"studio-model-detail-"+link.parent.id,offset:0};
    if(!history.followEvidence({section:detailSection.id,modelId:detailId,variant:variantId},next,link.section,position,link.variantId))return;
    setCurrentSearch(next); setDetail({original:link.parent,category:link.section}); setVariantId(link.variantId);
    setNotice(""); setError("");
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
      if (previous) {
        const file = prepareAction(editing.source, { kind: "edit", input }, editing.file);
        setEditing({ ...editing, file });
        await updateCustomModel(previous, editing.color, input, file);
      } else await addCustomModel(input);
      forgetDetail();
      resultsRef.current?.scrollTo({ top: 0, behavior: "instant" });
      setSearch({ ...initialCatalogSearch, category: "custom" });
      setEditing(null);
      setError("");
      setNotice(previous ? "已更新自建模型卡。" : "已保存自建模型卡。");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setCustomPending(false);
    }
  }

  async function removeModel() {
    if (customPending || !deleting) return;
    const { model, source } = deleting;
    setCustomPending(true);
    try {
      const file = prepareAction(source, { kind: "remove" }, deleting.file);
      setDeleting({ ...deleting, file });
      await deleteCustomModel(model, file);
      setDeleting(null);
      setError("");
      setNotice(`已从自建模型卡移除「${model.name}」。`);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setCustomPending(false);
    }
  }

  if (detailModel && detailSection) return <>
    {!modal && <JoinedCatalogControls disabled />}
    <ModelLibraryDetails key={detailModel.id} guard={guard} removed={!liveModel} card={{ model: detailModel, category: detailSection.id, categoryLabel: detailSection.label }} settings={custom}
    onBack={closeDetail} evidenceLinks={evidenceLinks} onEvidence={followEvidence}
    evidenceCurrent={()=>history.evidenceCurrent({section:detailSection.id,modelId:detailModel.id,variant:variantId})} variantId={variantId} onVariant={chooseVariant} onSelect={onSelect} participantOnly={participantOnly} onEdit={model => {
      const source = actionSource(model);
      history.returnToList(() => showEditor(model, source));
    }} />
  </>;

  const viewNavigation = <nav className={styles.catalogViews} aria-label="资料视图">
    {libraryViews.filter(item => participantOnly?item.id==="objects":!modal || item.id !== "providers").map(item =>
      <button type="button" key={item.id} id={`${prefix}-view-${item.id}`} disabled={!interactive}
        className={motion.interactivePill}
        aria-pressed={view === item.id} onClick={() => {
          if (item.id === view) return;
          const requestLeave = providerPanel.current?.leave ?? leave;
          requestLeave(() => {
            scrollRoot?.current?.scrollTo({ top: 0 });
            forgetDetail();
            updateSearch({ view: item.id, category: "all", sourceScope: "all", publisher: "", dateKind: "all" });
            setEditing(null);
          });
        }}>{item.label}</button>)}
  </nav>;

  if (!modal && view === "providers") return <>
    {viewNavigation}
    {!modal && <JoinedCatalogControls disabled={customPending || !!editing || !!deleting} />}
    <div className={`${styles.providerPanel} ${motion.panelSwitch}`}>
      <ProviderLibraryPanel ref={providerPanel}
        onBrowseModels={(providerName) => {
          forgetDetail();
          if (!universityByName(providerName)) {
            setSearch({ ...initialCatalogSearch, publisher: libraryPublisher(providerName), browseMode: "publisher", modelScope: "all" });
            return;
          }
          const next = { ...initialCatalogSearch, category: UNIVERSITY_CATEGORY, query: providerName };
          setCurrentSearch(next);
          const card = MODEL_CATEGORIES.find(section => section.id === UNIVERSITY_CATEGORY)?.models.find(model => model.name === providerName);
          if (card) showDetail(card, UNIVERSITY_CATEGORY, `studio-model-detail-${card.id}`, next);
        }}
      />
    </div>
  </>;

  return <>
    {viewNavigation}
    {!modal && <JoinedCatalogControls disabled={customPending || !!editing || !!deleting} />}
    <div className={styles.filters} onChangeCapture={rememberFilters} inert={!interactive} aria-busy={!interactive}>
      <label className={styles.search}>
        <Search size={17} aria-hidden="true" />
        <input id={`${prefix}-search`} disabled={!interactive} aria-label={category === UNIVERSITY_CATEGORY ? UNIVERSITY_SEARCH_HINT : "搜索模型名称、厂商、版本或用途"} type="search" value={query}
          placeholder={category === UNIVERSITY_CATEGORY ? UNIVERSITY_SEARCH_HINT : "搜索模型、厂商、高校或评测"}
          onChange={event => {
            const next = event.currentTarget.value;
            if (next === query) return;
            markSearchEdit();
            updateSearch({ query: next });
          }} autoFocus={modal && returnModelId === null} />
      </label>
      <select id={`${prefix}-browse-mode`} disabled={!interactive} aria-label="浏览方式" value={browseMode} onChange={event => {
        const next = event.target.value;
        updateSearch({ browseMode: next === "publisher" || next === "date" ? next : "category" });
      }}>
        <option value="category">按类别</option><option value="publisher">按厂商</option><option value="date">按日期</option>
      </select>
      {view === "objects" && category !== UNIVERSITY_CATEGORY && <select id={`${prefix}-model-scope`} disabled={!interactive} aria-label="模型收录范围" value={modelScope}
        onChange={event => {
          const next = event.target.value;
          updateSearch({ modelScope: next === "posttrained" || next === "all" ? next : "vendors" });
        }}>
        <option value="vendors">厂商模型（含公司后训练）</option>
        <option value="posttrained">只看已核实的公司后训练</option>
        <option value="all">全部模型（含社区微调）</option>
      </select>}
      {browseMode === "publisher" && <select id={`${prefix}-publisher`} aria-label="筛选厂商或发布方" value={publisher}
        onChange={event => updateSearch({ publisher: event.target.value })}>
        <option value="">全部厂商与发布方</option>
        {publisher && !publishers.includes(publisher) && <option value={publisher}>{publisher} · 0 项</option>}
        {publishers.map(name => <option key={name} value={name}>{name}</option>)}
      </select>}
      {browseMode === "date" && <select id={`${prefix}-date-kind`} aria-label="筛选日期口径" value={dateKind}
        onChange={event => { const kind = event.target.value; updateSearch({ dateKind: Object.hasOwn(dateLabels, kind) ? kind as DateKind : "all" }); }}>
        <option value="all">全部日期口径</option>
        {Object.entries(dateLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>}
      {categories.length > 1 && <select id={`${prefix}-category`} disabled={!interactive} aria-label="条目类别" value={category} onChange={event => {
        const next = event.target.value;
        updateSearch(next === UNIVERSITY_CATEGORY
          ? { category: next, browseMode: "category", sourceScope: "all" } : { category: next });
      }}>
        <option value="all">全部类别</option>
        {view === "objects" && <option value={UNIVERSITY_CATEGORY}>{UNIVERSITY_LABEL}</option>}
        {view === "objects" ? objectTypes.map(group => <optgroup key={group.id} label={group.label}>
          <option value={"type-" + group.id}>{group.label} · 全部</option>
          {categories.filter(section => group.categories.includes(section.id)).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </optgroup>) : categories.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>}
      {category === UNIVERSITY_CATEGORY && <UniversityMembershipSelect id={`${prefix}-university-membership`} value={membership}
        onChange={value => updateSearch({ membership: value })} />}
      <select id={`${prefix}-source-scope`} disabled={!interactive} aria-label="资料范围" value={sourceScope}
        onChange={event => {
          const scope = event.target.value;
          updateSearch({ sourceScope: scope === "first-party" || scope === "measured" || scope === "omnidoc" || scope === "openrouter" || scope === "historical" ? scope : "all" });
        }}>
        <option value="all">全部来源</option>
        <option value="first-party">有官方资料（{firstParty}）</option>
        {category !== UNIVERSITY_CATEGORY && <option value="measured">有评测记录</option>}
        {view === "objects" && category !== UNIVERSITY_CATEGORY && <>
          <option value="openrouter">来源 · OpenRouter</option><option value="historical">来源 · Open LLM Leaderboard</option>
          <option value="omnidoc">来源 · OmniDocBench</option>
        </>}
      </select>
      {!participantOnly && <button type="button" id={`${prefix}-custom-toggle`} className={`${styles.customToggle} ${motion.interactivePill}`}
        aria-expanded={editing !== null} aria-controls={editing ? `${prefix}-custom-form` : undefined}
        disabled={customPending || Boolean(custom.error)} onClick={() => editing ? leave(() => setEditing(null)) : showEditor(null)}><Plus size={15} aria-hidden="true" /> 新建模型卡</button>}
    </div>
    <div className={styles.catalogBody} inert={!interactive} data-has-section-rail={!editing && sections.length > 0 ? "" : undefined}>
    {!editing && groups.length > 0 && <ModelLibraryNavigator sections={groups} scrollRoot={scrollRoot} />}
    <div ref={resultsRef} className={styles.results} id={`${prefix}-results`}>
      <p className={styles.inventory} id={`${prefix}-counts`} role="status">{category === UNIVERSITY_CATEGORY ? universityCount(resultCount) : `${view === "objects" ? "当前对象" : "当前记录"} ${resultCount} 项`}
        {view === "evaluations" && ` · 历史模型快照 ${historicalCount} 个仓库`}</p>
      {!editing && identityNotice && <p className={styles.notice} id={`${prefix}-identity-search`} role="status">{identityNotice}</p>}
      {(custom.error || error) && <p className={styles.error} role="alert">{error || custom.error}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {deleting && <div className={styles.confirmDelete} role="group" aria-label="确认删除自建模型卡">
        <p>从自建模型卡移除「{deleting.model.name}」？</p>
        <button type="button" id={`${prefix}-delete-cancel`} disabled={customPending} className={styles.customToggle} onClick={() => setDeleting(null)}>取消</button>
        <button type="button" id={`${prefix}-delete-confirm`} disabled={customPending} className={styles.customToggle} onClick={() => void removeModel()}>{deleting.file ? "核对并重试移除" : "移除"}</button>
        {deleting.file?.issue && <ActionDownload file={deleting.file} />}
      </div>}
      {editing && <form ref={formRef} aria-busy={customPending}
        onChange={event => setFormDirty(Boolean(changedCatalogField(event.currentTarget)))} key={editing.model?.id ?? "new"} id={`${prefix}-custom-form`} className={`${styles.customForm} ${motion.detailReveal}`} onSubmit={saveModel}>
        <h3>{editing.model ? "编辑自建模型卡" : "新建模型卡"}</h3>
        <label htmlFor={`${prefix}-custom-name`}>模型 / Agent 名称</label>
        <input id={`${prefix}-custom-name`} disabled={customPending} name="name" required maxLength={120} defaultValue={editing.model?.name} />
        <label htmlFor={`${prefix}-custom-provider`}>厂商 / 图标</label>
        <ProviderCapsuleField id={`${prefix}-custom-provider`} name="provider" required maxLength={60}
          ariaLabel="模型卡厂商" defaultValue={editing.model?.provider} onChange={setEditingProvider} disabled={customPending} />
        <label htmlFor={`${prefix}-custom-version`}>版本（选填）</label>
        <input id={`${prefix}-custom-version`} disabled={customPending} name="version" defaultValue={editing.model?.details?.version} />
        <label htmlFor={`${prefix}-custom-purpose`}>用途（选填）</label>
        <input id={`${prefix}-custom-purpose`} disabled={customPending} name="purpose" defaultValue={editing.model?.details?.purpose} />
        <label htmlFor={`${prefix}-custom-description`}>说明（选填）</label>
        <textarea id={`${prefix}-custom-description`} disabled={customPending} name="description" rows={3} defaultValue={editing.model?.details?.description} />
        <label htmlFor={`${prefix}-custom-source`}>来源链接（选填）</label>
        <input id={`${prefix}-custom-source`} disabled={customPending} name="sourceUrl" type="url" placeholder="https://…" defaultValue={editing.model?.details?.sourceUrl} />
        <ModelColorFields disabled={customPending} modeId={`${prefix}-custom-color-mode`} inputId={`${prefix}-custom-color`}
          customColor={editing.color}
          baseColor={editingBrand.color} baseColorLabel={editingBrand.colorSource === "provider" ? "厂商色" : "通用色"} />
        <div className={styles.controls}>
          <button type="button" id={`${prefix}-custom-cancel`} className={styles.customToggle} disabled={customPending} onClick={() => leave(() => setEditing(null))}>取消</button>
          <button type="submit" id={`${prefix}-custom-save`} className={styles.customToggle} disabled={customPending || Boolean(custom.error)}>{editing.file ? "核对并保存模型卡" : "保存模型卡"}</button>
          {editing.file?.issue && <ActionDownload file={editing.file} />}
        </div>
      </form>}
      {/* Reset virtual blocks on entering/leaving search without replaying the
          category entrance. Real category, scope and grouping changes still animate. */}
      {!editing && <div key={filterKey} data-catalog-motion="" className={motion.gridSwitch} data-restoring={returnModelId ? "" : undefined}>
        <div key={searching ? "search" : "browse"} data-catalog-grid="">
          {sections.length === 0 && <p className={styles.empty} role="status">
            {category === UNIVERSITY_CATEGORY ? "没有匹配的高校。" : category === "custom" && filters.length === 0 ? "还没有自建模型卡。" : "没有匹配的模型卡。"}
            {view === "objects" && category !== UNIVERSITY_CATEGORY && modelScope !== "all" && <button id={`${prefix}-search-all-models`} type="button" className={styles.customToggle}
              onClick={() => { rememberFilters(); updateSearch({ modelScope: "all" }); }}>搜索全部模型（含社区微调）</button>}
          </p>}
          {blocks.map(({ id, label, pages }) => <section key={id}
            aria-labelledby={modelLibrarySectionId(id)} className={modal ? `${styles.section} ${styles.pickerSection}` : styles.section}>
            {modal ? <h3 tabIndex={-1} id={modelLibrarySectionId(id)}>{label}</h3>
              : <h2 tabIndex={-1} id={modelLibrarySectionId(id)}>{label}</h2>}
            {pages.map((groups, index) => <CatalogModelBlock key={index} observe={observe} initialCard={firstCard}
              groups={groups} showDate={browseMode === "date"} scrollRoot={scrollRoot} colors={custom.colors}
              descriptions={custom.descriptions} onSelect={onSelect} participantOnly={participantOnly} onDetail={showDetail}
              onDelete={model => { setDeleting({ model, source: actionSource(model) }); setNotice(""); setError(""); }} />)}
          </section>)}
        </div>
      </div>}
    </div>
    </div>
    {confirmation}
  </>;
}
