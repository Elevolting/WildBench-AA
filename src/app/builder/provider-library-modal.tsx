"use client";

import { Fragment, type ChangeEvent, type FormEvent, type Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from "react";
import { ImagePlus, RotateCcw, Trash2, X } from "lucide-react";
import { captureProvider, editCustomProvider, fileToLogoDataUrl, removeCustomLogo, useProviderLibrary, type CustomProviderEntry } from "./custom-logos";
import { DiscardDialog } from "./editor-dialog";
import { useUnsavedWarning } from "./use-unsaved-warning";
import { useCatalogEditGuard } from "./_catalog/catalog-edit-guard";
import { downloadJson } from "./download-json";
import { closeDialogFromSearch } from "./dialog-search";
import { retainDialogEntrance } from "./dialog-entry-motion";
import { providerBrand } from "./model-ranking";
import { UNIVERSITY_CATEGORY, UNIVERSITY_SEARCH_HINT, otherUniversityNames, universityByName, universityMembershipLabel, type UniversityFilter } from "./university-entries";
import { UniversityMembershipSelect } from "./university-membership-select";
import { ProviderCapsuleGrid, providerCapsuleCategories, providerCapsuleOptions, type ProviderCapsuleCategory } from "./provider-capsule-picker";
import { findCatalogProvider } from "./provider-catalog";
import { ProviderMark } from "./provider-mark";
import styles from "./builder.module.css";
import library from "./icon-library.module.css";
import motion from "./motion.module.css";

export interface ProviderLibraryExit { leave: (proceed: () => void) => void }

const logoFileTypes = "image/png,image/svg+xml,image/jpeg,image/webp";

// A native color picker can emit another value while the previous write is waiting for its lock.
function useSettingRequest() {
  const latest = useRef<{ name: string; controller: AbortController } | null>(null);
  return (name: string) => {
    if (latest.current?.name === name) latest.current.controller.abort();
    const controller = new AbortController();
    latest.current = { name, controller };
    return controller.signal;
  };
}

function useLogoReader() {
  const request = useRef(0);
  const [pending, setPending] = useState(false);
  useEffect(() => () => { request.current++; }, []);

  function cancel() {
    request.current++;
    setPending(false);
  }

  async function read(file: File, apply: (url: string) => void | Promise<void>, fail: (message: string) => void) {
    const id = ++request.current;
    setPending(true);
    try {
      const dataUrl = await fileToLogoDataUrl(file);
      if (id === request.current) await apply(dataUrl);
    } catch (issue) {
      if (id === request.current) fail(issue instanceof Error ? issue.message : String(issue));
    } finally {
      if (id === request.current) setPending(false);
    }
  }

  return { read, pending, cancel };
}

function selectedFile(event: ChangeEvent<HTMLInputElement>) {
  const file = event.currentTarget.files?.[0];
  event.currentTarget.value = "";
  return file;
}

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
      <div className={`${styles.presetModal} ${library.modal}`}>
        <div className={`${styles.editorHead} ${library.libraryHeader}`}>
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

export function ProviderLibraryPanel({ ref, onBrowseModels }: {
  ref: Ref<ProviderLibraryExit>;
  onBrowseModels: ((providerName: string) => void) | undefined;
}) {
  const { entries: customProviders, error: storageError, raw: recoveryRaw } = useProviderLibrary();
  const aliasGuard = useCatalogEditGuard("provider-lib-discard", "简介或别名尚未保存，放弃后将恢复原有内容。");
  const settingsRef = useRef<HTMLDialogElement>(null);
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const addToggleRef = useRef<HTMLButtonElement>(null);
  const draftName = useRef<HTMLInputElement>(null);
  const [discardAdd, setDiscardAdd] = useState<{ proceed: () => void } | null>(null);
  const [settingsWrites, setSettingsWrites] = useState(0);
  const [afterSave, setAfterSave] = useState<"close" | "browse" | null>(null);
  const [name, setName] = useState("");
  const [alias, setAlias] = useState("");
  const [color, setColor] = useState("#2563eb");
  const [initialColor, setInitialColor] = useState(color);
  const draftReader = useLogoReader();
  const replacementReader = useLogoReader();
  const beginLogoRequest = useSettingRequest();
  const beginColorRequest = useSettingRequest();
  const [colorDraft, setColorDraft] = useState<{ name: string; color: string } | null>(null);
  const [draftError, setDraftError] = useState("");
  const [addingPending, setAddingPending] = useState(false);
  const [aliasDraft, setAliasDraft] = useState<{ provider: string; entry: CustomProviderEntry | null } | null>(null);
  const [aliasPending, setAliasPending] = useState(false);
  const [removals, setRemovals] = useState<readonly string[]>([]);
  const draftBlocked = addingPending || draftReader.pending || Boolean(draftError);
  const [logo, setLogo] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ProviderCapsuleCategory>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [membership, setMembership] = useState<UniversityFilter>("all");
  const panelError = adding && draftError ? draftError : error;
  const options = providerCapsuleOptions(customProviders, category, query, membership);
  const selectedCatalog = selected ? findCatalogProvider(selected) : null;
  const selectedEntry = selected && Object.hasOwn(customProviders, selected) ? customProviders[selected] : undefined;
  const settingsOpen = selected !== null;
  const settingsBusy = settingsWrites > 0 || replacementReader.pending;
  const addingDirty = Boolean(name.trim() || alias.trim() || logo || color !== initialColor || draftReader.pending);
  useUnsavedWarning(addingDirty || addingPending || Boolean(aliasDraft) || settingsBusy);

  function leaveLibrary(proceed: () => void) {
    if (addingPending) return;
    if (addingDirty) setDiscardAdd({ proceed });
    else proceed();
  }

  useImperativeHandle(ref, () => ({ leave: leaveLibrary }));

  function closeSettings() {
    setAfterSave(null);
    replacementReader.cancel();
    setAliasDraft(null);
    settingsRef.current?.close();
    const trigger = settingsTrigger.current;
    (trigger?.isConnected ? trigger : searchRef.current)?.focus({ preventScroll: true });
    setSelected(null);
    setError("");
    setNotice("");
  }

  function leaveSettings(action: "close" | "browse") {
    if (settingsBusy) {
      setAfterSave(action);
      return;
    }
    aliasGuard.leave(() => {
      closeSettings();
      if (action === "browse" && selected && onBrowseModels) leaveLibrary(() => onBrowseModels(selected));
    });
  }

  const finishExit = useEffectEvent(() => {
    setAfterSave(null);
    if (afterSave && !error && selected) leaveSettings(afterSave);
  });

  useEffect(() => {
    if (settingsBusy || !afterSave) return;
    const frame = requestAnimationFrame(() => finishExit());
    return () => cancelAnimationFrame(frame);
  }, [settingsBusy, afterSave]);

  useEffect(() => {
    const dialog = settingsRef.current;
    if (!settingsOpen || !dialog) return;
    settingsTrigger.current?.focus({ preventScroll: true });
    const releaseEntrance = retainDialogEntrance(dialog);
    dialog.showModal();
    return () => {
      dialog.close();
      releaseEntrance();
    };
  }, [settingsOpen]);

  function reportError(issue: Error | string) {
    setError(issue instanceof Error ? issue.message : issue);
    setNotice("");
  }

  function clearDraftLogo() {
    draftReader.cancel();
    setLogo(null);
    setDraftError("");
  }

  function handleNewLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = selectedFile(event);
    if (!file) return;
    setLogo(null);
    setDraftError("");
    setError("");
    void draftReader.read(file, setLogo, setDraftError);
  }

  function handleReplaceLogo(providerName: string, event: ChangeEvent<HTMLInputElement>) {
    const file = selectedFile(event);
    if (!file) return;
    setError("");
    setNotice("");
    const dialog = settingsRef.current;
    const signal = beginLogoRequest(providerName);
    const source = captureProvider(providerName, selectedEntry ?? null);
    void replacementReader.read(file, async dataUrl => {
      await editCustomProvider(providerName, selectedEntry ?? null, { kind: "logo", logo: dataUrl }, signal, source);
      if (settingsRef.current !== dialog) return;
      setNotice(`已更新「${providerName}」的图标。`);
    }, reportError);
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
      setAdding(false);
      setCategory("custom");
      settingsTrigger.current = addToggleRef.current;
      setSelected(cleanName);
      setQuery("");
      setError("");
      setNotice(`已将「${cleanName}」加入图标库，可在图表数据中选择。`);
    } catch (issue) {
      reportError(issue instanceof Error ? issue : String(issue));
    } finally {
      setAddingPending(false);
    }
  }

  async function saveSetting(write: Promise<void>, onSaved: (() => void) | undefined, signal?: AbortSignal) {
    const dialog = settingsRef.current;
    setSettingsWrites(count => count + 1);
    try {
      await write;
      if (signal?.aborted || (settingsRef.current && settingsRef.current !== dialog)) return;
      setError("");
      setNotice("");
      onSaved?.();
    } catch (issue) {
      if (!signal?.aborted && settingsRef.current === dialog) reportError(issue instanceof Error ? issue : String(issue));
    } finally {
      setSettingsWrites(count => count - 1);
    }
  }

  async function handleColorChange(providerName: string, color: string) {
    const signal = beginColorRequest(providerName);
    const draft = { name: providerName, color };
    setColorDraft(draft);
    await saveSetting(editCustomProvider(providerName, selectedEntry ?? null, { kind: "color", color }, signal), undefined, signal);
    setColorDraft(current => current === draft ? null : current);
  }

  async function removeOnce(providerName: string, remove: () => Promise<void>) {
    if (removals.includes(providerName)) return;
    setRemovals(current => [...current, providerName]);
    beginLogoRequest(providerName);
    replacementReader.cancel();
    try {
      await remove();
    } finally {
      setRemovals(current => current.filter(name => name !== providerName));
    }
  }

  function handleRemove(providerName: string) {
    void removeOnce(providerName, () => {
      beginColorRequest(providerName);
      return saveSetting(editCustomProvider(providerName, selectedEntry ?? null, { kind: "remove" }), () => {
        setAliasDraft(null);
        if (!findCatalogProvider(providerName)) {
          closeSettings();
          searchRef.current?.focus({ preventScroll: true });
        }
      });
    });
  }

  async function handleAliasChange(event: FormEvent<HTMLFormElement>, providerName: string, base: CustomProviderEntry | null) {
    event.preventDefault();
    if (aliasPending) return;
    const alias = String(new FormData(event.currentTarget).get("alias") ?? "").trim();
    const catalog = findCatalogProvider(providerName);
    setAliasPending(true);
    await saveSetting(editCustomProvider(providerName, base, { kind: "alias", alias: alias === catalog?.alias ? "" : alias }), () => {
      setAliasDraft(null);
      setNotice(`已保存「${providerName}」的简介 / 别名。`);
      requestAnimationFrame(() => {
        const input = aliasGuard.formRef.current?.elements.namedItem("alias");
        if (input instanceof HTMLInputElement) input.focus({ preventScroll: true });
      });
    });
    setAliasPending(false);
  }

  function handleBuiltinLogoChange(providerName: string, file: string) {
    replacementReader.cancel();
    const signal = beginLogoRequest(providerName);
    void saveSetting(editCustomProvider(providerName, selectedEntry ?? null, { kind: "variant", file }, signal), () =>
      setNotice(`已切换「${providerName}」的内置图标。`), signal);
  }

  function handleClearLogo(providerName: string) {
    void removeOnce(providerName, () => saveSetting(removeCustomLogo(providerName, selectedEntry ?? null), () =>
      setNotice(`已清除「${providerName}」的上传图标。`)));
  }

  function renderProviderSettings(providerName: string, alias: string) {
    const resolved = providerBrand(providerName);
    const customEntry = selectedEntry;
    const aliasBase = aliasDraft?.provider === providerName ? aliasDraft.entry : customEntry ?? null;
    const catalog = findCatalogProvider(providerName);
    const university = catalog?.category === UNIVERSITY_CATEGORY ? universityByName(providerName) : undefined;
    const variants = catalog?.logoVariants;
    const activeVariant = variants?.find(variant => variant.file === customEntry?.logoVariant)?.file ?? catalog?.logoFile;
    const removing = removals.includes(providerName);
    const missing = !catalog && !customEntry;
    const resetLabel = catalog ? `恢复 ${providerName} 默认` : `删除 ${providerName}`;
    return <dialog ref={settingsRef} id="provider-lib-selected" className={`${library.dialog} ${library.settingsDialog} ${motion.dialogEnter}`}
      aria-labelledby="provider-lib-selected-title"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); leaveSettings("close"); }}>
      <header className={`${styles.editorHead} ${library.settingsHeader}`}>
        <div className={library.settingsIdentity}>
          <div id="provider-lib-selected-preview" className={library.settingsPreview}><ProviderMark provider={providerName} size={72} /></div>
          <div>
            <h2 id="provider-lib-selected-title">{providerName}</h2>
            {university ? <p className={library.hint} data-university-memberships="">{universityMembershipLabel(university)}</p> :
              <p className={library.hint}>{alias}{catalog && !resolved.logo ? " · 原标待核" : ""}</p>}
          </div>
        </div>
        <button id="provider-lib-selected-close" type="button" className={`${styles.iconBtn} ${library.closeControl}`} onClick={() => leaveSettings("close")} aria-label="关闭图标设置">
          <X size={16} /> 关闭
        </button>
      </header>
      <div className={library.settingsBody} aria-busy={settingsBusy}>
        {missing && <p id="provider-lib-removed" role="alert" className={styles.error}>
          此图标已在其他页面移除。请复制需要保留的输入后关闭。
        </p>}
        {settingsBusy && <p role="status" id="provider-lib-saving">正在保存图标设置，完成后可离开。</p>}
        {(error || storageError) && <p id="provider-lib-error" className={styles.error} role="alert">{error || storageError}</p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}
        {(onBrowseModels || university?.website) && <div className={library.cardActions}>
          {onBrowseModels && !missing && (
            <button id="provider-lib-browse-models" type="button" className={styles.chipBtn} onClick={() => leaveSettings("browse")}>
              {university ? "查看高校卡" : "查看该发布方的全部条目"}
            </button>
          )}
          {university?.website && <a id="provider-lib-university-website" href={university.website} target="_blank" rel="noopener noreferrer">学校官网</a>}
        </div>}
        {university && <dl className={library.universityNames}>
          <dt>中文简称</dt><dd>{university.shortName}</dd>
          <dt>英文标识</dt><dd>{university.abbreviation}</dd>
          {otherUniversityNames(university).map(({ label, value }) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}
        </dl>}
        <label htmlFor="provider-lib-selected-alias" className={library.variant}>简介 / 别名</label>
        <form ref={aliasGuard.formRef} key={`${providerName}:${aliasBase?.alias ?? ""}`} className={styles.providerAddRow}
          onSubmit={event => void handleAliasChange(event, providerName, aliasBase)}>
          <input id="provider-lib-selected-alias" name="alias" type="text" defaultValue={aliasBase?.alias ?? catalog?.alias ?? ""} readOnly={aliasPending || missing}
            onChange={event => setAliasDraft(event.currentTarget.value.trim() === event.currentTarget.defaultValue.trim() ? null : { provider: providerName, entry: aliasBase })}
            placeholder={catalog?.alias ?? "输入简介 / 别名"} />
          <button id="provider-lib-save-alias" type="submit" disabled={aliasPending || missing} className={styles.chipBtn}>保存别名</button>
        </form>
        {variants && <label className={library.variant}>
          <span>图标版本</span>
          <select aria-label={`${providerName} 图标版本`} data-testid="provider-logo-variant"
            value={customEntry?.logo ? "" : activeVariant ?? ""} onChange={event => handleBuiltinLogoChange(providerName, event.target.value)}>
            {customEntry?.logo && <option value="" disabled>已上传图标</option>}
            {variants.map(variant => <option key={variant.file} value={variant.file}>{variant.label}</option>)}
          </select>
        </label>}
        <div className={library.cardActions}>
          <label className={library.color}>
            <input id="provider-lib-selected-color" disabled={missing} type="color" aria-label={`${providerName} 图表颜色`} value={colorDraft?.name === providerName ? colorDraft.color : resolved.color}
              onChange={event => void handleColorChange(providerName, event.target.value)} />
            <span title="榜单颜色">{resolved.color.toUpperCase()}</span>
          </label>
          <label className={`${styles.logoUploadBtn} ${library.upload}`}>
            <ImagePlus size={12} />
            <span>{replacementReader.pending ? "读取中…" : resolved.logo ? "换图标" : "上传图标"}</span>
            <input id="provider-lib-selected-file" disabled={missing} type="file" aria-label={`上传 ${providerName} 图标`} accept={logoFileTypes}
              onChange={event => handleReplaceLogo(providerName, event)} className={library.fileInput} />
          </label>
          {customEntry?.logo && <button type="button" className={styles.chipBtn} data-testid="provider-clear-uploaded-logo" disabled={removing}
            aria-label={`清除 ${providerName} 的上传图标`} onClick={() => handleClearLogo(providerName)}>清除上传</button>}
          {customEntry && <button type="button" className={`${styles.chipBtn} ${catalog ? "" : styles.dangerBtn}`}
            onClick={() => aliasGuard.leave(() => handleRemove(providerName))} title={resetLabel} aria-label={resetLabel} data-testid="provider-lib-reset-selected" disabled={removing || aliasPending}>
            {catalog ? <RotateCcw size={12} /> : <Trash2 size={13} />}
          </button>}
        </div>
      </div>
      {aliasGuard.confirmation}
    </dialog>;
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
        <div className={library.filters} role="group" aria-label="图标分类">
          {providerCapsuleCategories.map((filter) => (
            <button
              key={filter.id}
              id={`provider-lib-filter-${filter.id}`}
              type="button"
              className={motion.interactivePill}
              aria-pressed={category === filter.id}
              onClick={() => {
                setCategory(filter.id);
                setNotice("");
                setError("");
                if (selected) {
                  const nextOptions = providerCapsuleOptions(customProviders, filter.id, query, membership);
                  if (!nextOptions.some(option => option.name === selected)) setSelected(null);
                }
              }}
            >
              {filter.label}
            </button>
          ))}
        </div>
        {category === UNIVERSITY_CATEGORY && <UniversityMembershipSelect id="provider-lib-university-membership" value={membership} onChange={value => {
            setMembership(value);
            setNotice("");
            setError("");
            if (selected && !providerCapsuleOptions(customProviders, category, query, value).some(option => option.name === selected)) setSelected(null);
          }} />}
      </div>

      <div className={styles.editorBody}>
        {storageError && <div className={styles.error} id="provider-lib-storage-error" role="alert">
          {storageError}
          {recoveryRaw !== null && <button type="button" id="provider-lib-export-recovery" className={styles.chipBtn}
            onClick={() => downloadJson(recoveryRaw, "provider-library-recovery.json")}>下载图标库原稿</button>}
        </div>}
        {!settingsOpen && panelError && panelError !== storageError && <p id="provider-lib-error" className={styles.error} role="alert">{panelError}</p>}

        {adding && (
          <form id="provider-lib-add-form" className={`${styles.providerAddRow} ${motion.detailReveal}`} onSubmit={handleAddProvider}>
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
            <label className={styles.colorChip}>
              <input id="provider-lib-color" disabled={addingPending} type="color" value={color}
                onChange={(event) => setColor(event.target.value)} aria-label="自定义图表颜色" />
              <span>{color}</span>
            </label>
            <label className={`${styles.chipBtn} ${library.upload}`}>
              <ImagePlus size={14} />
              <span>{draftReader.pending ? "读取中…" : logo ? "已选图标" : "上传图标"}</span>
              <input id="provider-lib-file" disabled={addingPending} type="file" accept={logoFileTypes}
                onChange={handleNewLogo} className={library.fileInput} />
            </label>
            {logo && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={logo} alt="预览" width={24} height={24} className={styles.logoPreview} />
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
            setAdding(true);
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
        {selected && renderProviderSettings(selected, selectedEntry?.alias ?? selectedCatalog?.alias ?? "自定义图标")}
        <ProviderCapsuleGrid
          prefix="provider-lib" popup="dialog"
          switchKey={`${category}:${membership}`}
          options={options}
          category={category}
          pageSize={null}
          selected={selected}
          onSelect={(nextName, trigger) => {
            settingsTrigger.current = trigger;
            setSelected(nextName);
            setNotice("");
            setError("");
          }}
        />
      </div>
    </>
  );
}
