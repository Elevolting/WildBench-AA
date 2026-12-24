import type { CatalogSelect } from "./participant-member";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { ArrowUpRight, Info, Trash2 } from "lucide-react";
import { dateLabels, type CatalogItem, type Subgroup } from "../../../shared/catalog/catalog-browse-groups";
import { catalogDisplayName, catalogPublisherLabel } from "../../../shared/catalog/catalog-display-name";
import { modelDescription, type ModelDescriptionOverrides } from "./model-card-records";
import { historicalAverage } from "../../../shared/catalog/historical-model-library";
import { ModelAttributionMark, visibleBasePublishers } from "../model-attribution-mark";
import { modelBrand } from "../model-brand";
import { ModelCapsuleMark } from "../model-capsule-editor";
import { resolveModelBrandColor, type ModelColorsSnapshot } from "../model-colors";
import { observationFamily } from "../../../shared/catalog/astra-standard-observations";
import { splitModelLabel } from "../../../shared/catalog/model-label";
import { canRank, descriptionOverrideFor } from "../../../shared/catalog/model-library-filter";
import { modelLineage } from "../model-lineage";
import type { ModelPreset } from "../../../shared/catalog/model-preset-entries";
import { UNIVERSITY_CATEGORY, universityByName, type UniversityEntry } from "../../../shared/catalog/university-entries";
import { UniversityCardLabel } from "../university-card-label";
import capsuleStyles from "../model-capsule-editor.module.css";
import styles from "../model-library.module.css";
import motion from "../motion.module.css";

function ModelListDescription({ model, overrides }: { model: ModelPreset; overrides: ModelDescriptionOverrides }) {
  const variants = model.family?.variants.filter(variant => descriptionOverrideFor(overrides, variant.id)) ?? [];
  return [model, ...variants].map(item => {
    const { summary, useCase } = modelDescription(item, descriptionOverrideFor(overrides, item.id));
    const description = [useCase, summary].filter(Boolean).join(" · ");
    if (!description) return null;
    const text = item === model ? description : `${splitModelLabel(item.name).effort} · ${description}`;
    return <small key={item.id} className="block truncate" data-testid={`studio-model-library-list-description-${item.id}`} title={text}>{text}</small>;
  });
}

// Share one observer pair across all blocks, including small publisher groups.
export function createCatalogObserver() {
  const listeners = new Map<Element, {
    visibility: (entry: IntersectionObserverEntry) => void;
    resize: (width: number) => void;
  }>();
  let intersection: IntersectionObserver | undefined;
  let resize: ResizeObserver | undefined;

  return function observe(target: HTMLDivElement, root: HTMLElement | null,
    visibility: (entry: IntersectionObserverEntry) => void, onResize: (width: number) => void) {
    resize ??= new ResizeObserver(entries => {
      for (const entry of entries) listeners.get(entry.target)?.resize(entry.contentRect.width);
    });
    intersection ??= new IntersectionObserver(entries => {
      for (const entry of entries) {
        const listener = listeners.get(entry.target);
        if (!listener) continue;
        if (entry.isIntersecting) resize?.unobserve(entry.target);
        else if (entry.target.hasAttribute("data-mounted")) resize?.observe(entry.target);
        listener.visibility(entry);
      }
    }, { root, rootMargin: "240px 0px" });
    listeners.set(target, { visibility, resize: onResize });
    intersection.observe(target);
    return () => {
      listeners.delete(target);
      intersection?.unobserve(target);
      resize?.unobserve(target);
      if (!listeners.size) {
        intersection?.disconnect();
        resize?.disconnect();
        intersection = undefined;
      }
    };
  };
}

// A publisher block can contain up to 24 small groups. Building a separate
// heading + CSS grid for each offscreen group dominates layout when clearing a
// search. Reserve the same rows at each responsive width until intersection.
// Keep native headings/grid for single groups, the picker and mixed school sizes.
function reserveBlock(groups: readonly Subgroup[]) {
  if (groups.length < 2 || groups.some(({ items }) => items[0]?.category === UNIVERSITY_CATEGORY)) return;
  const rows = (columns: number) => groups.reduce((n, group) => n + Math.ceil(group.items.length / columns), 0);
  return {
    "--rows-1": rows(1), "--rows-2": rows(2), "--rows-3": rows(3), "--rows-4": rows(4),
    "--headings": groups.filter(group => group.label).length,
  } as CSSProperties;
}

