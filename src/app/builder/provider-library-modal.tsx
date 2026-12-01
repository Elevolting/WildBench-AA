"use client";

import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { ImagePlus, RotateCcw, Trash2, X } from "lucide-react";
import { fileToLogoDataUrl, getCustomProvider, removeCustomLogo, removeCustomProvider, setBuiltinLogoVariant, upsertCustomProvider, useProviderLibrary } from "./custom-logos";
import { downloadJson } from "./download-json";
import { closeDialogFromSearch } from "./dialog-search";
import { providerBrand } from "./model-ranking";
import { ProviderCapsuleContent, ProviderCapsuleGrid, providerCapsuleCategories, providerCapsuleOptions, type ProviderCapsuleCategory } from "./provider-capsule-picker";
import { findCatalogProvider } from "./provider-catalog";
import styles from "./builder.module.css";
import library from "./icon-library.module.css";

const logoFileTypes = "image/png,image/svg+xml,image/jpeg,image/webp";

export function ProviderLibraryModal({ onClose }: { onClose: () => void }) {
  const { entries: customProviders, error: storageError, raw: recoveryRaw } = useProviderLibrary();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#2563eb");
  const [logo, setLogo] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ProviderCapsuleCategory>("all");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const options = providerCapsuleOptions(customProviders, category, query);
  const item = options.find(option => option.name === selected);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    searchRef.current?.focus();
    return () => dialog?.close();
  }, []);

  function closeLibrary() {
    dialogRef.current?.close();
    onClose();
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
      upsertCustomProvider(providerName, providerBrand(providerName).color, dataUrl);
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
      if (existing) throw new Error(`「${existing.name}」已在图标库中，请搜索该条目并编辑图标或配色。`);
      upsertCustomProvider(cleanName, color, logo);
      setName("");
      setLogo(null);
      setAdding(false);
      setCategory("custom");
      setPage(0);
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
      upsertCustomProvider(providerName, newColor, customLogo);
      setError("");
    } catch (issue) {
      reportError(issue instanceof Error ? issue : String(issue));
    }
  }

  function handleRemove(providerName: string) {
    try {
      removeCustomProvider(providerName);
      setError("");
      setNotice("");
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
    const variants = catalog?.logoVariants;
    const activeVariant = variants?.find(variant => variant.file === customEntry?.logoVariant)?.file ?? catalog?.logoFile;
    const resetLabel = catalog ? `恢复 ${providerName} 默认` : `删除 ${providerName}`;
    return <article key={providerName} id="provider-lib-selected" className={library.card} aria-label={`${providerName} 图标设置`}>
      <ProviderCapsuleContent name={providerName} alias={`${alias}${catalog && !resolved.logo ? " · 原标待核" : ""}`} />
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
    </article>;
  }

  return (
    <dialog ref={dialogRef} id="provider-lib-dialog" className={library.dialog} aria-labelledby="provider-lib-title"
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

        <div className={library.toolbar}>
          <div className={library.searchRow}>
            <input
              ref={searchRef}
              id="provider-lib-search"
              type="search"
              className={library.search}
              value={query}
              onChange={(event) => { setQuery(event.target.value); setPage(0); }}
              placeholder="搜索名称或别名，如 崩铁、The Log、智谱"
              aria-label="搜索图标"
            />
            <button
              id="provider-lib-toggle-add"
              type="button"
              className={styles.chipBtn}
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
                aria-pressed={category === filter.id}
                onClick={() => { setCategory(filter.id); setPage(0); }}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.editorBody}>
          {storageError && <div className={styles.error} id="provider-lib-storage-error" role="alert">
            {storageError}
            {recoveryRaw !== null && <button type="button" id="provider-lib-export-recovery" className={styles.chipBtn}
              onClick={() => downloadJson(recoveryRaw, "provider-library-recovery.json")}>下载图标库原稿</button>}
          </div>}
          {error && error !== storageError && <p id="provider-lib-error" className={styles.error} role="alert">{error}</p>}
          {notice && <p className={styles.notice} role="status">{notice}</p>}

          {adding && (
            <form id="provider-lib-add-form" className={styles.providerAddRow} onSubmit={handleAddProvider}>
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

          <ProviderCapsuleGrid prefix="provider-lib" options={options} page={page} onPage={setPage} selected={selected} onSelect={setSelected} />
          {item && renderProviderSettings(item.name, item.alias)}
          <a className={library.credits} href="/img/builder-providers/entertainment-attributions.txt" target="_blank" rel="noreferrer">
            娱乐图标来源
          </a>
        </div>
      </div>
    </dialog>
  );
}
