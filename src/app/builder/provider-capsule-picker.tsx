"use client";

import { useEffect, useRef, useState, type FocusEventHandler } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, X } from "lucide-react";
import { ProviderMark } from "./chart-tooltip";
import { useProviderLibrary } from "./custom-logos";
import { closeDialogFromSearch } from "./dialog-search";
import { providerBrand } from "./model-ranking";
import { PROVIDER_CATALOG, PROVIDER_CATEGORIES, type ProviderCategory } from "./provider-catalog";
import styles from "./provider-capsule-picker.module.css";

export type ProviderCapsuleCategory = "all" | "custom" | ProviderCategory;

export const providerCapsuleCategories = [
  { id: "all" as const, label: "全部" },
  ...PROVIDER_CATEGORIES,
  { id: "custom" as const, label: "自定义与已修改" },
];

const builtinNames = new Set(PROVIDER_CATALOG.map(({ name }) => name));
const pageSize = 12;

function normalizeSearch(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
}

export function providerCapsuleOptions(custom: Readonly<Record<string, object>>, category: ProviderCapsuleCategory, query: string) {
  const normalized = normalizeSearch(query);
  const options = [
    ...PROVIDER_CATALOG,
    ...Object.keys(custom).filter(name => !builtinNames.has(name)).map(name => ({ name, alias: "自定义图标", category: "custom" as const })),
  ];
  return options.filter(item => (category === "all" || (category === "custom" ? Object.hasOwn(custom, item.name) : item.category === category))
    && [item.name, item.alias].some(text => normalizeSearch(text).includes(normalized)));
}

function ProviderCapsuleMark({ name }: { name: string }) {
  const color = providerBrand(name).color;
  return <span className={styles.mark} data-provider-color={color} style={{ borderColor: color }} aria-hidden="true"><ProviderMark provider={name} size={23} /></span>;
}

export function ProviderCapsuleContent({ name, alias }: { name: string; alias?: string }) {
  return <span className={styles.content}>
    <ProviderCapsuleMark name={name} />
    <span className={styles.words}><strong>{name}</strong>{alias && <small>{alias}</small>}</span>
  </span>;
}

type ProviderOption = ReturnType<typeof providerCapsuleOptions>[number];

