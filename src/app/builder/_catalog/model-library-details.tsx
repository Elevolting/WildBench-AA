import { useUnsavedWarning } from "../use-unsaved-warning";
import { changedCatalogField, type CatalogEditGuard } from "./catalog-edit-guard";
import { canRank, descriptionOverrideFor, isFirstParty, recordSectionIds } from "./model-library-filter";
import { modelBrand } from "../model-brand";
import { ModelAttributionMark } from "../model-attribution-mark";
import { catalogDisplayName, catalogPublisherLabel } from "../catalog-display-name";
import { modelLineage } from "../model-lineage";
import { Fragment, useRef, useState, type FormEvent } from "react";
import { splitModelLabel } from "../model-label";
import { benchmarksForModel } from "../model-benchmark-library";
import { ModelBenchmarkPanel } from "../model-benchmark-panel";
import { relatedOpenRouterEndpoints } from "../openrouter-directory";
import { ArrowLeft, ArrowUpRight, Pencil, Plus } from "lucide-react";
import { setModelDescriptionOverride, updateCustomModelDescription } from "../custom-models";
import { modelDescription, type ModelDescriptionOverride, type ModelDescriptionOverrides } from "./model-card-records";
import { modelColorOverride, saveModelColor, type ModelColorsSnapshot } from "../model-colors";
import { ModelLibraryRankingAdd } from "../model-library-ranking-add";
import type { ModelPreset } from "../model-preset-entries";
import { UNIVERSITY_CATEGORY } from "../university-entries";
import styles from "../model-library.module.css";
import motion from "../motion.module.css";

const prefix = "studio-model-library";
export { prefix as modelLibraryPrefix };

interface CatalogCard {
  model: ModelPreset;
  category: string;
  categoryLabel: string;
}

export function ModelColorFields({ modeId, inputId, customColor, baseColor, baseColorLabel, disabled }: {
  disabled?: boolean;
  modeId: string;
  inputId: string;
  customColor: string | undefined;
  baseColor: string;
  baseColorLabel: string;
}) {
  const initial = customColor ? "custom" : "provider";
  const [mode, setMode] = useState(initial);
  return <div className={styles.colorOptions}>
    <label htmlFor={modeId}>配色方式</label>
    <select name="colorMode" disabled={disabled} id={modeId} data-initial-mode={initial} value={mode} onChange={event => setMode(event.target.value)}>
      <option value="provider">{baseColorLabel}</option>
      <option value="custom">自定义</option>
    </select>
    {mode === "custom" && <label className={styles.colorPicker}>
      <input name="color" disabled={disabled} id={inputId} type="color" defaultValue={(customColor ?? baseColor).toLowerCase()} aria-label="自定义模型颜色" />
    </label>}
  </div>;
}

