"use client";

import { useEffect, useRef, useState, type FocusEventHandler, type KeyboardEventHandler } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, X } from "lucide-react";
import { ProviderMark } from "./chart-tooltip";
import { useProviderLibrary, type CustomProviderEntry } from "./custom-logos";
import { closeDialogFromSearch } from "./dialog-search";
import { retainDialogEntrance } from "./dialog-entry-motion";
import { UNIVERSITY_CATEGORY, UNIVERSITY_SEARCH_HINT, universityByName, universityCount, universityMatchesMembership, universitySearchTerms, type UniversityFilter } from "./university-entries";
import { UniversityCardLabel } from "./university-card-label";
import { UniversityMembershipSelect } from "./university-membership-select";
import catalogIndex from "./generated/catalog-index.json";
import { providerBrand } from "./model-ranking";
import { PROVIDER_CATALOG, PROVIDER_CATEGORIES, type ProviderCategory } from "./provider-catalog";
import styles from "./provider-capsule-picker.module.css";
import motion from "./motion.module.css";

export type ProviderCapsuleCategory = "all" | "custom" | ProviderCategory;

export const providerCapsuleCategories = [
  { id: "all" as const, label: "全部" },
  ...PROVIDER_CATEGORIES,
  { id: "custom" as const, label: "自定义与已修改" },
];

const providerCategoryByModelCategory = new Map<string, ProviderCategory>([
  ["language", "foundation"],
  ["coding", "foundation"],
  ["coding-model", "foundation"],
  ["coding-plans", "subscriptions"],
  [UNIVERSITY_CATEGORY, UNIVERSITY_CATEGORY],
  ["document", "foundation"],
  ["embedding", "foundation"],
  ["decision", "foundation"],
  ["structured", "foundation"],
  ["image", "creative"],
  ["anime", "creative"],
  ["video", "creative"],
  ["speech", "audio"],
  ["agent", "agents"],
  ["harness", "agents"],
  ["agent-sdk", "agents"],
  ["agent-platform", "agents"],
  ["document-tools", "agents"],
]);

function providerCategoriesByName(): Map<string, Set<ProviderCategory>> {
  const categories = new Map(PROVIDER_CATALOG.map(({ name, category }) => [name, new Set([category])]));
  for (const { id, providers } of catalogIndex.providerGroups) {
    const category = providerCategoryByModelCategory.get(id);
    if (!category) continue;
    for (const name of providers) categories.get(name)?.add(category);
  }
  return categories;
}

const categoriesByProvider = providerCategoriesByName();

function normalizeSearch(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
}

export function providerCapsuleOptions(custom: Readonly<Record<string, CustomProviderEntry>>, category: ProviderCapsuleCategory, query: string, membership: UniversityFilter) {
  const normalized = normalizeSearch(query);
  const isProviderCategory = category !== "all" && category !== "custom";
  const options = [
    ...PROVIDER_CATALOG,
    ...Object.keys(custom).filter(name => !categoriesByProvider.has(name)).map(name => ({ name, alias: "自定义图标", category: "custom" as const })),
  ].flatMap(item => {
    const modified = Object.hasOwn(custom, item.name);
    if (category === "custom" && !modified) return [];
    if (isProviderCategory && !categoriesByProvider.get(item.name)?.has(category)) return [];
    if (category === UNIVERSITY_CATEGORY && !universityMatchesMembership(item.name, membership)) return [];
    const alias = modified ? custom[item.name].alias ?? item.alias : item.alias;
    const university = item.category === UNIVERSITY_CATEGORY ? universityByName(item.name) : undefined;
    const names = university ? [alias, ...universitySearchTerms(university)] : [item.name, alias, item.alias];
    if (!names.some(text => normalizeSearch(text).includes(normalized))) return [];
    return [{ ...item, alias }];
  });
  return isProviderCategory
    ? options.sort((left, right) => Number(right.category === category) - Number(left.category === category))
    : options;
}

function ProviderCapsuleMark({ name, size }: { name: string; size: number }) {
  const color = providerBrand(name).color;
  return <span className={styles.mark} data-provider-color={color} style={{ borderColor: color }} aria-hidden="true"><ProviderMark provider={name} size={size} /></span>;
}

export function ProviderCapsuleContent({ name, alias }: { name: string; alias?: string }) {
  const university = universityByName(name);
  return <span className={styles.content}>
    <ProviderCapsuleMark name={name} size={23} />
    {university ? <UniversityCardLabel university={university} /> : <span className={styles.words}><strong>{name}</strong>{alias && <small>{alias}</small>}</span>}
  </span>;
}

type ProviderOption = ReturnType<typeof providerCapsuleOptions>[number];

type ProviderCapsuleGridProps = {
  prefix: string;
  popup?: "dialog";
  switchKey: string;
  options: readonly ProviderOption[];
  category: ProviderCapsuleCategory;
  selected: string | null;
  onSelect: (name: string, trigger: HTMLButtonElement) => void;
} & ({ pageSize: null } | { pageSize: number; page: number; onPage: (page: number) => void });

