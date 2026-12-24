import { useLayoutEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  formatModelLabel,
  documentedConfigurationGroups,
  documentedOtherVendorGroup,
  documentedGeminiDeepSeekGroup,
  isClaude56Family,
  isQwen4MaxFamily,
  isStep5Family,
  isPresetModelEffort,
  modelReasoningOptions,
  PRIMARY_MODEL_EFFORT_OPTIONS,
  splitModelLabel,
} from "../../shared/catalog/model-label";
import { labelIssue, type LabelField, useLabelField } from "./_leaderboards/model-label-drafts";
import styles from "./model-label-editor.module.css";
import motion from "./motion.module.css";

const thoughtOptions = PRIMARY_MODEL_EFFORT_OPTIONS.slice(6);

function positionPopover(popover: HTMLDivElement, trigger: HTMLButtonElement): void {
  const anchor = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? document.documentElement.clientWidth;
  const height = viewport?.height ?? document.documentElement.clientHeight;
  const margin = 8;
  const gap = 6;
  const panelWidth = Math.min(320, Math.max(0, width - 2 * margin));
  popover.style.width = `${panelWidth}px`;
  popover.style.left = `${Math.max(left + margin, Math.min(anchor.right - panelWidth, left + width - margin - panelWidth))}px`;

  const below = Math.max(0, top + height - margin - anchor.bottom - gap);
  const above = Math.max(0, anchor.top - gap - top - margin);
  const contentHeight = popover.scrollHeight + popover.offsetHeight - popover.clientHeight;
  const opensAbove = contentHeight > below && above > below;
  const panelHeight = Math.min(contentHeight, opensAbove ? above : below, Math.max(0, height - 2 * margin));
  const panelTop = opensAbove ? anchor.top - gap - panelHeight : anchor.bottom + gap;
  popover.style.maxHeight = `${panelHeight}px`;
  popover.style.top = `${Math.max(top + margin, Math.min(panelTop, top + height - margin - panelHeight))}px`;
}