export function CatalogModelBlock({ observe, scrollRoot, groups, showDate, colors, descriptions, onSelect, participantOnly=false, onDetail, onDelete, initialCard }: {
  observe: ReturnType<typeof createCatalogObserver>;
  initialCard: string | null;
  scrollRoot: RefObject<HTMLDivElement | null> | null;
  groups: readonly Subgroup[];
  showDate: boolean;
  colors: ModelColorsSnapshot["colors"];
  descriptions: ModelDescriptionOverrides;
  onSelect: CatalogSelect | null;
  participantOnly?:boolean;
  onDetail: (model: ModelPreset, section: string, trigger: string) => void;
  onDelete: (model: ModelPreset) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(() => groups.some(group => group.items.some(item => item.model.id === initialCard)));
  const [focused, setFocused] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const keyboardEntry = useRef<"first" | "last" | null>(null);
  const renderCards = nearby || focused;

  useLayoutEffect(() => {
    if (!renderCards || !keyboardEntry.current) return;
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>("button");
    buttons?.[keyboardEntry.current === "first" ? 0 : buttons.length - 1]?.focus();
    keyboardEntry.current = null;
  }, [renderCards]);

  useEffect(() => {
    const target = list.current;
    if (!target) return;
    return observe(target, scrollRoot?.current ?? null, entry => {
      setNearby(entry.isIntersecting);
      if (!entry.isIntersecting && target.hasAttribute("data-mounted")) {
        const { width, height } = entry.boundingClientRect;
        if (width && height) setSize({ width, height });
      }
    }, width => {
      setSize(size => size && Math.abs(width - size.width) > 0.5 ? null : size);
    });
  }, [observe, scrollRoot]);

  function renderItem({ model, category, date }: CatalogItem) {
    const detailId = `studio-model-detail-${model.id}`;
    const university = category === UNIVERSITY_CATEGORY ? universityByName(model.name) : undefined;
    const average = !onSelect && !university ? historicalAverage(model) : undefined;
    const mainId = onSelect ? `studio-model-preset-${model.id}` : detailId;
    const color = !onSelect ? resolveModelBrandColor(model, colors) : undefined;
    const sourceMark = modelBrand(model).sourceOnly;
    const basePublishers = !university ? visibleBasePublishers(model) : [];
    const base = basePublishers.length ? modelLineage(model).find(item => item.publisher === basePublishers[0]) : undefined;
    return <li key={category + ":" + model.id} className={styles.modelItem}>
      <button type="button" className={`${onSelect ? styles.pickerCapsule : styles.model} ${motion.interactiveCard}`} data-testid={mainId} data-catalog-card={model.id} data-university={university ? "" : undefined}
        onClick={() => onSelect && !model.family && canRank(category) ? (participantOnly?onSelect(model,{category,effort:null}):onSelect(model)) : onDetail(model, category, mainId)}>
        {onSelect ? <CatalogPickerContent model={model} descriptions={descriptions} university={university} /> : <>
          <span className={styles.cardMark}><ModelAttributionMark model={model} size={university ? 33 : 28} /></span>
          {university ? <UniversityCardLabel university={university} /> : <>
            <span className={styles.cardSource}>
              <i aria-hidden="true" className={styles.swatch} data-model-color={color?.toUpperCase()} style={{ backgroundColor: color }} />
              {catalogPublisherLabel(model)}
              {sourceMark && " · Hugging Face 来源标"}
            </span>
            <span className={styles.cardContent}>
              <strong>{catalogDisplayName(model)}</strong>
              {model.family && <small className={styles.effortCount}>{observationFamily(category, model) === "6.3" ? "5 个推理档位 · 1 种运行模式" : `${model.family.variants.length} 个思考档位`}</small>}
              {category === "custom" && <small>自建卡</small>}
              {base && <small>基座 {base.repo.split("/").at(-1)}{basePublishers.length > 1 ? " 等" : ""}</small>}
              {average !== undefined && <span className={styles.historical} title="Hugging Face Open LLM Leaderboard v2 · 2025-03-20 快照 · 0–100">
                <span>Open LLM v2 · 历史均分</span>
                <b>{average}</b>
              </span>}
              {(average === undefined || descriptionOverrideFor(descriptions, model.id)) &&
                <ModelListDescription model={model} overrides={descriptions} />}
            </span>
          </>}
          <ArrowUpRight className={styles.detailArrow} size={16} aria-hidden="true" />
        </>}
        {!university && showDate && date && <small className={styles.dateCaption}>{date.value} · {dateLabels[date.kind]}</small>}
      </button>
      {onSelect && <button type="button" className={styles.itemAction} data-testid={detailId}
        aria-label={`查看 ${model.name} 详情`} title={university ? "查看高校资料" : "查看版本与来源"} onClick={() => onDetail(model, category, detailId)}><Info size={15} /></button>}
      {category === "custom" && <button type="button" className={styles.remove} data-testid={`studio-model-delete-${model.id}`}
        aria-label={`删除 ${model.name}`} title="移除自建模型卡" onClick={() => onDelete(model)}><Trash2 size={15} aria-hidden="true" /></button>}
    </li>;
  }

  const reserve = !renderCards && !size && !scrollRoot ? reserveBlock(groups) : undefined;
  const mounted = !renderCards && (size || reserve) ? groups.slice(0, 1) : groups;
  return <div ref={list} className={styles.modelBlock} data-mounted={renderCards ? "" : undefined}
    style={!renderCards && size ? { height: size.height } : undefined}
    onFocus={() => setFocused(true)}
    onBlur={event => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      // Keep relatedTarget connected until the adjacent block infers Tab direction.
      requestAnimationFrame(() => {
        if (list.current && !list.current.contains(document.activeElement)) setFocused(false);
      });
    }}>
    {mounted.map(({ items, label }, groupIndex) => {
      const dimensions: CSSProperties & { "--card-count": number } = { "--card-count": size ? 1 : items.length };
      return <Fragment key={label}>
        {label && !reserve && <h4 className={styles.subgroup}>{label}</h4>}
        <ul className={reserve ? styles.blockReserve : undefined} style={reserve ?? (renderCards ? undefined : dimensions)} data-schools={items[0]?.category === UNIVERSITY_CATEGORY || undefined}>
          {renderCards ? items.map(renderItem) : items.slice(0, scrollRoot && !size ? items.length : 1).map(({ model }, index) =>
            <li key={model.id} aria-hidden={index !== 0 || groupIndex !== 0 || undefined} className={styles.blockPlaceholder}>
              {groupIndex === 0 && index === 0 && <button type="button" className={styles.blockFocus}
                aria-label={`浏览从 ${model.name} 开始的模型`}
                onFocus={event => {
                  const previous = event.relatedTarget;
                  keyboardEntry.current = previous instanceof Node &&
                    (event.target.compareDocumentPosition(previous) & Node.DOCUMENT_POSITION_FOLLOWING) ? "last" : "first";
                }}>浏览模型</button>}
            </li>)}
        </ul>
      </Fragment>;
    })}
  </div>;
}

function CatalogPickerContent({ model, descriptions, university }: {
  university: UniversityEntry | undefined;
  model: ModelPreset;
  descriptions: ModelDescriptionOverrides;
}) {
  return <span className={capsuleStyles.content}>
    <ModelCapsuleMark name={model.name} provider={model.provider} />
    {university ? <UniversityCardLabel university={university} /> : <span className={capsuleStyles.words}>
      <span className={capsuleStyles.name}>{catalogDisplayName(model)}</span>
      <span className={capsuleStyles.caption}>{catalogPublisherLabel(model)}{modelBrand(model).sourceOnly && " · Hugging Face 来源标"}</span>
      <ModelListDescription model={model} overrides={descriptions} />
    </span>}
  </span>;
}
