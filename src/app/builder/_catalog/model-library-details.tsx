import type { CatalogSelect } from "./participant-member";
import { forgetPair, readPairs, stagePair, verifyPair, type PairFile } from "./pair-recovery";
import { commitDescription, commitPair, commitPurpose, useCatalogState } from "../joined-catalog";
import { forgetPurpose, persistPurpose, readPurposes, restorePurpose, type PurposeFile } from "./purpose-recovery";
import { stagePurpose, type PurposeIntent, type PurposeSource } from "./purpose-intent";
import { downloadJson } from "../download-json";
import { saveFeedback } from "../save-feedback";
import { descriptionDraft, descriptionHash, forgetDescription, readDescriptions, stageDescription,
  verifyDescription, type DescriptionFile } from "./description-recovery";
import { useUnsavedWarning } from "../use-unsaved-warning";
import { changedCatalogField, type CatalogEditGuard } from "./catalog-edit-guard";
import { createUseCaseEnterGuard } from "./description-enter";
import { archivedFallbackRecordNotice, canRank, descriptionOverrideFor, isFirstParty, participantCatalogKind, recordSectionIds } from "./model-library-filter";
import type { CombinationEvidenceLink } from "./combination-evidence-links";
import { combinationObservationsForCard } from "../public-combination-observations";
import { modelBrand } from "../model-brand";
import { ModelAttributionMark } from "../model-attribution-mark";
import { catalogDisplayName, catalogPublisherLabel } from "../catalog-display-name";
import { modelLineage } from "../model-lineage";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { splitModelLabel } from "../model-label";
import { benchmarksForModel, isEndpointRecord, usageStatisticsForModel } from "../model-benchmark-library";
import { astraReferenceForCard } from "../astra-standard-observations";
import { AstraObservationPanel } from "./astra-observation-panel";
import { AstraArchivedPanel } from "./astra-archived-panel";
import { EndpointModelReferences, ModelBenchmarkPanel, ModelUsageReferences } from "../model-benchmark-panel";
import { relatedOpenRouterEndpoints } from "../openrouter-directory";
import { ArrowLeft, ArrowUpRight, Pencil, Plus } from "lucide-react";
import { ActionDownload } from "./action-backups";
import type { ActionFile, ActionSource } from "./action-recovery";
import { actionSource, prepareAction, setModelDescriptionOverride, updateCustomModelDescription } from "../custom-models";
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
  const [draft, setDraft] = useState<{ original: string | undefined; base: string; source: ActionSource | null } | null>(null);
  const [file, setFile] = useState<ActionFile>();
  const [revision, setRevision] = useState(0);
  const original = draft ? draft.original : customColor;
  useUnsavedWarning(Boolean(draft) || pending);

  function reset() {
    setError("");
    setDraft(null);
    setFile(undefined);
    setRevision(value => value + 1);
  }

  async function write(color: string | null) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const next = model.id.startsWith("custom:") ? prepareAction(draft ? draft.source : file?.entry ?? actionSource(model),
        { kind: "color", color }, file) : undefined;
      setFile(next);
      await saveModelColor(model, color, original, next);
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
      setDraft(changedCatalogField(event.currentTarget) ? { original, base: draft?.base ?? resolved, source: draft ? draft.source : file?.entry ?? actionSource(model) } : null);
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
    {file?.issue && <ActionDownload file={file} />}
    {(error || settings.error) && <p id={`${prefix}-detail-color-error`} role="alert" className={styles.error}>{error || settings.error}</p>}
  </form>;
}

function descriptionFacts({summary,useCase}:ReturnType<typeof modelDescription>){
  return (summary || useCase) ? <dl className={styles.detailFacts}>
    {useCase && <><dt>用途</dt><dd id={`${prefix}-detail-use-case`}>{useCase}</dd></>}
    {summary && <><dt>简介</dt><dd id={`${prefix}-detail-summary`}>{summary}</dd></>}
  </dl> : null;
}