function ModelColorSettings({ model, settings, guard: { colorRef } }: { model: ModelPreset; settings: ModelColorsSnapshot; guard: CatalogEditGuard }) {
  const customColor = modelColorOverride(model, settings.colors);
  const { color: baseColor, colorSource: baseColorSource } = modelBrand(model);
  const resolved = (customColor ?? baseColor).toUpperCase();
  const baseColorLabel = baseColorSource === "provider" ? "厂商色" : "通用色";
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [draft, setDraft] = useState<{ original: string | undefined; base: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const original = draft ? draft.original : customColor;
  useUnsavedWarning(Boolean(draft) || pending);

  function reset() {
    setError("");
    setDraft(null);
    setRevision(value => value + 1);
  }

  async function write(color: string | null) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await saveModelColor(model, color, original);
      reset();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setPending(false);
    }
  }
  return <form ref={colorRef} className={styles.modelColorSettings} aria-busy={pending}
    onReset={event => { event.preventDefault(); reset(); }}
    onChange={event => {
      setDraft(changedCatalogField(event.currentTarget) ? { original, base: draft?.base ?? resolved } : null);
    }} onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void write(fields.get("colorMode") === "custom" ? String(fields.get("color")) : null);
    }}>
    <span className={styles.colorReadout} id={`${prefix}-detail-color`} data-model-color-source={customColor ? "custom" : baseColorSource}>
      <i aria-hidden="true" className={styles.swatch} style={{ backgroundColor: resolved }} />
      <code>{resolved}</code> · {customColor ? "自定义" : baseColorLabel}
    </span>
    <fieldset disabled={pending || Boolean(settings.error)} className={styles.colorControl}>
      <ModelColorFields key={JSON.stringify([original, revision])} modeId={`${prefix}-detail-color-mode`} inputId={`${prefix}-detail-color-custom`}
        customColor={original} baseColor={draft?.base ?? resolved} baseColorLabel={baseColorLabel} />
      <button id={`${prefix}-detail-color-save`} type="submit" className={styles.customToggle}>保存颜色</button>
      {draft && <button id={`${prefix}-detail-color-cancel`} type="reset" className={styles.customToggle}>取消改色</button>}
      {customColor && <button id={`${prefix}-detail-color-reset`} type="button" className={styles.customToggle} onClick={() => write(null)}>恢复{baseColorLabel}</button>}
    </fieldset>
    {(error || settings.error) && <p id={`${prefix}-detail-color-error`} role="alert" className={styles.error}>{error || settings.error}</p>}
  </form>;
}

