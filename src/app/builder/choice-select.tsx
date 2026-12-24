import { Check, ChevronDown } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import styles from "./choice-select.module.css";
import motion from "./motion.module.css";
import { retainEntrance } from "./dialog-entry-motion";

type Option = { value: string; label: string; disabled?: boolean };
interface ChoiceProps {
  id: string;
  "aria-label": string;
  value: string;
  options: readonly Option[];
  prefix?: "Aa" | "PNG";
  triggerLabel?: string;
  onChange: (next: string) => void;
}

function visibleAnchor(anchor: HTMLElement) {
  const rect = anchor.getBoundingClientRect();
  const view = window.visualViewport;
  const viewLeft = view?.offsetLeft ?? 0;
  const viewTop = view?.offsetTop ?? 0;
  const viewRight = viewLeft + (view?.width ?? document.documentElement.clientWidth);
  const viewBottom = viewTop + (view?.height ?? document.documentElement.clientHeight);
  let left = Math.max(rect.left, viewLeft);
  let top = Math.max(rect.top, viewTop);
  let right = Math.min(rect.right, viewRight);
  let bottom = Math.min(rect.bottom, viewBottom);

  // A top-layer popup escapes the editor's clipping, but its trigger does not.
  // Respect each clipping scrollport, without treating the body behind a modal
  // as the modal's visible viewport.
  const clips = /^(?:auto|scroll|hidden|clip|overlay)$/;
  for (let parent = anchor.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const x = clips.test(style.overflowX);
    const y = clips.test(style.overflowY);
    if ((x || y) && parent.getClientRects().length) {
      const bounds = parent.getBoundingClientRect();
      const scaleX = parent.offsetWidth ? bounds.width / parent.offsetWidth : 1;
      const scaleY = parent.offsetHeight ? bounds.height / parent.offsetHeight : 1;
      const innerLeft = bounds.left + parent.clientLeft * scaleX;
      const innerTop = bounds.top + parent.clientTop * scaleY;
      if (x) {
        left = Math.max(left, innerLeft);
        right = Math.min(right, innerLeft + parent.clientWidth * scaleX);
      }
      if (y) {
        top = Math.max(top, innerTop);
        bottom = Math.min(bottom, innerTop + parent.clientHeight * scaleY);
      }
    }
    if (parent instanceof HTMLDialogElement && parent.matches(":modal")) break;
  }

  // A visible sliver still anchors a choice; only total loss dismisses it.
  return right > left && bottom > top
    ? { left, top, bottom, width: rect.width, viewLeft, viewTop, viewRight, viewBottom }
    : null;
}

function position(panel: HTMLElement, anchor: HTMLElement): boolean {
  const rect = visibleAnchor(anchor);
  if (!rect) return false;
  const { viewLeft, viewTop, viewRight, viewBottom } = rect;
  const x = viewLeft + 8;
  const y = viewTop + 8;
  const right = viewRight - 8;
  const bottom = viewBottom - 8;
  const width = Math.min(Math.max(rect.width, 160), right - x);
  panel.style.width = width + "px";
  panel.style.left = Math.max(x, Math.min(right - width, rect.left)) + "px";
  const below = bottom - rect.bottom - 6;
  const above = rect.top - 6 - y;
  const upward = below < Math.min(panel.scrollHeight + 2, 336) && above > below;
  panel.style.maxHeight = Math.max(0, Math.min(336, bottom - y, upward ? above : below)) + "px";
  const top = upward ? rect.top - panel.offsetHeight - 6 : rect.bottom + 6;
  panel.style.top = Math.max(y, Math.min(top, bottom - panel.offsetHeight)) + "px";
  return true;
}

