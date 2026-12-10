"use client";

import { Fragment, type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { ImagePlus, RotateCcw, Trash2, X } from "lucide-react";
import { fileToLogoDataUrl, getCustomProvider, removeCustomLogo, removeCustomProvider, setBuiltinLogoVariant, upsertCustomProvider, useProviderLibrary } from "./custom-logos";
import { downloadJson } from "./download-json";
import { closeDialogFromSearch } from "./dialog-search";
import { providerBrand } from "./model-ranking";
import { UNIVERSITY_CATEGORY, UNIVERSITY_SEARCH_HINT, otherUniversityNames, universityByName, universityMembershipLabel, type UniversityFilter } from "./university-entries";
import { UniversityMembershipSelect } from "./university-membership-select";
import { ProviderCapsuleGrid, providerCapsuleCategories, providerCapsuleOptions, type ProviderCapsuleCategory } from "./provider-capsule-picker";
import { findCatalogProvider } from "./provider-catalog";
import { ProviderMark } from "./provider-mark";
import styles from "./builder.module.css";
import library from "./icon-library.module.css";
import motion from "./motion.module.css";

const logoFileTypes = "image/png,image/svg+xml,image/jpeg,image/webp";

export function ProviderLibraryModal({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLInputElement>("#provider-lib-search")?.focus();
    return () => dialog?.close();
  }, []);

  function closeLibrary() {
    dialogRef.current?.close();
    onClose();
  }

  return (
    <dialog ref={dialogRef} id="provider-lib-dialog" className={`${library.dialog} ${motion.dialogEnter}`} aria-labelledby="provider-lib-title"
      onKeyDown={event => closeDialogFromSearch(event, closeLibrary)}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); closeLibrary(); }}>
      <div className={`${styles.presetModal} ${library.modal}`}>
        <div className={styles.editorHead}>
          <div>
            <h2 id="provider-lib-title">图标库</h2>
            <p className={library.hint}>在图表数据的厂商字段选择同名图标即可使用。</p>
          </div>
          <button type="button" id="provider-lib-close" className={styles.iconBtn} onClick={closeLibrary} aria-label="关闭图标库">
            <X size={16} /> 关闭
          </button>
        </div>

        <ProviderLibraryPanel onBrowseModels={undefined} />
      </div>
    </dialog>
  );
}

