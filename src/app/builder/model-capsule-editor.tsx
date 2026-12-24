"use client";

import { modelBrand } from "./model-brand";
import { ModelAttributionMark } from "./model-attribution-mark";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { artworkFor, MatrixArtworkContext, type MatrixArtwork } from "./matrix-artwork";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import Image from "next/image";
import { ProviderMark } from "./chart-tooltip";
import { closeDialogFromSearch } from "./dialog-search";
import { getCustomLogo } from "./custom-logos";
import { resolveModelBrandColor, useModelColors } from "./model-colors";
import claudeMark from "./model-marks/claude-color.svg";
import grokMark from "./model-marks/grok.svg";
import type { ModelIdentity } from "../../shared/catalog/model-preset-entries";
import { findCatalogProvider } from "../../shared/catalog/provider-catalog";
import styles from "./model-capsule-editor.module.css";
import motion from "./motion.module.css";
import { retainDialogEntrance } from "./dialog-entry-motion";

const pageSize = 12;
const productMarks = { Grok: grokMark, Claude: claudeMark } as const;

function logoIdentity(model: ModelIdentity): string {
  const name = model.name.trim();
  const provider = model.provider.trim();
  if (name && getCustomLogo(name)) return name;
  if (provider && getCustomLogo(provider)) return provider;
  const brand = modelBrand(model);
  if (brand.mark !== provider) return brand.mark;
  const exact = findCatalogProvider(name);
  if (exact?.logoFile) return exact.name;
  if (/^codex cli$/i.test(name) && /^openai$/i.test(provider)) return "Codex";
  if (/^(google|gemini)$/i.test(provider)) {
    if (/^gemini cli\b/i.test(name)) return "Gemini CLI";
    if (/^gemini\b/i.test(name)) return "Gemini";
    if (/^gemma\b/i.test(name)) return "Gemma";
  }
  if (/^anthropic$/i.test(provider) && /^claude code\b/i.test(name)) return "Claude Code";
  if (/^(anthropic|claude)$/i.test(provider) && /^claude\b/i.test(name)) return "Claude";
  if (/^(xai|spacexai|grok)$/i.test(provider.replace(/[\s_-]/g, "")) && /^grok(?:\b|(?=\d))/i.test(name)) return "Grok";
  return provider || name;
}

export function ModelCapsuleMark({ name, provider }: ModelIdentity) {
  const { colors } = useModelColors();
  const model = { name, provider };
  const saved = artworkFor(useContext(MatrixArtworkContext), model);
  const color = saved ? saved.cardColor ?? saved.color : resolveModelBrandColor(model, colors);
  const brand = modelBrand(model);
  const mark = saved ? brand.mark : logoIdentity(model);
  const builtInMark = mark === "Grok" || mark === "Claude" ? productMarks[mark] : null;
  const productMark = !saved && builtInMark && !getCustomLogo(mark);
  return <ModelAttributionMark model={model} size={25}><span className={styles.mark} style={{ borderColor: color }} data-model-capsule-color={color}
    data-model-capsule-logo={mark} aria-hidden="true">
    {productMark ? <Image src={builtInMark} alt="" width={22} height={22} unoptimized />
      : mark === brand.mark ? <ProviderMark modelName={name} provider={provider} size={25} /> : <ProviderMark provider={mark} size={25} />}
  </span></ModelAttributionMark>;
}

export function ModelCapsuleContent({ name, provider, showProvider, disambiguation }: ModelIdentity & {
  showProvider?: boolean;
  disambiguation?: string;
}) {
  const caption = [showProvider ? provider : "", disambiguation].filter(Boolean).join(" · ");
  return <span className={styles.content}>
    <ModelCapsuleMark name={name} provider={provider} />
    <span className={styles.words}>
      <span className={styles.name}>{name}</span>
      {caption && <span className={styles.caption}>{caption}</span>}
    </span>
  </span>;
}

export interface ModelCapsuleEntry extends ModelIdentity {
  key: string;
  keywords?: string;
  participantCaption?: string;
}