export function ProviderCapsuleGrid({ prefix, options, page, onPage, selected, onSelect }: {
  prefix: string;
  options: readonly ProviderOption[];
  page: number;
  onPage: (page: number) => void;
  selected: string | null;
  onSelect: (name: string) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(options.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  return <>
    <div className={styles.pager}>
      <span role="status" id={`${prefix}-count`}>{options.length} 项</span>
      {pageCount > 1 && <nav aria-label="厂商分页">
        <button type="button" id={`${prefix}-previous`} disabled={current === 0} onClick={() => onPage(current - 1)}>上一页</button>
        <span id={`${prefix}-page`} aria-live="polite">{current + 1} / {pageCount}</span>
        <button type="button" id={`${prefix}-next`} disabled={current + 1 >= pageCount} onClick={() => onPage(current + 1)}>下一页</button>
      </nav>}
    </div>
    {options.length ? <ul className={styles.grid}>
      {options.slice(current * pageSize, (current + 1) * pageSize).map(option => <li key={option.name}>
        <button type="button" className={styles.capsule} data-testid={`${prefix}-option-${option.name}`} data-provider-key={option.name}
          data-icon-key={option.name}
          aria-pressed={selected === option.name} onClick={() => onSelect(option.name)}>
          <ProviderCapsuleContent name={option.name} alias={option.alias} />
        </button>
      </li>)}
    </ul> : <p className={styles.empty} role="status">当前分类中没有匹配的厂商或品牌。</p>}
  </>;
}

function ProviderPickerDialog({ prefix, value, onSelect, onClose }: {
  prefix: string;
  value: string;
  onSelect: (name: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const { entries, error } = useProviderLibrary();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [category, setCategory] = useState<ProviderCapsuleCategory>("all");
  const options = providerCapsuleOptions(entries, category, query);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    search.current?.focus();
    return () => element?.close();
  }, []);

  function close() {
    dialog.current?.close();
    onClose();
  }

  return createPortal(<dialog ref={dialog} id={`${prefix}-dialog`} className={styles.dialog} aria-labelledby={`${prefix}-title`}
    onKeyDown={event => closeDialogFromSearch(event, close)}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}>
    <header className={styles.header}>
      <h2 id={`${prefix}-title`}>选择厂商、Agent 或品牌</h2>
      <button type="button" id={`${prefix}-close`} className={styles.close} aria-label="关闭厂商选择" onClick={close}><X size={19} /></button>
    </header>
    <div className={styles.body}>
      <div className={styles.filters}>
        <input ref={search} id={`${prefix}-search`} type="search" aria-label="搜索名称或别名" placeholder="搜索名称或别名"
          value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />
        <select id={`${prefix}-category`} value={category} aria-label="厂商分类" onChange={event => {
          const choice = providerCapsuleCategories.find(item => item.id === event.target.value);
          if (choice) { setCategory(choice.id); setPage(0); }
        }}>
          {providerCapsuleCategories.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </div>
      {error && <p role="alert">{error}</p>}
      <ProviderCapsuleGrid prefix={prefix} options={options} page={page} onPage={setPage} selected={value} onSelect={name => {
        onSelect(name);
        close();
      }} />
    </div>
  </dialog>, document.body);
}

interface ProviderCapsuleFieldProps {
  id: string;
  value?: string;
  defaultValue?: string;
  name?: string;
  onChange?: (value: string) => void;
  onCommit?: (value: string) => void;
  onBlur?: FocusEventHandler<HTMLInputElement>;
  required?: boolean;
  maxLength?: number;
  ariaLabel?: string;
  compact?: boolean;
  disabled?: boolean;
}

export function ProviderCapsuleField({ id, value, defaultValue, name, onChange, onCommit, onBlur, required, maxLength, ariaLabel, compact, disabled }: ProviderCapsuleFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const previousDefault = useRef(defaultValue ?? "");
  const [draft, setDraft] = useState(defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const liveValue = value ?? draft;
  const triggerId = `${id}-picker`;
  const prefix = `${id}-provider`;
  useProviderLibrary();

  useEffect(() => {
    const input = inputRef.current;
    const previous = previousDefault.current;
    const next = defaultValue ?? "";
    previousDefault.current = next;
    if (value !== undefined || !input || next === previous || (input.value !== previous && input.value !== next)) return;
    if (document.activeElement !== input) {
      input.value = next;
      queueMicrotask(() => { if (input.isConnected) setDraft(input.value); });
    }
  }, [defaultValue, value]);

  useEffect(() => {
    const input = inputRef.current;
    const form = input?.form;
    if (!input || !form || value !== undefined) return;
    const onReset = () => queueMicrotask(() => setDraft(input.value));
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [value]);

  function update(next: string) {
    if (value === undefined) setDraft(next);
    onChange?.(next);
  }

  return <span className={styles.field} data-compact={compact ? "true" : undefined}>
    {liveValue.trim() && <ProviderCapsuleMark name={liveValue.trim()} />}
    <input ref={inputRef} id={id} name={name} type="text" value={value} defaultValue={value === undefined ? defaultValue : undefined}
      required={required} maxLength={maxLength} disabled={disabled}
      aria-label={ariaLabel} onChange={event => update(event.target.value)} onBlur={event => {
        onCommit?.(event.currentTarget.value);
        onBlur?.(event);
      }} />
    <button id={triggerId} type="button" disabled={disabled} className={styles.trigger} aria-haspopup="dialog" aria-expanded={open}
      aria-label={liveValue.trim() ? `更换厂商、Agent 或品牌，当前 ${liveValue.trim()}` : "选择厂商、Agent 或品牌"} onClick={() => setOpen(true)}>
      <ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && <ProviderPickerDialog prefix={prefix} value={liveValue.trim()} onClose={() => setOpen(false)} onSelect={next => {
      if (value === undefined && inputRef.current) inputRef.current.value = next;
      update(next);
      onCommit?.(next);
    }} />}
  </span>;
}