export function ProviderCapsuleGrid(props: ProviderCapsuleGridProps) {
  const { prefix, switchKey, options, category, selected, onSelect } = props;
  const paging = props.pageSize === null ? null : props;
  const pageCount = paging ? Math.max(1, Math.ceil(options.length / paging.pageSize)) : 1;
  const current = paging ? Math.min(paging.page, pageCount - 1) : 0;
  const visible = paging ? options.slice(current * paging.pageSize, (current + 1) * paging.pageSize) : options;
  return <>
    <div className={styles.pager}>
      <span>
        <span role="status" id={`${prefix}-count`}>{category === UNIVERSITY_CATEGORY ? universityCount(options.length) : `${options.length} 项`}</span>
        {category === UNIVERSITY_CATEGORY && " · 按教育部第二轮“双一流”名单顺序"}
      </span>
      {paging && pageCount > 1 && <nav aria-label="厂商分页">
        <button type="button" id={`${prefix}-previous`} disabled={current === 0} onClick={() => paging.onPage(current - 1)}>上一页</button>
        <span id={`${prefix}-page`} aria-live="polite">{current + 1} / {pageCount}</span>
        <button type="button" id={`${prefix}-next`} disabled={current + 1 >= pageCount} onClick={() => paging.onPage(current + 1)}>下一页</button>
      </nav>}
    </div>
    <div key={switchKey} className={motion.gridSwitch}>
      {options.length ? <ul className={styles.grid} data-has-universities={visible.some(option => option.category === UNIVERSITY_CATEGORY) ? "" : undefined}>
        {visible.map(option => <li key={option.name}>
          <button type="button" className={`${styles.capsule} ${motion.interactiveCard}`} data-testid={`${prefix}-option-${option.name}`} data-provider-key={option.name}
            data-icon-key={option.name}
            aria-haspopup={props.popup} aria-expanded={props.popup ? selected === option.name : undefined}
            aria-pressed={props.popup ? undefined : selected === option.name} onClick={event => onSelect(option.name, event.currentTarget)}>
            <ProviderCapsuleContent name={option.name} alias={option.alias} />
          </button>
        </li>)}
      </ul> : <p className={styles.empty} role="status">{category === UNIVERSITY_CATEGORY ? "没有匹配的高校。" : "当前分类中没有匹配的厂商或品牌。"}</p>}
    </div>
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
  const results = useRef<HTMLDivElement>(null);
  const { entries, error } = useProviderLibrary();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ProviderCapsuleCategory>("all");
  const [membership, setMembership] = useState<UniversityFilter>("all");
  const options = providerCapsuleOptions(entries, category, query, membership);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const releaseEntrance = retainDialogEntrance(element);
    element.showModal();
    search.current?.focus();
    return () => {
      releaseEntrance();
      element.close();
    };
  }, []);
  useEffect(() => {
    if (results.current) results.current.scrollTop = 0;
  }, [category, membership, query]);

  function close() {
    dialog.current?.close();
    onClose();
  }

  return createPortal(<dialog ref={dialog} id={`${prefix}-dialog`} className={`${styles.dialog} ${motion.dialogEnter}`} aria-labelledby={`${prefix}-title`}
    onKeyDown={event => closeDialogFromSearch(event, close)}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}>
    <header className={styles.header}>
      <h2 id={`${prefix}-title`}>选择图标</h2>
      <button type="button" id={`${prefix}-close`} className={styles.close} aria-label="关闭厂商选择" onClick={close}><X size={19} /></button>
    </header>
    <div className={styles.filters}>
      <input ref={search} id={`${prefix}-search`} type="search" aria-label={category === UNIVERSITY_CATEGORY ? UNIVERSITY_SEARCH_HINT : "搜索名称或别名"}
        placeholder={category === UNIVERSITY_CATEGORY ? UNIVERSITY_SEARCH_HINT : "搜索名称或别名"}
        value={query} onChange={event => setQuery(event.target.value)} />
      <div className={styles.categories} id={`${prefix}-category`} role="group" aria-label="厂商分类">
        {providerCapsuleCategories.map(item => <button key={item.id} id={`${prefix}-category-${item.id}`} type="button"
          className={motion.interactivePill}
          aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>{item.label}</button>)}
      </div>
      {category === UNIVERSITY_CATEGORY && <UniversityMembershipSelect id={`${prefix}-university-membership`} value={membership} onChange={setMembership} />}
    </div>
    <div className={styles.body} ref={results}>
      {error && <p role="alert">{error}</p>}
      <ProviderCapsuleGrid prefix={prefix} switchKey={`${category}:${membership}`} options={options} category={category} pageSize={null} selected={value} onSelect={name => {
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
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  errorId?: string;
  required?: boolean;
  maxLength?: number;
  ariaLabel?: string;
  compact?: boolean;
  disabled?: boolean;
}

export function ProviderCapsuleField({ id, value, defaultValue, name, onChange, onCommit, onBlur, onKeyDown, errorId, required, maxLength, ariaLabel, compact, disabled }: ProviderCapsuleFieldProps) {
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
    {liveValue.trim() && <ProviderCapsuleMark name={liveValue.trim()} size={compact ? 20 : 23} />}
    <input ref={inputRef} id={id} name={name} type="text" value={value} defaultValue={value === undefined ? defaultValue : undefined}
      required={required} maxLength={maxLength} disabled={disabled}
      aria-invalid={Boolean(errorId)} aria-describedby={errorId} onKeyDown={onKeyDown}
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
