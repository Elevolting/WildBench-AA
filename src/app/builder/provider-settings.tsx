import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ImagePlus, RotateCcw, Trash2, X } from "lucide-react";
import { UNIVERSITY_CATEGORY, otherUniversityNames, universityByName, universityMembershipLabel } from "../../shared/catalog/university-entries";
import { findCatalogProvider } from "../../shared/catalog/provider-catalog";
import { editCustomProvider, logoFileTypes, removeCustomLogo, uploadProviderLogo, type CustomProviderEntry } from "./custom-logos";
import { useUnsavedWarning } from "./use-unsaved-warning";
import { useCatalogEditGuard } from "./_catalog/catalog-edit-guard";
import { retainDialogEntrance } from "./dialog-entry-motion";
import { providerBrand } from "./model-ranking";
import { ProviderMark } from "./provider-mark";
import styles from "./builder.module.css";
import fieldStyles from "./editor-fields.module.css";
import library from "./icon-library.module.css";
import motion from "./motion.module.css";

type Field = "alias" | "logo" | "color" | "remove" | "variant";
type Props = {
  providerName: string; customEntry: CustomProviderEntry | null; storageError: string;
  initialNotice: string; onClose: () => void; onBrowseModels?: () => void;
};

export function ProviderSettings({ providerName, customEntry, storageError, initialNotice, onClose, onBrowseModels }: Props) {
  const aliasGuard = useCatalogEditGuard("provider-lib-discard", "简介或别名尚未保存，放弃后将恢复原有内容。");
  const settingsRef = useRef<HTMLDialogElement>(null);
  const colorInput = useRef<HTMLInputElement>(null);
  const refocusAlias = useRef(false);
  const [colorDraft, setColorDraft] = useState<string>();
  const [aliasDraft, setAliasDraft] = useState<CustomProviderEntry | null>();
  const [pending, setPending] = useState<Field>();
  const writing = useRef<AbortController | null>(null);
  const [afterSave, setAfterSave] = useState<"close" | "browse" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(initialNotice);
  const aliasBase = aliasDraft === undefined ? customEntry : aliasDraft;
  const settingsBusy = pending !== undefined;
  const resolved = providerBrand(providerName);
  const catalog = findCatalogProvider(providerName);
  const alias = customEntry?.alias ?? catalog?.alias ?? "自定义图标";
  const university = catalog?.category === UNIVERSITY_CATEGORY ? universityByName(providerName) : undefined;
  const variants = catalog?.logoVariants;
  const activeVariant = variants?.find(variant => variant.file === customEntry?.logoVariant)?.file ?? catalog?.logoFile;
  const missing = !catalog && !customEntry;
  const resetLabel = catalog ? `恢复 ${providerName} 默认` : `删除 ${providerName}`;
  useUnsavedWarning(aliasDraft !== undefined || settingsBusy);

  function closeSettings() {
    settingsRef.current?.close();
    onClose();
  }

  function leaveSettings(action: "close" | "browse") {
    if (writing.current) {
      setAfterSave(action);
      return;
    }
    aliasGuard.leave(() => {
      closeSettings();
      if (action === "browse") onBrowseModels?.();
    });
  }

  const finishExit = useEffectEvent(() => {
    setAfterSave(null);
    if (afterSave && !error) leaveSettings(afterSave);
  });

  useEffect(() => {
    if (settingsBusy || !afterSave) return;
    const frame = requestAnimationFrame(() => finishExit());
    return () => cancelAnimationFrame(frame);
  }, [settingsBusy, afterSave]);

  // The native picker emits many input events. Only a committed change writes a revision.
  const commitColor = useEffectEvent(() => {
    const color = colorInput.current?.value;
    if (color && color !== resolved.color.toLowerCase()) {
      void save("color", () => editCustomProvider(providerName, customEntry, { kind: "color", color }));
    } else setColorDraft(undefined);
  });
  useEffect(() => {
    const dialog = settingsRef.current;
    const input = colorInput.current;
    if (!dialog || !input) return;
    const release = retainDialogEntrance(dialog);
    const commit = () => commitColor();
    input.addEventListener("change", commit);
    dialog.showModal();
    return () => {
      writing.current?.abort();
      input.removeEventListener("change", commit);
      dialog.close();
      release();
    };
  }, []);

  async function save(field: Field, write: (signal: AbortSignal) => Promise<void>, saved?: () => void) {
    if (writing.current) return;
    const controller = new AbortController();
    writing.current = controller;
    setPending(field);
    setError("");
    setNotice("");
    try {
      await write(controller.signal);
      if (!controller.signal.aborted) saved?.();
    } catch (issue) {
      if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : String(issue));
    } finally {
      writing.current = null;
      setPending(undefined);
      if (field === "color") setColorDraft(undefined);
    }
  }

  // Saving an alias can remount the form with a different catalog value.
  useLayoutEffect(() => {
    if (!refocusAlias.current || settingsBusy) return;
    refocusAlias.current = false;
    const field = aliasGuard.formRef.current?.elements.namedItem("alias");
    if (field instanceof HTMLInputElement && document.hasFocus() && document.activeElement === document.body) {
      field.focus({ preventScroll: true });
    }
  });

  function saveAlias(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get("alias") ?? "").trim();
    const alias = text === catalog?.alias ? "" : text;
    void save("alias", () => editCustomProvider(providerName, aliasBase, { kind: "alias", alias }), () => {
      setAliasDraft(undefined);
      setNotice(`已保存「${providerName}」的简介 / 别名。`);
      refocusAlias.current = true;
    });
  }

  function remove() {
    void save("remove", () => editCustomProvider(providerName, customEntry, { kind: "remove" }), () => {
      setAliasDraft(undefined);
      if (!catalog) closeSettings();
    });
  }

  function replaceLogo(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (file) void save("logo", signal => uploadProviderLogo(providerName, customEntry, file, signal),
      () => setNotice(`已更新「${providerName}」的图标。`));
  }

  function changeVariant(file: string) {
    void save("variant", () => editCustomProvider(providerName, customEntry, { kind: "variant", file }),
      () => setNotice(`已切换「${providerName}」的内置图标。`));
  }

  return <dialog ref={settingsRef} id="provider-lib-selected" className={`${library.dialog} ${library.settingsDialog} ${motion.dialogEnter}`}
    aria-labelledby="provider-lib-selected-title"
    onCancel={event => { event.preventDefault(); event.stopPropagation(); leaveSettings("close"); }}>
    <header className={`${fieldStyles.editorHead} ${library.settingsHeader}`}>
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
      <form ref={aliasGuard.formRef} key={`${providerName}:${aliasBase?.alias ?? ""}`} className={fieldStyles.providerAddRow}
        onSubmit={saveAlias}>
        <input id="provider-lib-selected-alias" name="alias" type="text" defaultValue={aliasBase?.alias ?? catalog?.alias ?? ""} readOnly={settingsBusy || missing}
          onChange={event => setAliasDraft(event.currentTarget.value.trim() === event.currentTarget.defaultValue.trim() ? undefined : aliasBase)}
          placeholder={catalog?.alias ?? "输入简介 / 别名"} />
        <button id="provider-lib-save-alias" type="submit" disabled={settingsBusy || missing} className={styles.chipBtn}>保存别名</button>
      </form>
      {variants && <label className={library.variant}>
        <span>图标版本</span>
        <select aria-label={`${providerName} 图标版本`} data-testid="provider-logo-variant" disabled={settingsBusy}
          value={customEntry?.logo ? "" : activeVariant ?? ""} onChange={event => changeVariant(event.target.value)}>
          {customEntry?.logo && <option value="" disabled>已上传图标</option>}
          {variants.map(variant => <option key={variant.file} value={variant.file}>{variant.label}</option>)}
        </select>
      </label>}
      <div className={library.cardActions}>
        <label className={library.color}>
          <input id="provider-lib-selected-color" ref={colorInput} disabled={settingsBusy || missing} type="color" aria-label={`${providerName} 图表颜色`} value={colorDraft ?? resolved.color}
            onChange={event => setColorDraft(event.target.value)} />
          <span title="榜单颜色">{(colorDraft ?? resolved.color).toUpperCase()}</span>
        </label>
        <label className={`${fieldStyles.logoUploadBtn} ${library.upload}`}>
          <ImagePlus size={12} />
          <span>{pending === "logo" ? "读取中…" : resolved.logo ? "换图标" : "上传图标"}</span>
          <input id="provider-lib-selected-file" disabled={settingsBusy || missing} type="file" aria-label={`上传 ${providerName} 图标`} accept={logoFileTypes}
            onChange={event => replaceLogo(event.currentTarget)} className={library.fileInput} />
        </label>
        {customEntry?.logo && <button type="button" className={styles.chipBtn} data-testid="provider-clear-uploaded-logo" disabled={settingsBusy}
          aria-label={`清除 ${providerName} 的上传图标`} onClick={() => void save("logo", () => removeCustomLogo(providerName, customEntry),
              () => setNotice(`已清除「${providerName}」的上传图标。`))}>清除上传</button>}
        {customEntry && <button type="button" className={`${styles.chipBtn} ${catalog ? "" : styles.dangerBtn}`}
          onClick={() => aliasGuard.leave(remove)} title={resetLabel} aria-label={resetLabel} data-testid="provider-lib-reset-selected" disabled={settingsBusy}>
          {catalog ? <RotateCcw size={12} /> : <Trash2 size={13} />}
        </button>}
      </div>
    </div>
    {aliasGuard.confirmation}
  </dialog>;
}