// Keep DOM focus on the trigger. Browsing is not a change: applying the
// previewed choice must be explicit, even when sorting writes to the library.
export function ChoiceSelect({ id, options, value, prefix, triggerLabel, onChange, "aria-label": label }: ChoiceProps) {
  const trigger = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<{ value: string; original: string } | null>(null);
  const selected = options.find(item => item.value === value);
  const active = cursor && cursor.original === value
    ? options.findIndex(item => !item.disabled && item.value === cursor.value) : -1;
  const open = active !== -1;
  const list = id + "-list";
  const search = useRef({ text: "", time: 0 });

  // Drop stale navigation if a cross-tab preference or a refreshed list
  // changed the selection, rather than reopening it after a later refresh.
  if (cursor && !open) setCursor(null);

  useLayoutEffect(() => {
    const panel = popup.current;
    const select = trigger.current;
    if (!open || !panel || !select) return;
    if (!visibleAnchor(select)) {
      setCursor(null);
      return;
    }
    const releaseEntrance = retainEntrance(panel);
    panel.showPopover?.();
    const layout = () => {
      if (!position(panel, select)) setCursor(null);
    };
    layout();
    const outside = (event: Event) => {
      if (!select.contains(event.target as Node) && !panel.contains(event.target as Node)) setCursor(null);
    };
    const scroll = (event: Event) => { if (event.target !== panel) layout(); };
    const observer = new ResizeObserver(layout);
    observer.observe(select);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", layout);
    window.addEventListener("scroll", scroll, true);
    window.visualViewport?.addEventListener("resize", layout);
    window.visualViewport?.addEventListener("scroll", layout);
    return () => {
      releaseEntrance();
      observer.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", layout);
      window.removeEventListener("scroll", scroll, true);
      window.visualViewport?.removeEventListener("resize", layout);
      window.visualViewport?.removeEventListener("scroll", layout);
      if (panel.hidePopover && panel.matches(":popover-open")) panel.hidePopover();
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const panel = popup.current!;
    const item = panel.children[active] as HTMLElement;
    if (item.offsetTop < panel.scrollTop || item.offsetHeight > panel.clientHeight) panel.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > panel.scrollTop + panel.clientHeight)
      panel.scrollTop = item.offsetTop + item.offsetHeight - panel.clientHeight;
  }, [active, open]);

  function navigateTo(index: number) {
    const choice = options[index];
    if (choice && !choice.disabled) setCursor({ value: choice.value, original: value });
  }

  function start() {
    return selected && !selected.disabled ? options.indexOf(selected) : options.findIndex(item => !item.disabled);
  }

  function confirm(choice: Option) {
    if (!open || choice.disabled) return;
    setCursor(null);
    const control = trigger.current;
    // Scroll and an activation can arrive before the close render.
    if (!control || !visibleAnchor(control)) return;
    control.focus({ preventScroll: true });
    if (choice.value !== value) onChange(choice.value);
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { key } = event;
    const toggle = key === " " || key === "Enter";
    const text = key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!toggle && !text && !["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End", "PageDown", "PageUp", "F4"].includes(key)
      && !(open && key === "Escape")) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === "Escape" || (open && (key === "F4" || (event.altKey && key === "ArrowUp")))) return setCursor(null);
    if (toggle && event.repeat) return;
    if (toggle && open) return confirm(options[active]);
    const current = open ? active : start();
    if (current < 0) return;
    // Wheel/touch closing stays passive. A deliberate keyboard reopening on
    // a still-focused, clipped control brings that control back into view.
    const control = trigger.current;
    if (!open && control && !visibleAnchor(control)) {
      if (!event.nativeEvent.isTrusted || control.ownerDocument.activeElement !== control) return;
      control.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      if (!visibleAnchor(control)) return;
    }
    if (toggle || key === "F4" || (event.altKey && key === "ArrowDown")) return navigateTo(current);
    if (text) {
      const now = performance.now();
      const term = (now - search.current.time < 700 ? search.current.text : "") + key.toLowerCase();
      search.current = { text: term, time: now };
      const index = options.findIndex(item => !item.disabled && item.label.toLowerCase().replace(/^#\d+\s+/, "").startsWith(term));
      return navigateTo(index === -1 ? current : index);
    }
    const down = ["ArrowDown", "ArrowRight", "Home", "PageDown"].includes(key);
    const step = down ? 1 : -1;
    let index = key === "Home" ? 0 : key === "End" ? options.length - 1 : current + step;
    if (key.startsWith("Page")) index = Math.max(0, Math.min(options.length - 1, current + 6 * step));
    while (options[index]?.disabled) index += step;
    navigateTo(options[index] ? index : current);
  }

  return <div className={styles.wrap} data-export-exclude="true" data-prefix={prefix} data-control={id}>
    <div ref={trigger} className={styles.control} id={id} role="combobox" tabIndex={0} aria-label={triggerLabel ? [label, selected?.label, triggerLabel].join(" · ") : label}
      aria-expanded={open} aria-controls={list} aria-activedescendant={open ? list + "-" + active : undefined}
      data-value={value} title={selected?.label}
      onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        if (open) setCursor(null);
        else navigateTo(start());
      }}
      onBlur={() => setCursor(null)} onKeyDown={navigate}>
      {prefix && <span aria-hidden="true" className={styles.prefix}>{prefix}</span>}
      <span className={styles.label}>{triggerLabel ?? selected?.label}</span>
      <ChevronDown aria-hidden="true" className={styles.chevron} size={14} />
    </div>
    <div ref={popup} popover="manual" id={list} role="listbox" aria-label={label} hidden={!open}
      className={`${styles.panel} ${motion.menuEnter}`} onMouseDown={event => event.preventDefault()}>
      {open && options.map((item, index) => (
        <div key={item.value} role="option" id={list + "-" + index} data-value={item.value}
          className={styles.option} aria-selected={item.value === value} aria-disabled={!!item.disabled}
          data-active={active === index} onClick={() => confirm(item)}>
          <span>{item.label}
            {prefix === "Aa" && <span className={styles.sample} aria-hidden="true">Aa 92.5</span>}
          </span>
          {item.value === value && <Check size={15} strokeWidth={2.5} aria-hidden="true" />}
        </div>
      ))}
    </div>
  </div>;
}
