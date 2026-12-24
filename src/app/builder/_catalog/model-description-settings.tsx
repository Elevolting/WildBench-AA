import { useEffect, useRef, useState, type FormEvent } from "react";
import { Pencil } from "lucide-react";
import type { ModelPreset } from "../../../shared/catalog/model-preset-entries";
import { commitDescription, commitPair, commitPurpose, useCatalogState } from "../joined-catalog";
import { actionSource, prepareAction, setModelDescriptionOverride, updateCustomModelDescription } from "../custom-models";
import { downloadJson } from "../download-json";
import { saveFeedback } from "../save-feedback";
import { useUnsavedWarning } from "../use-unsaved-warning";
import { changedCatalogField, type CatalogEditGuard } from "./catalog-edit-guard";
import { createUseCaseEnterGuard } from "./description-enter";
import { ActionDownload } from "./action-backups";
import type { ActionFile, ActionSource } from "./action-recovery";
import { modelDescription, type ModelDescriptionOverride } from "./model-card-records";
import { DescriptionDrafts, type DescriptionRecords, type DescriptionSelection } from "./description-drafts";
import { descriptionHash, readDescriptions, stageDescription } from "./description-recovery";
import { readPairs, stagePair } from "./pair-recovery";
import { persistPurpose, readPurposes } from "./purpose-recovery";
import { stagePurpose } from "./purpose-intent";
import styles from "../model-library.module.css";
import motion from "../motion.module.css";

export function descriptionFacts({ summary, useCase }: ReturnType<typeof modelDescription>, prefix: string) {
  return (summary || useCase) ? <dl className={styles.detailFacts}>
    {useCase && <><dt>用途</dt><dd id={`${prefix}-detail-use-case`}>{useCase}</dd></>}
    {summary && <><dt>简介</dt><dd id={`${prefix}-detail-summary`}>{summary}</dd></>}
  </dl> : null;
}

export function ModelDescriptionSettings({ prefix, model, override, isCustom, page, storageError, guard: { formRef, leaveForm: leave } }: {
  prefix: string;
  guard: CatalogEditGuard;
  model: ModelPreset;
  override: ModelDescriptionOverride | undefined;
  isCustom: boolean;
  page: boolean;
  storageError: string;
}) {
  const [editing, setEditing] = useState<(DescriptionSelection & {
    model: ModelPreset; override: ModelDescriptionOverride | undefined; migrated?: ActionSource; submitted?: ActionFile;
  }) | null>(null);
  const catalog = useCatalogState();
  const library = page && isCustom && !override && catalog && !catalog.batch &&
    catalog.modelId === "workspace-models" && catalog.version > 0 ? catalog.library : "";
  const [records, setRecords] = useState<DescriptionRecords>();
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

  const awaitingReview = Boolean(scope?.files.length || scope?.purposes.files.length || scope?.pairs.files.length);
  const initial = editing && modelDescription(editing.model, editing.override);
  const feedback = saveFeedback(pending ? "saving" : !scope ? "loading" :
    error || storageError || scope.issue || scope.purposes.issue || scope.pairs.issue ? "failed" : "saved", {
    draft: dirty, review: awaitingReview || Boolean(editing?.purpose || editing?.file || editing?.pair),
  });
  // Staging updates the form defaults even if the browser could not persist the draft.
  const unrecorded = Boolean(editing?.file && !editing.file.raw);
  useUnsavedWarning(dirty || pending || unrecorded || !!editing?.purpose || !!editing?.pair);

  function clearEditor() {
    setEditing(null);
    setDirty(false);
    setError("");
  }

  function closeEditor() {
    clearEditor();
    editButton.current?.focus({ preventScroll: true });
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
      if (!focused || focused === document.body || formRef.current?.contains(focused)) closeEditor();
      else clearEditor();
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
    {scope && catalog && <DescriptionDrafts scope={scope} catalog={catalog} editing={editing}
      busy={pending || catalog.pending} storageError={storageError} onChange={setRecords} onError={setError}
      onClose={closeEditor} onRetry={() => formRef.current?.requestSubmit()}
      onOpen={selection => {
        setError("");
        setDirty(true);
        setEditing({ model, override, ...selection });
      }} />}
    {!editing && error && <p role="alert" className={styles.error}>{error}</p>}
    {descriptionFacts({ summary, useCase }, prefix)}
    <div className={styles.controls}>
      <button ref={editButton} id={`${prefix}-description-edit`} type="button" className={styles.customToggle}
        aria-expanded={Boolean(editing)} aria-controls={editing ? `${prefix}-description-form` : undefined}
        disabled={!!library && !editing && (!scope || awaitingReview)} aria-disabled={pending} onClick={() => {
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
        data-draft-pending={editing.purpose || editing.pair ? "true" : undefined}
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
      <textarea id={`${prefix}-description-summary`} name="summary" rows={3} data-draft-pending={unrecorded || undefined}
        readOnly={!!editing.purpose || !!editing.pair}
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
