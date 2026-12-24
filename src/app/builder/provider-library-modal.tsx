"use client";

import { type FormEvent, type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { editCustomProvider, fileToLogoDataUrl, logoFileTypes, useProviderLibrary } from "./custom-logos";
import { DiscardDialog } from "./editor-dialog";
import { useUnsavedWarning } from "./use-unsaved-warning";
import { downloadJson } from "./download-json";
import { closeDialogFromSearch } from "./dialog-search";
import { retainDialogEntrance } from "./dialog-entry-motion";
import { UNIVERSITY_CATEGORY, UNIVERSITY_SEARCH_HINT } from "../../shared/catalog/university-entries";
import { ProviderCapsuleGrid, ProviderFilters, useProviderOptions } from "./provider-capsule-picker";
import { ProviderSettings } from "./provider-settings";
import styles from "./builder.module.css";
import presetStyles from "./preset-gallery.module.css";
import fieldStyles from "./editor-fields.module.css";
import library from "./icon-library.module.css";
import motion from "./motion.module.css";

export interface ProviderLibraryExit { leave: (proceed: () => void) => void }

export function ProviderLibraryModal({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panel = useRef<ProviderLibraryExit>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const releaseEntrance = retainDialogEntrance(dialog);
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>("#provider-lib-search")?.focus();
    return () => {
      dialog.close();
      releaseEntrance();
    };
  }, []);

  function closeLibrary() {
    panel.current?.leave(() => {
      dialogRef.current?.close();
      onClose();
    });
  }

  return (
    <dialog ref={dialogRef} id="provider-lib-dialog" className={`${library.dialog} ${motion.dialogEnter}`} aria-labelledby="provider-lib-title"
      onKeyDown={event => closeDialogFromSearch(event, closeLibrary)}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); closeLibrary(); }}>
      <div className={`${presetStyles.presetModal} ${library.modal}`}>
        <div className={`${fieldStyles.editorHead} ${library.libraryHeader}`}>
          <div>
            <h2 id="provider-lib-title">图标库</h2>
            <p className={library.hint}>在图表数据的厂商字段选择同名图标即可使用。</p>
          </div>
          <button type="button" id="provider-lib-close" className={`${styles.iconBtn} ${library.closeControl}`} onClick={closeLibrary} aria-label="关闭图标库">
            <X size={16} /> 关闭
          </button>
        </div>

        <ProviderLibraryPanel ref={panel} onBrowseModels={undefined} />
      </div>
    </dialog>
  );
}

function ProviderDraft({ ref, adding, reveal, created }: {
  ref: Ref<ProviderLibraryExit>; adding: boolean; reveal: () => void; created: (name: string) => void;
}) {
  const draftName = useRef<HTMLInputElement>(null);
  const [discardAdd, setDiscardAdd] = useState<{ proceed: () => void } | null>(null);
  const [name, setName] = useState("");
  const [alias, setAlias] = useState("");
  const [color, setColor] = useState("#2563eb");
  const [initialColor, setInitialColor] = useState(color);
  const [draftError, setDraftError] = useState("");
  const [addingPending, setAddingPending] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const request = useRef(0);
  const draftBlocked = addingPending || reading || Boolean(draftError);
  const addingDirty = Boolean(name.trim() || alias.trim() || logo || color !== initialColor || reading);
  useUnsavedWarning(addingDirty || addingPending);
  useEffect(() => () => { request.current++; }, []);

  function leaveLibrary(proceed: () => void) {
    if (addingPending) return;
    if (addingDirty) setDiscardAdd({ proceed });
    else proceed();
  }

  useImperativeHandle(ref, () => ({ leave: leaveLibrary }));

  function clearDraftLogo() {
    request.current++;
    setReading(false);
    setLogo(null);
    setDraftError("");
  }

  async function chooseLogo(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    clearDraftLogo();
    const id = request.current;
    setReading(true);
    setError("");
    try {
      const data = await fileToLogoDataUrl(file);
      if (id === request.current) setLogo(data);
    } catch (issue) {
      if (id === request.current) setDraftError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      if (id === request.current) setReading(false);
    }
  }

  async function handleAddProvider(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draftBlocked) return;
    const cleanName = name.trim();
    setAddingPending(true);
    try {
      await editCustomProvider(cleanName, null, { kind: "create", color, logo, alias });
      setInitialColor(color);
      setName("");
      setAlias("");
      setLogo(null);
      setError("");
      created(cleanName);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      setAddingPending(false);
    }
  }

  return <>
    {adding && (draftError || error) && <p id="provider-lib-error" className={styles.error} role="alert">{draftError || error}</p>}
    {adding && (
      <form id="provider-lib-add-form" className={`${fieldStyles.providerAddRow} ${motion.detailReveal}`} onSubmit={handleAddProvider}>
        <input
          id="provider-lib-name" ref={draftName} disabled={addingPending}
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="输入图标名称"
          aria-label="自定义图标名称"
          maxLength={60}
          required
        />
        <input id="provider-lib-add-alias" disabled={addingPending} type="text" aria-label="简介 / 别名"
          placeholder="简介 / 别名（选填）" value={alias} onChange={event => setAlias(event.target.value)} />
        <label className={fieldStyles.colorChip}>
          <input id="provider-lib-color" disabled={addingPending} type="color" value={color}
            onChange={(event) => setColor(event.target.value)} aria-label="自定义图表颜色" />
          <span>{color}</span>
        </label>
        <label className={`${styles.chipBtn} ${library.upload}`}>
          <ImagePlus size={14} />
          <span>{reading ? "读取中…" : logo ? "已选图标" : "上传图标"}</span>
          <input id="provider-lib-file" disabled={addingPending} type="file" accept={logoFileTypes}
            onChange={event => void chooseLogo(event.currentTarget)} className={library.fileInput} />
        </label>
        {logo && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={logo} alt="预览" width={24} height={24} className={fieldStyles.logoPreview} />
        )}
        {(logo || draftBlocked) && <button type="button" id="provider-lib-clear-file" disabled={addingPending} className={styles.chipBtn}
          onClick={clearDraftLogo}>{logo ? "移除图片" : "不使用图片"}</button>}
        <button type="submit" id="provider-lib-add" disabled={draftBlocked} className={styles.presetApplyBtn}>保存图标</button>
      </form>
    )}

    {discardAdd && <DiscardDialog idPrefix="provider-lib-add-discard" message="新增图标尚未保存，确定放弃已填写的内容和图片吗？"
      onContinue={() => {
        // close() has already restored native focus and any text selection.
        const returned = document.activeElement;
        setDiscardAdd(null);
        reveal();
        requestAnimationFrame(() => {
          const active = document.activeElement;
          const lost = !active?.isConnected || active === document.body || active === document.documentElement ||
            active.matches(":disabled") || active.closest("[inert]");
          // Reopening a collapsed form must not steal a new focus choice.
          if (document.hasFocus() && (lost || (!adding && active === returned))) draftName.current?.focus();
        });
      }}
      onDiscard={() => {
        setDiscardAdd(null);
        discardAdd.proceed();
      }} />}
  </>;
}