function isComposing(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

export function ModelLabelEditor({
  field,
  rowNumber,
  nameTestId,
  effortTestId,
  customEfforts,
  phoneTierLayout,
  recordHint,
  onCommit,
}: {
  field: LabelField;
  rowNumber: number;
  nameTestId: string;
  effortTestId: string;
  customEfforts?: readonly string[];
  phoneTierLayout?: boolean;
  recordHint?: string;
  onCommit: (value: string) => void;
}) {
  const { value, draft, original, change, discard } = useLabelField(field, "name");
  const { name, effort } = splitModelLabel(original);
  const [customDraft, setCustomDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [effortError, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const errorId = useId();
  const recordId = useId();
  const displayedName = draft?.text ?? name;
  const error = effortError || (draft ? labelIssue(displayedName, effort, original, value) : "");
  const documentedGroups = documentedConfigurationGroups(displayedName);
  const newVendor = isQwen4MaxFamily(displayedName) || isStep5Family(displayedName) || !!documentedGeminiDeepSeekGroup(displayedName) || !!documentedOtherVendorGroup(displayedName);
  const documentedVendor = isClaude56Family(displayedName) || newVendor;
  const authorSetting = newVendor && Boolean(effort) && !documentedGroups?.some(group => group.choices.some(choice => choice.toLowerCase() === effort.toLowerCase()));
  const offersRunMode = documentedGroups?.some(group => group.choices.includes("persistent")) ?? false;
  const effortLabel = `第 ${rowNumber} 行${offersRunMode ? "推理档位或运行模式" : documentedVendor ? "推理档位" : "思考档位"}`;
  const extraEfforts = customEfforts?.filter(choice => !isPresetModelEffort(choice, displayedName) && choice.trim().toLowerCase() !== "persistent");
  const groups = [
    ...(documentedGroups ?? [
      { title: "推理档位", choices: modelReasoningOptions(displayedName) },
      { title: "思考模式", choices: thoughtOptions },
    ]),
    ...(extraEfforts?.length ? [{ title: documentedVendor ? "本榜作者自定（非官方选项）" : "本榜常用", choices: extraEfforts }] : []),
  ];

  useLayoutEffect(() => {
    const panel = popover.current;
    const button = trigger.current;
    if (!open || !panel || !button || !panel.matches(":popover-open")) return;
    positionPopover(panel, button);
    panel.style.visibility = "visible";
    panel.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const viewport = window.visualViewport;
    const reposition = () => positionPopover(panel, button);
    const handleScroll = (event: Event) => { if (event.target !== panel) reposition(); };
    const observer = new ResizeObserver(reposition);
    observer.observe(button);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", reposition);
    viewport?.addEventListener("resize", reposition);
    viewport?.addEventListener("scroll", reposition);
    return () => {
      panel.style.visibility = "";
      observer.disconnect();
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", reposition);
      viewport?.removeEventListener("resize", reposition);
      viewport?.removeEventListener("scroll", reposition);
    };
  }, [open]);

  function commit(nextName: string, nextEffort: string): boolean {
    const normalizedName = nextName.trim();
    const issue = labelIssue(normalizedName, nextEffort, original, value);
    if (issue) {
      if (nextEffort !== effort || !draft) setError(issue);
      return false;
    }
    const nextValue = formatModelLabel(normalizedName, nextEffort, original);
    if ((normalizedName !== name || nextEffort !== effort) && nextValue !== value) onCommit(nextValue);
    discard();
    setError("");
    return true;
  }

  function closePopover(): void {
    popover.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
    setError("");
  }

  function chooseEffort(nextEffort: string): void {
    if (nextEffort && !displayedName.trim()) {
      setError("请填写模型名称。");
      return;
    }
    if (commit(displayedName, nextEffort)) closePopover();
  }

  function saveCustomEffort(): void {
    const nextEffort = customDraft.trim();
    if (!nextEffort) return;
    if (/[\r\n\u2028\u2029]/u.test(nextEffort)) {
      setError("自定义档位须为单行文字。");
      return;
    }
    chooseEffort(nextEffort);
  }

  return (
    <div className={styles.editor} data-phone-tier-layout={phoneTierLayout || undefined}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget) && draft) commit(draft.text, effort);
      }}
      onKeyDown={event => {
        if (event.key !== "Escape" || isComposing(event)) return;
        const showPopover = popover.current?.matches(":popover-open");
        if (!showPopover && !draft && !effortError) return;
        event.preventDefault();
        event.stopPropagation();
        if (showPopover) closePopover();
        else {
          discard();
          setError("");
        }
      }}>
      {recordHint && <small id={recordId} className={styles.recordIdentity} data-tier-record>记录 {recordHint}</small>}
      <div className={styles.row}>
        <input
          type="text"
          className={styles.name}
          aria-label={`第 ${rowNumber} 行模型名称`}
          aria-invalid={Boolean(error) && !open}
          aria-describedby={error && !open ? errorId : undefined}
          id={nameTestId}
          data-testid={nameTestId}
          value={displayedName}
          placeholder="模型名称"
          onChange={event => {
            change(event.currentTarget.value);
            setError("");
          }}
          onKeyDown={event => {
            if (event.key !== "Enter" || isComposing(event)) return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
        />
        <div className={styles.pill} data-has-effort={Boolean(effort)}>
          <button
            ref={trigger}
            type="button"
            className={styles.trigger}
            aria-label={effort ? `${effortLabel}，${authorSetting ? "当前作者登记原词" : "当前"} ${effort}` : effortLabel}
            aria-describedby={recordHint ? recordId : undefined}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={panelId}
            popoverTarget={panelId}
            data-testid={effortTestId}
            disabled={!displayedName.trim()}
            title={authorSetting ? `作者登记：${effort}（保留原词，不自动换算）` : effort || undefined}
            onClick={() => {
              if (popover.current?.matches(":popover-open")) return;
              setCustomDraft(!authorSetting && isPresetModelEffort(effort, name) ? "" : effort);
              setError("");
            }}
          >
            <span className={styles.pillLabel}>{effort || (offersRunMode ? "+ 档位/模式" : "+ 档位")}</span>
            {effort && <span aria-hidden="true">▾</span>}
          </button>
          {effort && <button type="button" className={styles.clearPill}
            aria-label={`清除${effortLabel}`} data-testid={`${effortTestId}-clear`}
            onClick={() => chooseEffort("")}>×</button>}
        </div>
      </div>
      <div ref={popover} id={panelId} popover="auto" role="dialog" aria-label={effortLabel}
        className={`${styles.popover} ${motion.detailReveal}`}
        onToggle={event => setOpen(event.newState === "open")}>
        {open && <>
          {groups.map(({ title, choices }) => (
            <section key={title} aria-label={title}>
              <h3>{title}</h3>
              <div className={styles.chips}>
                {choices.map(choice => <button key={choice} type="button"
                  className={`${styles.chip} ${motion.interactivePill}`}
                  aria-pressed={effort.toLowerCase() === choice.toLowerCase()}
                  data-testid={`${effortTestId}-option-${choice}`}
                  onClick={() => chooseEffort(choice)}>{choice}</button>)}
              </div>
            </section>
          ))}
          <section aria-label={documentedVendor ? "作者自定义运行记录" : "自定义档位"}>
            <label className={styles.sectionLabel} htmlFor={`${panelId}-custom`}>{newVendor ? "作者自定义（保留原词，不自动换算）" : documentedVendor ? "作者自定义（不表示厂商支持）" : "自定义档位"}</label>
            <div className={styles.customRow}>
              <input
                type="text"
                id={`${panelId}-custom`}
                className={styles.customInput}
                aria-invalid={open && Boolean(error)}
                aria-describedby={error && open ? errorId : undefined}
                data-testid={`${effortTestId}-custom`}
                placeholder="输入档位"
                value={customDraft}
                onChange={event => {
                  setCustomDraft(event.currentTarget.value);
                  setError("");
                }}
                onKeyDown={event => {
                  if (event.key !== "Enter" || isComposing(event)) return;
                  event.preventDefault();
                  saveCustomEffort();
                }}
              />
              <button type="button" className={styles.save} data-testid={`${effortTestId}-save`}
                disabled={!customDraft.trim()} onClick={saveCustomEffort}>确定</button>
              {effort && <button type="button" className={styles.chip} data-testid={`${effortTestId}-popover-clear`}
                onClick={() => chooseEffort("")}>清除</button>}
            </div>
          </section>
          {error && <span id={errorId} role="alert" className={styles.error}>{error}</span>}
        </>}
      </div>
      {error && !open && <span id={errorId} role="alert" className={styles.error}>{error}</span>}
    </div>
  );
}