export function ProviderLibraryPanel({ onBrowseModels }: { onBrowseModels: ((providerName: string) => void) | undefined }) {
  const { entries: customProviders, error: storageError, raw: recoveryRaw } = useProviderLibrary();
  const settingsRef = useRef<HTMLDialogElement>(null);
  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const addToggleRef = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState("");
  const [alias, setAlias] = useState("");
  const [color, setColor] = useState("#2563eb");
  const [logo, setLogo] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ProviderCapsuleCategory>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [membership, setMembership] = useState<UniversityFilter>("all");
  const options = providerCapsuleOptions(customProviders, category, query, membership);
  const selectedCatalog = selected ? findCatalogProvider(selected) : null;
  const selectedEntry = selected && Object.hasOwn(customProviders, selected) ? customProviders[selected] : undefined;
  const settingsOpen = Boolean(selectedCatalog || selectedEntry);

  useEffect(() => {
    const dialog = settingsRef.current;
    if (!settingsOpen || !dialog) return;
    settingsTrigger.current?.focus({ preventScroll: true });
    dialog.showModal();
    return () => dialog.close();
  }, [settingsOpen]);

  function closeSettings() {
    settingsRef.current?.close();
    const trigger = settingsTrigger.current;
    (trigger?.isConnected ? trigger : searchRef.current)?.focus({ preventScroll: true });
    setSelected(null);
    setError("");
    setNotice("");
  }

  function reportError(issue: Error | string) {
    setError(issue instanceof Error ? issue.message : issue);
    setNotice("");
  }

  async function handleNewLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    try {
      setLogo(await fileToLogoDataUrl(file));
      setError("");
    } catch (issue) {
      reportError(issue instanceof Error ? issue : String(issue));
    }
  }

  async function handleReplaceLogo(providerName: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    try {
      const dataUrl = await fileToLogoDataUrl(file);
      upsertCustomProvider(providerName, providerBrand(providerName).color, dataUrl, undefined);
      setError("");
      setNotice(`已更新「${providerName}」的图标。`);
    } catch (issue) {
      reportError(issue instanceof Error ? issue : String(issue));
    }
  }

  function handleAddProvider(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    try {
      const existing = findCatalogProvider(cleanName) ?? getCustomProvider(cleanName);
      if (existing) throw new Error(`「${existing.name}」已在图标库中，请选择该条目进行编辑。`);
      upsertCustomProvider(cleanName, color, logo, alias);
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
    }
  }

  function handleColorChange(providerName: string, newColor: string, customLogo: string | null) {
    try {
      upsertCustomProvider(providerName, newColor, customLogo, undefined);
      setError("");
    } catch (issue) {
      reportError(issue instanceof Error ? issue : String(issue));
    }
  }

  function handleRemove(providerName: string) {
    try {
      removeCustomProvider(providerName);
      if (!findCatalogProvider(providerName)) {
        closeSettings();
        searchRef.current?.focus({ preventScroll: true });
      }
      setError("");
      setNotice("");
    } catch (issue) {
      reportError(issue instanceof Error ? issue : String(issue));
    }
  }

  function handleAliasChange(event: FormEvent<HTMLFormElement>, providerName: string) {
    event.preventDefault();
    const alias = String(new FormData(event.currentTarget).get("alias") ?? "").trim();
    const catalog = findCatalogProvider(providerName);
    const entry = getCustomProvider(providerName);
    try {
      upsertCustomProvider(providerName, providerBrand(providerName).color, entry?.logo ?? null, alias === catalog?.alias ? "" : alias);
      setError("");
      setNotice(`已保存「${providerName}」的简介 / 别名。`);
    } catch (issue) {
      reportError(issue instanceof Error ? issue : String(issue));
    }
  }

  function handleBuiltinLogoChange(providerName: string, file: string) {
    try {
      setBuiltinLogoVariant(providerName, file);
      setError("");
      setNotice(`已切换「${providerName}」的内置图标。`);
    } catch (issue) {
      reportError(issue instanceof Error ? issue : String(issue));
    }
  }

  function handleClearLogo(providerName: string) {
    try {
      removeCustomLogo(providerName);
      setError("");
      setNotice(`已清除「${providerName}」的上传图标。`);
    } catch (issue) {
      reportError(issue instanceof Error ? issue : String(issue));
    }
  }

  function renderProviderSettings(providerName: string, alias: string) {
    const resolved = providerBrand(providerName);
    const customEntry = customProviders[providerName];
    const catalog = findCatalogProvider(providerName);
    const university = catalog?.category === UNIVERSITY_CATEGORY ? universityByName(providerName) : undefined;
    const variants = catalog?.logoVariants;
    const activeVariant = variants?.find(variant => variant.file === customEntry?.logoVariant)?.file ?? catalog?.logoFile;
    const resetLabel = catalog ? `恢复 ${providerName} 默认` : `删除 ${providerName}`;
    return <dialog ref={settingsRef} id="provider-lib-selected" className={`${library.dialog} ${library.settingsDialog} ${motion.dialogEnter}`}
      aria-labelledby="provider-lib-selected-title"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); closeSettings(); }}>
      <header className={`${styles.editorHead} ${library.settingsHeader}`}>
        <div className={library.settingsIdentity}>
          <div id="provider-lib-selected-preview" className={library.settingsPreview}><ProviderMark provider={providerName} size={72} /></div>
          <div>
            <h2 id="provider-lib-selected-title">{providerName}</h2>
            {university ? <p className={library.hint} data-university-memberships="">{universityMembershipLabel(university)}</p> :
              <p className={library.hint}>{alias}{catalog && !resolved.logo ? " · 原标待核" : ""}</p>}
          </div>
        </div>
        <button id="provider-lib-selected-close" type="button" className={styles.iconBtn} onClick={closeSettings} aria-label="关闭图标设置">
          <X size={16} /> 关闭
        </button>
      </header>
      <div className={library.settingsBody}>
        {(error || storageError) && <p id="provider-lib-error" className={styles.error} role="alert">{error || storageError}</p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}
        {(onBrowseModels || university?.website) && <div className={library.cardActions}>
          {onBrowseModels && (
            <button id="provider-lib-browse-models" type="button" className={styles.chipBtn} onClick={() => { closeSettings(); onBrowseModels(providerName); }}>
              {university ? "查看高校卡" : "查看旗下模型"}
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
        <form key={`${providerName}:${customEntry?.alias ?? ""}`} className={styles.providerAddRow}
          onSubmit={event => handleAliasChange(event, providerName)}>
          <input id="provider-lib-selected-alias" name="alias" type="text" defaultValue={customEntry?.alias ?? catalog?.alias ?? ""}
            placeholder={catalog?.alias ?? "输入简介 / 别名"} />
          <button id="provider-lib-save-alias" type="submit" className={styles.chipBtn}>保存别名</button>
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
            <input id="provider-lib-selected-color" type="color" aria-label={`${providerName} 图表颜色`} value={resolved.color}
              onChange={event => handleColorChange(providerName, event.target.value, customEntry?.logo ?? null)} />
            <span title="榜单颜色">{resolved.color.toUpperCase()}</span>
          </label>
          <label className={`${styles.logoUploadBtn} ${library.upload}`}>
            <ImagePlus size={12} />
            <span>{resolved.logo ? "换图标" : "上传图标"}</span>
            <input id="provider-lib-selected-file" type="file" aria-label={`上传 ${providerName} 图标`} accept={logoFileTypes}
              onChange={event => void handleReplaceLogo(providerName, event)} className={library.fileInput} />
          </label>
          {customEntry?.logo && <button type="button" className={styles.chipBtn} data-testid="provider-clear-uploaded-logo"
            aria-label={`清除 ${providerName} 的上传图标`} onClick={() => handleClearLogo(providerName)}>清除上传</button>}
          {customEntry && <button type="button" className={`${styles.chipBtn} ${catalog ? "" : styles.dangerBtn}`}
            onClick={() => handleRemove(providerName)} title={resetLabel} aria-label={resetLabel} data-testid="provider-lib-reset-selected">
            {catalog ? <RotateCcw size={12} /> : <Trash2 size={13} />}
          </button>}
        </div>
      </div>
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
        {!settingsOpen && error && error !== storageError && <p id="provider-lib-error" className={styles.error} role="alert">{error}</p>}

        {adding && (
          <form id="provider-lib-add-form" className={`${styles.providerAddRow} ${motion.detailReveal}`} onSubmit={handleAddProvider}>
            <input
              id="provider-lib-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="输入图标名称"
              aria-label="自定义图标名称"
              maxLength={60}
              required
            />
            <input id="provider-lib-add-alias" type="text" aria-label="简介 / 别名"
              placeholder="简介 / 别名（选填）" value={alias} onChange={event => setAlias(event.target.value)} />
            <label className={styles.colorChip}>
              <input id="provider-lib-color" type="color" value={color}
                onChange={(event) => setColor(event.target.value)} aria-label="自定义图表颜色" />
              <span>{color}</span>
            </label>
            <label className={`${styles.chipBtn} ${library.upload}`}>
              <ImagePlus size={14} />
              <span>{logo ? "已选图标" : "上传图标"}</span>
              <input id="provider-lib-file" type="file" accept={logoFileTypes}
                onChange={(event) => void handleNewLogo(event)} className={library.fileInput} />
            </label>
            {logo && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={logo} alt="预览" width={24} height={24} className={styles.logoPreview} />
            )}
            <button type="submit" id="provider-lib-add" className={styles.presetApplyBtn}>保存图标</button>
          </form>
        )}

        {selected && (selectedCatalog || selectedEntry)
          && renderProviderSettings(selected, selectedEntry?.alias ?? selectedCatalog?.alias ?? "自定义图标")}
        <ProviderCapsuleGrid
          prefix="provider-lib"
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