type Selection = { name: string; trigger: HTMLButtonElement | null; notice: string };

export function ProviderLibraryPanel({ ref, onBrowseModels }: {
  ref: Ref<ProviderLibraryExit>;
  onBrowseModels: ((providerName: string) => void) | undefined;
}) {
  const { entries: customProviders, error: storageError, raw: recoveryRaw } = useProviderLibrary();
  const searchRef = useRef<HTMLInputElement>(null);
  const addToggleRef = useRef<HTMLButtonElement>(null);
  const draft = useRef<ProviderLibraryExit>(null);
  useImperativeHandle(ref, () => ({ leave: proceed => draft.current?.leave(proceed) }), []);
  const [adding, setAdding] = useState(false);
  const [selection, setSelection] = useState<Selection>();
  const filters = useProviderOptions(customProviders);
  const { category, membership, query, setQuery, options } = filters;
  const selected = selection?.name;
  const entry = selected && Object.hasOwn(customProviders, selected) ? customProviders[selected] : null;
  const selectProvider = useCallback((name: string, trigger: HTMLButtonElement) => {
    setSelection({ name, trigger, notice: "" });
  }, []);

  function created(name: string) {
    setAdding(false);
    filters.setCategory("custom");
    setQuery("");
    setSelection({ name, trigger: addToggleRef.current, notice: `已将「${name}」加入图标库，可在图表数据中选择。` });
  }

  function closeSettings() {
    const trigger = selection?.trigger;
    setSelection(undefined);
    (trigger?.isConnected ? trigger : searchRef.current)?.focus({ preventScroll: true });
  }

  return (
    <>
      <div className={library.toolbar}>
        <div className={library.searchRow}>
          <input
            ref={searchRef}
            id="provider-lib-search"
            type="search"
            className={library.search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={category === UNIVERSITY_CATEGORY ? UNIVERSITY_SEARCH_HINT : "搜索厂商、产品、高校或图标"}
            aria-label={category === UNIVERSITY_CATEGORY ? UNIVERSITY_SEARCH_HINT : "搜索图标"}
          />
          <button
            ref={addToggleRef}
            id="provider-lib-toggle-add"
            type="button"
            className={`${styles.chipBtn} ${motion.interactivePill}`}
            onClick={() => setAdding(!adding)}
            aria-expanded={adding}
            aria-controls={adding ? "provider-lib-add-form" : undefined}
          >
            <ImagePlus size={14} /> 自定义图标
          </button>
        </div>
        <ProviderFilters prefix="provider-lib" id="provider-lib-filter" filters={filters} className={library.filters} />
      </div>

      <div className={fieldStyles.editorBody}>
        {storageError && <div className={styles.error} id="provider-lib-storage-error" role="alert">
          {storageError}
          {recoveryRaw !== null && <button type="button" id="provider-lib-export-recovery" className={styles.chipBtn}
            onClick={() => downloadJson(recoveryRaw, "provider-library-recovery.json")}>下载图标库原稿</button>}
        </div>}
        <ProviderDraft ref={draft} adding={adding && !selection} reveal={() => setAdding(true)} created={created} />
        {selection && <ProviderSettings key={selection.name} providerName={selection.name} customEntry={entry}
          storageError={storageError} initialNotice={selection.notice} onClose={closeSettings}
          onBrowseModels={onBrowseModels ? () => draft.current?.leave(() => onBrowseModels(selection.name)) : undefined} />}
        <ProviderCapsuleGrid prefix="provider-lib" popup="dialog" switchKey={`${category}:${membership}`}
          options={options} category={category} selected={selected ?? null} onSelect={selectProvider} />
      </div>
    </>
  );
}