interface ModelCapsuleEditorProps {
  idPrefix: string;
  title: string;
  models: readonly ModelCapsuleEntry[];
  artwork?: MatrixArtwork;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onClose: () => void;
  children: ReactNode;
  closeDisabled?: boolean;
  onBeforeClose?: () => Promise<boolean>;
  /** Opt in to a read-only cancel path, distinct from explicit save-and-close. */
  canCancel?: () => boolean;
}

export function ModelCapsuleEditor({ idPrefix, title, models, artwork, selectedKey, onSelect, onClose, children, closeDisabled, onBeforeClose, canCancel }: ModelCapsuleEditorProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLElement>(null);
  const locateRequest = useRef<string | null>(null);
  const composing = useRef<EventTarget | null>(null);
  const imeEscape = useRef(false);
  const [query, setQuery] = useState("");
  const [requestedPage, setPage] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const releaseEntrance = retainDialogEntrance(dialog);
    dialog.showModal();
    searchRef.current?.focus({ preventScroll: true });
    return () => {
      releaseEntrance();
      dialog.close();
    };
  }, []);

  async function closeEditor() {
    if (closeDisabled) return;
    if (onBeforeClose && !await onBeforeClose()) return;
    dialogRef.current?.close();
    onClose();
  }

  function revealPendingEdit() {
    // The header can stay visible while the action row is below the fold.
    const dialog = dialogRef.current;
    const form = formRef.current?.querySelector("form");
    const focus = document.activeElement;
    requestAnimationFrame(() => {
      if (!dialog?.open || dialogRef.current !== dialog || !form || formRef.current?.querySelector("form") !== form ||
          !document.hasFocus() || document.activeElement !== focus || form.closest("[inert]")) return;
      const status = document.getElementById(`${idPrefix}-status`);
      if (status && form.contains(status)) status.scrollIntoView({ behavior: "instant", block: "nearest" });
    });
  }

  function cancelEditor(source: "keyboard" | "button" = "keyboard") {
    if (!canCancel) return closeEditor();
    if (closeDisabled || (source === "keyboard" && imeEscape.current) || composing.current) return;
    if (!canCancel()) {
      if (source === "button") revealPendingEdit();
      return;
    }
    dialogRef.current?.close();
    onClose();
  }

  function selectModel(key: string) {
    onSelect(key);
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ block: "nearest" }));
  }

  const byName = new Map<string, number>();
  const byIdentity = new Map<string, number>();
  const numbered = models.map(model => {
    const nameKey = model.name.trim().toLowerCase();
    const identityKey = JSON.stringify([nameKey, model.provider.trim().toLowerCase(), ...(model.participantCaption?[model.participantCaption]:[])]);
    const ordinal = (byIdentity.get(identityKey) ?? 0) + 1;
    byName.set(nameKey, (byName.get(nameKey) ?? 0) + 1);
    byIdentity.set(identityKey, ordinal);
    return { model, nameKey, identityKey, ordinal };
  });
  const hasParticipants=models.some(model=>model.participantCaption);
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = numbered.filter(({ model }) => tokens.every(token =>
    `${model.name} ${model.provider} ${model.keywords ?? ""}`.toLowerCase().includes(token)));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(requestedPage, pages - 1);
  const selectedIndex = models.findIndex(model => model.key === selectedKey);
  const selected = models[selectedIndex];
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const offPage = selected && !visible.some(item => item.model.key === selected.key);

  function locateSelected() {
    locateRequest.current = selected.key;
    setQuery("");
    setPage(Math.floor(selectedIndex / pageSize));
  }

  function focusLocated(node: HTMLButtonElement | null) {
    if (node && locateRequest.current === selectedKey && selectedKey !== null) {
      locateRequest.current = null;
      node.focus();
    }
  }

  return <dialog ref={dialogRef} id={`${idPrefix}-dialog`} className={`${styles.dialog} ${motion.dialogEnter}`} data-export-exclude="true"
    aria-labelledby={`${idPrefix}-title`}
    onCompositionStart={event => {
      if (canCancel && event.target instanceof Element && event.target.closest("dialog") === event.currentTarget) {
        composing.current = event.target;
      }
    }}
    onCompositionEnd={event => { if (composing.current === event.target) composing.current = null; }}
    onBlur={event => { if (composing.current === event.target) composing.current = null; }}
    onKeyDown={event => {
      if (canCancel) {
        if (!(event.target instanceof Element) || event.target.closest("dialog") !== event.currentTarget) return;
        // Let the IME handle Escape. The following native cancel may arrive after compositionend.
        imeEscape.current = (event.key === "Escape" || event.code === "Escape") &&
          (event.nativeEvent.isComposing || event.keyCode === 229 || composing.current === event.target ||
            (event.repeat && imeEscape.current));
        if (imeEscape.current) return;
      }
      closeDialogFromSearch(event, cancelEditor);
    }}
    onKeyUp={event => {
      if (event.key === "Escape" || event.code === "Escape") imeEscape.current = false;
    }}
    onCancel={event => {
      if (canCancel && event.target !== event.currentTarget) return;
      event.preventDefault();
      event.stopPropagation();
      cancelEditor();
    }}>
    <header className={styles.header}>
      <h2 id={`${idPrefix}-title`}>{title}</h2>
      <button type="button" id={`${idPrefix}-close`} className={styles.iconButton} aria-label="关闭编辑模型" disabled={closeDisabled} onClick={canCancel ? () => cancelEditor("button") : closeEditor}>
        <X size={20} aria-hidden="true" />
      </button>
    </header>
    <div className={styles.body}>
      <section className={styles.list} inert={closeDisabled} aria-label="选择要编辑的模型">
        <label className={styles.search}>
          <Search size={17} aria-hidden="true" />
          <input ref={searchRef} id={`${idPrefix}-search`} type="search" aria-label={hasParticipants?"搜索模型、厂商、成员、角色或档位":"搜索模型或厂商"} placeholder={hasParticipants?"搜索名称、成员、角色或档位":"搜索模型全名、厂商或版本"}
            value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />
        </label>
        <div className={styles.listToolbar}>
          <span id={`${idPrefix}-count`} role="status">{filtered.length === models.length ? `${models.length} 项模型` : `${filtered.length} / ${models.length} 项模型`}</span>
          {pages > 1 && <nav className={styles.pages} aria-label="模型分页">
            <button type="button" id={`${idPrefix}-previous`} className={styles.iconButton} aria-label="上一页" disabled={page === 0} onClick={() => setPage(page - 1)}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span id={`${idPrefix}-page`} aria-live="polite">{page + 1} / {pages}</span>
            <button type="button" id={`${idPrefix}-next`} className={styles.iconButton} aria-label="下一页" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </nav>}
        </div>
        {filtered.length > 0 ? <ul className={styles.capsules}>
          {visible.map(({ model, nameKey, identityKey, ordinal }) => (
            <li key={model.key}>
              <button type="button" data-testid={`${idPrefix}-model-${model.key}`} className={`${styles.capsule} ${motion.interactiveCard}`}
                ref={model.key === selectedKey ? focusLocated : undefined}
                aria-pressed={model.key === selectedKey} aria-controls={`${idPrefix}-form`} onClick={() => selectModel(model.key)}>
                <MatrixArtworkContext.Provider value={artwork}>
                  <ModelCapsuleContent name={model.name} provider={model.provider} showProvider={(byName.get(nameKey) ?? 0) > 1}
                    disambiguation={[model.participantCaption,(byIdentity.get(identityKey) ?? 0) > 1 ? `#${ordinal}` : undefined].filter(Boolean).join(" · ") || undefined} />
                </MatrixArtworkContext.Provider>
              </button>
            </li>
          ))}
        </ul> : <p className={styles.empty} role="status">{models.length ? "没有匹配的模型。" : "当前没有可编辑的模型。"}</p>}
      </section>
      <section ref={formRef} inert={closeDisabled} aria-busy={closeDisabled} id={`${idPrefix}-form`} className={styles.form} aria-labelledby={`${idPrefix}-form-title`}>
        {offPage && <button id={idPrefix + "-locate"} type="button" className={styles.locate} onClick={locateSelected}>
          正在编辑的模型不在本页，定位到该模型
        </button>}
        <h3 id={`${idPrefix}-form-title`}>{selected?.name ?? "模型设置"}</h3>
        {selected?.provider && <p className={styles.caption}>{selected.provider}</p>}
        {selected?.participantCaption && <p className={styles.caption}>{selected.participantCaption}</p>}
        {children}
      </section>
    </div>
  </dialog>;
}