function ModelDescriptionSettings({ model, override, isCustom, page, storageError, guard: { formRef, leaveForm: leave } }: {
  guard: CatalogEditGuard;
  model: ModelPreset;
  override: ModelDescriptionOverride | undefined;
  isCustom: boolean;
  page: boolean;
  storageError: string;
}) {
  const [editing, setEditing] = useState<{
    model: ModelPreset; override: ModelDescriptionOverride | undefined; file?: DescriptionFile; pair?: PairFile;
    migrated?: ActionSource; submitted?: ActionFile;
    source?: PurposeSource; purpose?: PurposeIntent; purposeFile?: PurposeFile; purposeIssue?: string;
  } | null>(null);
  const catalog = useCatalogState();
  const library = page && isCustom && !override && catalog && !catalog.batch &&
    catalog.modelId === "workspace-models" && catalog.version > 0 ? catalog.library : "";
  const [records, setRecords] = useState<{
    library: string; cardId: string; hash: string; files: DescriptionFile[]; issue: string;
    purposes: ReturnType<typeof readPurposes>; pairs: ReturnType<typeof readPairs>;
  }>();
  useEffect(() => {
    if (!library) return;
    let live = true;
    void descriptionHash(model.id).then(hash => {
      if (live) setRecords({ library, cardId: model.id, hash, ...readDescriptions(library, hash),
        purposes: readPurposes(library, hash), pairs: readPairs(library, hash) });
    }, () => {
      if (live) setRecords({ library, cardId: model.id, pairs: { files: [], issue: "" }, purposes: { files: [], issue: "" }, hash: "", files: [], issue: "不能校验本机暂存，关闭前请下载未保存稿。" });
    });
    return () => { live = false; };
  }, [library, model.id]);
  const scope = library && records?.library === library && records.cardId === model.id ? records : undefined;
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const editButton = useRef<HTMLButtonElement>(null);
  const enter = useRef(createUseCaseEnterGuard<Element>());
  const { summary, useCase } = modelDescription(model, override);

  const initial = editing && modelDescription(editing.model, editing.override);
  const feedback = saveFeedback(pending ? "saving" : !scope ? "loading" :
    error || storageError || scope.issue || scope.purposes.issue || scope.pairs.issue ? "failed" : "saved", {
    draft: dirty, review: Boolean(editing?.purpose || editing?.file || editing?.pair ||
      scope?.files.length || scope?.purposes.files.length || scope?.pairs.files.length),
  });
  useUnsavedWarning(dirty || pending || !!editing?.purpose || !!editing?.pair);

  function closeEditor(restoreFocus = true) {
    setEditing(null);
    setDirty(false);
    setError("");
    if (restoreFocus) editButton.current?.focus({ preventScroll: true });
  }

  async function saveDescription(description: ModelDescriptionOverride | null) {
    if (!editing || pending) return;
    setPending(true);
    setError("");
    try {
      if (isCustom && description) {
        const original = editing.model.details?.description ?? null;
        const target = description.summary?.trim() || null;
        const samePurpose = (description.useCase?.trim() || undefined) === editing.model.details?.purpose;
        const sameSummary = (initial?.summary?.trim() || null) === target;
        if (editing.migrated || catalog?.batch) {
          const file = prepareAction(editing.migrated ?? null, {
            kind: "text", summary: description.summary ?? "", useCase: description.useCase ?? "",
          }, editing.submitted);
          if (!file?.entry.batch) throw new Error("请返回原迁移批次核对待稿，未写入。");
          setEditing({ ...editing, submitted: file });
          await updateCustomModelDescription(editing.model, description, file);
        } else if (editing.file && (!samePurpose || !scope?.hash)) {
          throw new Error("此待稿只能在原工作库核对简介，请先处理本条暂存。");
        } else if (editing.pair || (!editing.file && !editing.purpose && !samePurpose && !sameSummary &&
            (editing.source || (catalog && page && !catalog.batch)))) {
          const source = editing.source;
          if (!scope?.hash || !source || source.library !== library || source.cardId !== model.id) {
            throw new Error("请在原工作库核对这张自建卡，未写入简介与用途。");
          }
          const purpose = description.useCase?.trim() || null;
          const pair = editing.pair ?? stagePair(library, scope.hash, source.baseVersion,
            { description: original, purpose: source.original }, { description: target, purpose });
          if (pair.entry.target.description !== target || pair.entry.target.purpose !== purpose) {
            throw new Error("本次提交与原双项待稿不符，未写入。");
          }
          if (!editing.pair) {
            setEditing({ ...editing, pair });
            setRecords({ ...scope, pairs: { ...scope.pairs, files: [pair, ...scope.pairs.files] } });
          }
          await commitPair(model.id, pair);
          setRecords({ ...scope, pairs: readPairs(library, scope.hash) });
        } else if (editing.purpose || (editing.source && !editing.file && !samePurpose && sameSummary)) {
          if (!editing.source || !sameSummary || editing.source.library !== library || editing.source.cardId !== model.id) {
            throw new Error("请先在原工作库核对这张卡的用途，勿同时修改简介。");
          }
          const purpose = stagePurpose(editing.source, description.useCase?.trim() || null, editing.purpose);
          let saved: ReturnType<typeof persistPurpose>;
          try {
            saved = persistPurpose(scope?.hash ?? "", purpose, editing.purposeFile);
          } catch (cause) {
            setEditing({ ...editing, purpose, purposeIssue: "本次用途未能替换旧暂存，关闭前请下载本次差量。" });
            throw cause;
          }
          const { file, issue } = saved;
          setEditing({ ...editing, purpose, purposeFile: file ?? editing.purposeFile, purposeIssue: issue });
          if (scope && file) {
            const others = scope.purposes.files.filter(item => item !== editing.purposeFile);
            setRecords({ ...scope, purposes: { ...scope.purposes, files: [file, ...others] } });
          }
          await commitPurpose(purpose, file);
          if (scope?.hash) setRecords({ ...scope, purposes: readPurposes(library, scope.hash) });
        } else if (scope?.hash && catalog && samePurpose && (editing.file || original !== target)) {
          const file = stageDescription(library, scope.hash, catalog.version, original, target, editing.file);
          const files = scope.files.filter(item => item !== editing.file);
          setEditing({ ...editing, file });
          setRecords({ ...scope, files: [file, ...files] });
          await commitDescription(model.id, file);
          setRecords({ ...scope, ...readDescriptions(library, scope.hash) });
        } else await updateCustomModelDescription(editing.model, description);
      } else {
        await setModelDescriptionOverride(editing.model.id, description, editing.override);
      }
      // A late acknowledgement must not pull focus back from another control.
      const focused = document.activeElement;
      closeEditor(!focused || focused === document.body || !!formRef.current?.contains(focused));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || enter.current.blocksSave(document.activeElement)) return;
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
    {scope?.issue && <p role="alert" className={styles.error}>{scope.issue}</p>}
    {scope?.pairs.issue && <p role="alert" className={styles.error}>{scope.pairs.issue}</p>}
    {scope && catalog && scope.pairs.files.map((file, index) => {
      const { operation } = file.entry;
      const selected = editing?.pair === file;
      const blocked = pending || catalog.pending || (!!editing && !selected);
      return <div key={operation.operationId} id={`joined-pair-pending-${index}`}
        data-work-id={operation.id} data-version={operation.baseVersion} data-card-hash={scope.hash}
        data-operation={operation.operationId}>
        <p>待核对简介与用途 · v{operation.baseVersion} · {scope.hash.slice(0, 10)}。
          {file.issue ?? "仅保留在当前浏览器和地址。只核对这次提交，不会套用到新版或同名新卡。"}</p>
        <div className={styles.controls}>
          <button type="button" className={styles.customToggle} disabled={blocked} id={`joined-pair-export-unsaved-${index}`}
            onClick={() => downloadJson(JSON.stringify(file.entry), "pair-delta.json")}>下载简介与用途差量</button>
          <button type="button" className={styles.customToggle} disabled={blocked || selected || !file.raw}
            id={`joined-pair-open-unsaved-${index}`} onClick={() => {
              try {
                verifyPair(file, library, scope.hash);
                setError("");
                setDirty(true);
                setEditing({ model, override, pair: file, source: {
                  library, baseVersion: operation.baseVersion, cardId: model.id, original: file.entry.original.purpose,
                } });
              } catch (issue) { setError(String(issue)); }
            }}>查看双项待稿</button>
          <button type="button" className={styles.customToggle} disabled={blocked}
            id={`joined-pair-discard-unsaved-${index}`} onKeyDown={event => {
              if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
            }} onClick={event => {
              if (event.detail > 1 || !window.confirm("只清除此条简介与用途待稿，关闭本条编辑，不改工作库。确认清除？")) return;
              try {
                forgetPair(file);
                setRecords({ ...scope, pairs: readPairs(library, scope.hash) });
                if (selected) closeEditor();
              } catch (issue) { setError(String(issue)); }
            }}>清除此条双项待稿</button>
        </div>
      </div>;
    })}
    {scope?.purposes.issue && <p role="alert" className={styles.error}>{scope.purposes.issue}</p>}
    {scope && catalog && scope.purposes.files.map((file, index) => {
      const { operation } = file.entry;
      const selected = editing?.purposeFile === file;
      const blocked = pending || catalog.pending || (!!editing && !selected);
      return <div key={operation.operationId} id={`joined-purpose-pending-${index}`}
        data-work-id={operation.id} data-version={operation.baseVersion} data-card-hash={scope.hash}
        data-operation={operation.operationId}>
        <p>待核对用途 · v{operation.baseVersion} · {scope.hash.slice(0, 10)}。仅保留在当前浏览器和地址。</p>
        <div className={styles.controls}>
          <button type="button" className={styles.customToggle} disabled={blocked}
            id={`joined-purpose-export-unsaved-${index}`}
            onClick={() => downloadJson(JSON.stringify(file.entry), "purpose-delta.json")}>{selected && editing?.purposeIssue ? "下载此前暂存的用途差量" : "下载用途差量"}</button>
          <button type="button" className={styles.customToggle} disabled={blocked || selected}
            id={`joined-purpose-open-unsaved-${index}`} onClick={() => {
              try {
                const purpose = restorePurpose(file, library, scope.hash, model.id);
                setDirty(true);
                setError("");
                setEditing({ model, override, purposeFile: file, purpose, source: {
                  library, baseVersion: operation.baseVersion, cardId: model.id, original: purpose.original,
                } });
              } catch (issue) { setError(String(issue)); }
            }}>恢复用途到编辑区</button>
          <button type="button" className={styles.customToggle} disabled={blocked || selected}
            id={`joined-purpose-discard-unsaved-${index}`} onKeyDown={event => {
              if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
            }} onClick={event => {
              if (event.detail > 1) return;
              if (!window.confirm("只清除本浏览器的这一条用途待稿，不改工作库。确认清除？")) return;
              try {
                forgetPurpose(file);
                setRecords({ ...scope, purposes: readPurposes(library, scope.hash) });
              } catch (issue) { setError(String(issue)); }
            }}>清除此条用途</button>
        </div>
      </div>;
    })}
    {scope && catalog && scope.files.map((file, index) => {
      const { operation, target } = file.entry;
      const selected = editing?.file === file;
      const blocked = pending || catalog.pending || (!!editing && !selected);
      return <div key={operation.operationId} id={`joined-model-pending-${index}`}
        data-work-id={operation.id} data-version={operation.baseVersion} data-card-hash={scope.hash}>
        <p>待核对简介 · v{operation.baseVersion} · {scope.hash.slice(0, 10)}。
          {file.issue ?? "仅此浏览器配置及地址保留，核对保存成功或手动清除后移除；清理浏览器数据也会删除。"}</p>
        <div className={styles.controls}>
          <button type="button" className={styles.customToggle} disabled={blocked} id={`joined-model-export-unsaved-${index}`}
            onClick={() => {
              try { verifyDescription(file); }
              catch (issue) { setError(String(issue)); return; }
              if (catalog.version === (operation.previous?.baseVersion ?? operation.baseVersion)) {
                try { return downloadJson(descriptionDraft(catalog.models, model.id, target), "catalog-unsaved.json"); }
                catch { /* The original card is unavailable. Keep the delta portable. */ }
              }
              downloadJson(JSON.stringify(file.entry), "description-delta.json");
            }}>下载待核对稿</button>
          {selected ?
            <button type="button" className={styles.customToggle} disabled={blocked || !!storageError}
              id={`joined-model-retry-unsaved-${index}`} onClick={() => formRef.current?.requestSubmit()}>核对并重试原卡</button> :
            <button type="button" className={styles.customToggle} disabled={blocked} id={`joined-model-open-unsaved-${index}`}
              onClick={() => {
                try {
                  verifyDescription(file);
                  setDirty(true);
                  setError("");
                  setEditing({ model, override, file });
                } catch (issue) { setError(String(issue)); }
              }}>恢复到编辑区</button>}
          <button type="button" className={styles.customToggle} disabled={blocked} id={`joined-model-discard-unsaved-${index}`}
            onClick={() => {
              if (!window.confirm("清除这条浏览器暂存并关闭本条编辑，不会改写工作库。确认清除？")) return;
              try {
                forgetDescription(file);
                setRecords({ ...scope, files: scope.files.filter(item => item !== file) });
                if (selected) closeEditor();
              } catch (issue) { setError(String(issue)); }
            }}>清除本条暂存</button>
        </div>
      </div>;
    })}
    {!editing && error && <p role="alert" className={styles.error}>{error}</p>}
    {descriptionFacts({summary,useCase})}
    <div className={styles.controls}>
      <button ref={editButton} id={`${prefix}-description-edit`} type="button" className={styles.customToggle}
        aria-expanded={Boolean(editing)} aria-controls={editing ? `${prefix}-description-form` : undefined}
        disabled={!!library && !editing && (!scope || !!scope.files.length || !!scope.purposes.files.length || !!scope.pairs.files.length)} aria-disabled={pending} onClick={() => {
          if (pending) return;
          if (editing) leave(closeEditor);
          else setEditing({ model, override,
            migrated: isCustom && catalog?.batch ? actionSource(model) ?? undefined : undefined,
            source: library && catalog ? {
            library, baseVersion: catalog.version, cardId: model.id, original: model.details?.purpose ?? null,
          } : undefined });
        }}><Pencil size={15} aria-hidden="true" /> 编辑简介</button>
      {library && <small id="joined-model-save-status" role="status" data-card-hash={scope?.hash} {...feedback.attributes}>
        用途与简介 · {feedback.caption}
      </small>}
    </div>
    {editing && <form ref={formRef} id={`${prefix}-description-form`} className={`${styles.customForm} ${motion.detailReveal}`} aria-busy={pending}
      onChange={event => setDirty(Boolean(changedCatalogField(event.currentTarget)))} onSubmit={handleSubmit}>
      <label htmlFor={`${prefix}-description-use-case`}>用途</label>
      <input id={`${prefix}-description-use-case`} name="useCase" defaultValue={editing.pair ? editing.pair.entry.target.purpose ?? "" : editing.purpose ? editing.purpose.target ?? "" : initial?.useCase}
        readOnly={!!editing.file || !!editing.pair} disabled={pending} autoFocus
        data-purpose-pending={editing.purpose || editing.pair ? "true" : undefined}
        onCompositionStart={event => enter.current.start(event.currentTarget)}
        onCompositionEnd={() => enter.current.end()}
        onKeyDown={event => {
          if (enter.current.down(event.currentTarget, event.nativeEvent)) event.preventDefault();
        }}
        onKeyUp={event => enter.current.up(event.nativeEvent)}
        onBlur={() => enter.current.blur()} />
      {editing.purpose && !pending && <p id="joined-model-purpose-pending" role="status">
        用途待核对。{editing.purposeIssue ?? "本浏览器已保留上次提交的用途，核对保存后移除。"}
        请先单独保存用途再改简介。
        {editing.purposeIssue && <button type="button" className={styles.customToggle}
          id="joined-purpose-download-submitted" onClick={() => {
            if (!editing.purpose) return;
            const { operation, original, target, attempted } = editing.purpose;
            downloadJson(JSON.stringify({ kind: "purpose", cardHash: scope?.hash || undefined,
              operation, original, target, attempted }), "purpose-submitted.json");
          }}>下载本次提交的用途差量</button>}
      </p>}
      {editing.submitted?.issue && <ActionDownload file={editing.submitted} />}
      <label htmlFor={`${prefix}-description-summary`}>简介</label>
      <textarea id={`${prefix}-description-summary`} name="summary" rows={3} readOnly={!!editing.purpose || !!editing.pair}
        defaultValue={editing.pair ? editing.pair.entry.target.description ?? "" : editing.file ? editing.file.entry.target ?? "" : initial?.summary} disabled={pending} />
      <div className={styles.controls}>
        <button type="submit" id={`${prefix}-description-save`} className={styles.customToggle} disabled={pending || Boolean(storageError)}
          onPointerDown={() => enter.current.pointer()}
          onClick={event => {
            if (event.detail > 0) enter.current.pointer();
            else if (enter.current.blocksSave(document.activeElement)) event.preventDefault();
          }}>{editing.pair ? "核对并重试原双项修改" : editing.purpose ? "核对并保存用途" : "保存简介"}</button>
        {editing.override && <button type="button" id={`${prefix}-description-reset`} className={styles.customToggle}
          disabled={pending || Boolean(storageError)} onClick={() => leave(() => void saveDescription(null))}>恢复默认</button>}
        <button type="button" id={`${prefix}-description-cancel`} className={styles.customToggle} disabled={pending} onClick={() => leave(closeEditor)}>取消</button>
      </div>
      {(error || storageError) && <p role="alert" className={styles.error}>{error || storageError}</p>}
    </form>}
  </section>;
}

export function ModelLibraryDetails({ card, settings, onBack, onSelect, participantOnly=false, onEdit, guard, removed, variantId, onVariant, evidenceLinks=[], onEvidence, evidenceCurrent }: {
  evidenceCurrent?:()=>boolean;
  evidenceLinks?:readonly CombinationEvidenceLink[];
  onEvidence?:(link:CombinationEvidenceLink)=>void;
  variantId: string;
  onVariant: (id: string) => void;
  guard: CatalogEditGuard;
  removed: boolean;
  card: CatalogCard;
  settings: ModelColorsSnapshot & { descriptions: ModelDescriptionOverrides };
  onBack: () => void;
  onSelect: CatalogSelect | null;
  participantOnly?:boolean;
  onEdit: (model: ModelPreset) => void;
}) {
  const { model: parent, category, categoryLabel } = card;
  const family = parent.family;
  const variant = family?.variants.find(item => item.id === variantId);
  const model = variant ?? family?.base ?? parent;
  const selectable = !family || Boolean(variant || family.base);
  const astraReference = astraReferenceForCard(category, parent, variantId);
  const hasRunMode = astraReference?.generation === "6.3";
  const familyLabel = hasRunMode ? "推理档位与运行模式" : "思考强度";
  const details = model.details;
  const isUniversity = category === UNIVERSITY_CATEGORY;
  const combinationRefs = isUniversity ? [] : combinationObservationsForCard(model);
  const fallbackContext = !removed ? archivedFallbackRecordNotice(category,model) : "";
  // The current catalogue can report whether it has an exact association, not whether a model ever ran in a combination.
  const showCombinationAvailability = !removed && selectable && !!participantCatalogKind(category) &&
    (isFirstParty(model) || isFirstParty(parent) || Boolean(astraReference));
  const lineage = isUniversity ? [] : modelLineage(model);
  const references = model.references ?? parent.references;
  const endpoints = references?.endpoints ?? (isUniversity || recordSectionIds.has(category) ? [] : relatedOpenRouterEndpoints(model));
  return <section id={`${prefix}-details`} className={`${styles.details} ${motion.detailReveal}`} aria-labelledby={`${prefix}-detail-title`}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229 ||
          !(event.target instanceof Element) || event.target.closest("dialog") !== event.currentTarget.closest("dialog") ||
          event.target.closest("input, textarea, select, [contenteditable=true], [role=combobox]")) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) guard.leave(onBack);
    }}>
    <div className={styles.detailToolbar}>
      <button id={`${prefix}-detail-back`} type="button" className={styles.customToggle} onClick={() => guard.leave(onBack)}><ArrowLeft size={16} /> 返回预设库</button>
      {category === "custom" && <span className={styles.sourceBadge}>自建卡</span>}
    </div>
    <div className={styles.detailIdentity}>
      <ModelAttributionMark model={model} size={36} />
      <div><h2 id={`${prefix}-detail-title`}>{catalogDisplayName(variant ?? parent)}</h2><p>{!isUniversity && `${catalogPublisherLabel(model)} · `}{categoryLabel}{modelBrand(model).sourceOnly && " · Hugging Face 来源标"}</p></div>
    </div>
    {family && <div className={styles.efforts} role="group" aria-label={familyLabel}>
      <strong>{familyLabel}</strong>
      {family.base && <button type="button" className={motion.interactivePill} aria-pressed={!variant} onClick={() => { if (variant) guard.leave(() => onVariant("")); }}>基础卡</button>}
      {family.variants.map(item => {
        const effort = splitModelLabel(item.name).effort;
        const sameTier = family.variants.filter(other => splitModelLabel(other.name).effort.toLowerCase() === effort.toLowerCase());
        const label = sameTier.length > 1 ? `${effort} · ${sameTier.indexOf(item) + 1}` : effort;
        return <button title={item.name} type="button" key={item.id} data-testid={`model-effort-${item.id}`}
        className={motion.interactivePill}
        aria-pressed={item.id === variantId} onClick={() => { if (item.id !== variantId) guard.leave(() => onVariant(item.id)); }}>{label}{hasRunMode && effort.toLowerCase() === "persistent" && "（运行模式）"}</button>;
      })}
    </div>}
    {removed && <p role="alert" id={`${prefix}-removed`} className={styles.error}>此卡已更名或移除。请复制需要的内容后返回列表。</p>}
    {participantOnly || category === "public-combination" ? <section aria-label="模型简介">{descriptionFacts(modelDescription(model,category === "public-combination" ? undefined : descriptionOverrideFor(settings.descriptions,model.id)))}</section> :
      <ModelDescriptionSettings key={model.id} guard={guard} model={model} override={descriptionOverrideFor(settings.descriptions, model.id)}
        isCustom={category === "custom"} page={!onSelect && !removed} storageError={settings.error} />}
    {fallbackContext && <p className={styles.notice} id={`${prefix}-fallback-context`} role="note">{fallbackContext}</p>}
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
        <EndpointModelReferences endpoint={endpoint} />
      </details></li>)}</ul>
    </details>}
    {astraReference && <>
      <AstraObservationPanel source={astraReference} className={styles.measurements} />
      <AstraArchivedPanel source={astraReference} className={styles.measurements} />
    </>}
    {!selectable && <p>选择一个{hasRunMode ? "配置" : "思考档位"}，即可查看对应成绩或将它加入榜单。</p>}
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
          {isUniversity ? "学校官网" : isFirstParty(model) ? "官方页面" : category === "custom" ? "打开作者登记来源" : "查看来源"} <ArrowUpRight size={14} />
        </a>
      </dd></>}
      {details?.relatedSources?.map(link => <Fragment key={link.url}><dt>补充来源</dt><dd>
        <a href={link.url} target="_blank" rel="noopener noreferrer">{link.label} <ArrowUpRight size={14} /></a>
      </dd></Fragment>)}
    </dl>
    {!onSelect && !participantOnly && !removed && onEvidence && evidenceLinks.length>0 && <section className={styles.measurements} aria-label="站内已核目录关联">
      <h3>{category==="public-combination"?"查看已核成员资料":"查看关联组合资料"}</h3>
      <p>只打开本地目录卡，不选用配置或写入作品。未核的成员与档位不提供跳转。</p>
      <ul>{evidenceLinks.map(link=><li key={link.parent.id+":"+link.variantId}>
        <button type="button" className={styles.customToggle} data-catalog-evidence-target={link.variantId||link.parent.id}
          onClick={()=>guard.leave(()=>onEvidence(link),evidenceCurrent)}>{link.view==="objects"?"查看成员资料：":"查看组合资料："}{link.label}</button>
      </li>)}</ul>
    </section>}
    {(combinationRefs.length > 0 || showCombinationAvailability) && <section className={styles.measurements} aria-label="关联公开组合参考">
      <h3>关联公开组合参考 · {combinationRefs.length || "暂无"}</h3>
      {combinationRefs.length ? <>
        <p>以下为公开组合聚合或动态路由参考，非已绑定的单次实测。成绩属于组合，不代表本成员单项测量。可在评测记录库查同名公开组合卡。</p>
        <ul>{combinationRefs.map(record => <li key={record.id}>
          <strong>{record.name}</strong><span>AA Coding Agent Index v2.1 · 核验 {record.checked}</span>
          <span>{record.caveat}</span>
          <a href={record.sourceUrl} target="_blank" rel="noopener noreferrer">查看组合评测原页</a>
        </li>)}</ul>
      </> : <p>当前目录暂无与所选卡明确关联的公开组合参考；实际组合测次、运行构建及端点未核。不表示该配置从未参与组合。</p>}
    </section>}
    {!isUniversity && <ModelBenchmarkPanel records={benchmarksForModel(model)} independentCard={category === "custom"}
      scope={isEndpointRecord(model) ? "endpoint" : "model"} />}
    {!isUniversity && <ModelUsageReferences records={usageStatisticsForModel(model)} />}
    {!isUniversity && isEndpointRecord(model) && <EndpointModelReferences endpoint={model} />}
    {!participantOnly && canRank(category) && <ModelColorSettings key={model.id} model={model} settings={settings} guard={guard} />}
    {!removed && canRank(category) && (onSelect || category === "custom") && <div className={styles.controls}>
      {!participantOnly && category === "custom" && <button id={`${prefix}-detail-edit`} type="button" className={styles.customToggle} onClick={() => guard.leave(() => onEdit(model))}><Pencil size={15} /> 编辑自建卡</button>}
      {onSelect && <button id={`${prefix}-detail-use`} type="button" className={styles.customToggle} onClick={() => guard.leave(() => participantOnly?onSelect(model,{category,effort:variant?splitModelLabel(variant.name).effort||null:null}):onSelect(model))}><Plus size={15} /> 使用此预设</button>}
    </div>}
    {!participantOnly && canRank(category) && !onSelect && <ModelLibraryRankingAdd key={`add-${model.id}`} model={model} removed={removed} guard={guard} />}
    </Fragment>}
    {guard.confirmation}
  </section>;
}