function ModelDescriptionSettings({ model, override, isCustom, storageError, guard: { formRef, leaveForm: leave } }: {
  guard: CatalogEditGuard;
  model: ModelPreset;
  override: ModelDescriptionOverride | undefined;
  isCustom: boolean;
  storageError: string;
}) {
  const [editing, setEditing] = useState<{ model: ModelPreset; override: ModelDescriptionOverride | undefined } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const editButton = useRef<HTMLButtonElement>(null);
  const { summary, useCase } = modelDescription(model, override);

  const initial = editing && modelDescription(editing.model, editing.override);
  useUnsavedWarning(dirty || pending);

  function closeEditor() {
    setEditing(null);
    setDirty(false);
    setError("");
    editButton.current?.focus({ preventScroll: true });
  }

  async function saveDescription(description: ModelDescriptionOverride | null) {
    if (!editing || pending) return;
    setPending(true);
    setError("");
    try {
      if (isCustom && description) {
        await updateCustomModelDescription(editing.model, description);
      } else {
        await setModelDescriptionOverride(editing.model.id, description, editing.override);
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

  return <section aria-label="模型简介" onKeyDown={event => {
    if (!editing || event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (!pending) leave(closeEditor);
  }}>
    {(summary || useCase) && <dl className={styles.detailFacts}>
      {useCase && <><dt>用途</dt><dd id={`${prefix}-detail-use-case`}>{useCase}</dd></>}
      {summary && <><dt>简介</dt><dd id={`${prefix}-detail-summary`}>{summary}</dd></>}
    </dl>}
    <div className={styles.controls}>
      <button ref={editButton} id={`${prefix}-description-edit`} type="button" className={styles.customToggle}
        aria-expanded={Boolean(editing)} aria-controls={editing ? `${prefix}-description-form` : undefined}
        aria-disabled={pending} onClick={() => {
          if (pending) return;
          if (editing) leave(closeEditor);
          else setEditing({ model, override });
        }}><Pencil size={15} aria-hidden="true" /> 编辑简介</button>
    </div>
    {editing && <form ref={formRef} id={`${prefix}-description-form`} className={`${styles.customForm} ${motion.detailReveal}`} aria-busy={pending}
      onChange={event => setDirty(Boolean(changedCatalogField(event.currentTarget)))} onSubmit={handleSubmit}>
      <label htmlFor={`${prefix}-description-use-case`}>用途</label>
      <input id={`${prefix}-description-use-case`} name="useCase" defaultValue={initial?.useCase} disabled={pending} autoFocus />
      <label htmlFor={`${prefix}-description-summary`}>简介</label>
      <textarea id={`${prefix}-description-summary`} name="summary" rows={3} defaultValue={initial?.summary} disabled={pending} />
      <div className={styles.controls}>
        <button type="submit" id={`${prefix}-description-save`} className={styles.customToggle} disabled={pending || Boolean(storageError)}>保存简介</button>
        {editing.override && <button type="button" id={`${prefix}-description-reset`} className={styles.customToggle}
          disabled={pending || Boolean(storageError)} onClick={() => leave(() => void saveDescription(null))}>恢复默认</button>}
        <button type="button" id={`${prefix}-description-cancel`} className={styles.customToggle} disabled={pending} onClick={() => leave(closeEditor)}>取消</button>
      </div>
      {(error || storageError) && <p role="alert" className={styles.error}>{error || storageError}</p>}
    </form>}
  </section>;
}

export function ModelLibraryDetails({ card, settings, onBack, onSelect, onEdit, guard, removed, variantId, onVariant }: {
  variantId: string;
  onVariant: (id: string) => void;
  guard: CatalogEditGuard;
  removed: boolean;
  card: CatalogCard;
  settings: ModelColorsSnapshot & { descriptions: ModelDescriptionOverrides };
  onBack: () => void;
  onSelect: ((model: ModelPreset) => void) | null;
  onEdit: (model: ModelPreset) => void;
}) {
  const { model: parent, category, categoryLabel } = card;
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
      <button id={`${prefix}-detail-back`} type="button" className={styles.customToggle} onClick={() => guard.leave(onBack)}><ArrowLeft size={16} /> 返回预设库</button>
      {category === "custom" && <span className={styles.sourceBadge}>自建卡</span>}
    </div>
    <div className={styles.detailIdentity}>
      <ModelAttributionMark model={model} size={36} />
      <div><h2 id={`${prefix}-detail-title`}>{catalogDisplayName(variant ?? parent)}</h2><p>{!isUniversity && `${catalogPublisherLabel(model)} · `}{categoryLabel}{modelBrand(model).sourceOnly && " · Hugging Face 来源标"}</p></div>
    </div>
    {family && <div className={styles.efforts} role="group" aria-label="思考强度">
      <strong>思考强度</strong>
      {family.base && <button type="button" className={motion.interactivePill} aria-pressed={!variant} onClick={() => { if (variant) guard.leave(() => onVariant("")); }}>基础卡</button>}
      {family.variants.map(item => <button type="button" key={item.id} data-testid={`model-effort-${item.id}`}
        className={motion.interactivePill}
        aria-pressed={item.id === variantId} onClick={() => { if (item.id !== variantId) guard.leave(() => onVariant(item.id)); }}>{splitModelLabel(item.name).effort}</button>)}
    </div>}
    {removed && <p role="alert" id={`${prefix}-removed`} className={styles.error}>此卡已更名或移除。请复制需要的内容后返回列表。</p>}
    <ModelDescriptionSettings key={model.id} guard={guard} model={model} override={descriptionOverrideFor(settings.descriptions, model.id)}
      isCustom={category === "custom"} storageError={settings.error} />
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
    {canRank(category) && <ModelColorSettings key={model.id} model={model} settings={settings} guard={guard} />}
    {!removed && canRank(category) && (onSelect || category === "custom") && <div className={styles.controls}>
      {category === "custom" && <button id={`${prefix}-detail-edit`} type="button" className={styles.customToggle} onClick={() => guard.leave(() => onEdit(model))}><Pencil size={15} /> 编辑自建卡</button>}
      {onSelect && <button id={`${prefix}-detail-use`} type="button" className={styles.customToggle} onClick={() => guard.leave(() => onSelect(model))}><Plus size={15} /> 使用此预设</button>}
    </div>}
    {canRank(category) && !onSelect && <ModelLibraryRankingAdd key={`add-${model.id}`} model={model} removed={removed} guard={guard} />}
    </Fragment>}
    {guard.confirmation}
  </section>;
}
