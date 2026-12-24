import { Frame, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { figureLayoutSlots, figureLayoutSnapshot, framePresets, parseFigureFrame, unframedTable, updateFigureLayouts,
  type FigureFrame, type FigureLayoutSlot } from "../../shared/figure-frame";
import { ChoiceSelect } from "./choice-select";
import { applyFramePreset, newFrameLayout, updateFrameField } from "./figure-frame-draft";
import { FrameColumnFields, useFrameColumns, type FrameMeasure } from "./frame-column-fields";
import { FrameFooter } from "./frame-footer";
import { FramePaperAppearanceFields, hasInvalidFrameNumber, type FrameNumberText } from "./frame-paper-appearance-fields";
import { FramePreview } from "./frame-preview";
import { FrameShelfActions, loadFrameShelf, useFrameShelf } from "./frame-shelf-fields";
import { FrameTableAppearanceFields } from "./frame-table-appearance-fields";
import { FrameRankTint, FrameRowEmphasis, useFrameTableInputs } from "./frame-table-inputs";
import type { FigureAspectGeometry } from "./figure-frame-content";
import type { MatrixFrameContextFocus } from "./studio/_matrix/matrix-preview-context";
import type { ExportHead } from "./live-export-head";
import controls from "./builder.module.css";
import styles from "./figure-frame-editor.module.css";
import motion from "./motion.module.css";

export type FrameEditorProps = {
  owner: string;
  libraryId?: string;
  revision?: number | null;
  value?: FigureFrame;
  disabled?: boolean;
  nativeMatrixTable?: boolean;
  shareReader?: { denseVertical: boolean };
  sourcePlacement?: boolean;
  watermarkPlacement?: boolean;
  legendPlacement?: boolean;
  plotResize?: boolean;
  readAspectInk?: () => FigureAspectGeometry | undefined;
  readAspectViewport?: () => number | undefined;
  tableRows?: readonly { key: string; label: string }[];
  rankMeasures?: readonly FrameMeasure[];
  initialMatrixFocus?: MatrixFrameContextFocus;
  slotExportHead?: ExportHead;
  readAppliedSlotCard?: () => HTMLElement | null;
  onApply: (frame: FigureFrame | undefined) => void;
  renderPreview?: (frame: FigureFrame, paperPreview?: boolean, referenceWidth?: number, savedSlotProof?: boolean, naturalPlotPreview?: boolean) => ReactNode;
};

const layoutName: Record<FigureLayoutSlot, string> = { "16:9": "横版", "1:1": "方版", "9:16": "竖版" };
const focusTargets = {
  column: { suffix: "-rank-column", label: "设置所选列排版" },
  table: { suffix: "-table-density", label: "设置整表密度" },
  canvas: { suffix: "-ratio", label: "设置画布比例与留白" },
};

type Session = ReturnType<typeof loadFrameShelf> & {
  initial: FigureFrame;
  revision?: number | null;
  aspectSource?: FigureAspectGeometry;
  viewport?: number;
  signal: AbortSignal;
};

export function FigureFrameEditor(props: FrameEditorProps) {
  return <FrameDialog key={JSON.stringify([props.libraryId ?? null, props.owner])} {...props} />;
}

/** Mount the inspector only for an open visit. A revision change keeps the draft available. */
function FrameDialog(props: FrameEditorProps) {
  const { libraryId, revision, value, rankMeasures, disabled, initialMatrixFocus } = props;
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [session, setSession] = useState<Session>();
  const visit = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => visit.current?.abort(), []);

  function open() {
    if (disabled || !dialog.current || dialog.current.open) return;
    const initial = value ?? (rankMeasures ? { ...framePresets[0].frame, tableOnly: true } : framePresets[0].frame);
    visit.current = new AbortController();
    setSession({ revision, initial: figureLayoutSnapshot(initial), signal: visit.current.signal,
      aspectSource: props.readAspectInk?.(), viewport: props.readAspectViewport?.(), ...loadFrameShelf(libraryId) });
    dialog.current.showModal();
  }

  function close() {
    if (dialog.current?.open) return;
    visit.current?.abort();
    setSession(undefined);
    trigger.current?.focus();
  }

  return <>
    <button ref={trigger} type="button" data-testid="frame-open" className={`${controls.iconBtn} ${motion.interactivePill}`}
      onClick={open} aria-disabled={disabled || undefined} aria-haspopup="dialog" aria-controls={id}>
      <Frame size={16} aria-hidden="true" /> {initialMatrixFocus ? focusTargets[initialMatrixFocus.kind].label : "外框与画布"}
    </button>
    <dialog ref={dialog} data-testid="frame-dialog" id={id} className={`${styles.dialog} ${motion.dialogEnter}`} data-export-exclude="true"
      aria-labelledby={id + "-heading"} onClose={close}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === "Enter" && (event.repeat || event.nativeEvent.isComposing || event.target instanceof HTMLInputElement)) event.preventDefault();
      }}>
      <header>
        <h3 id={id + "-heading"}>外框与画布</h3>
        <button type="button" aria-label="关闭外框" data-testid="frame-close" onClick={() => dialog.current?.close()}><X size={17} aria-hidden="true" /></button>
      </header>
      {session && <FrameInspector id={id} editor={props} session={session} close={() => dialog.current?.close()} />}
    </dialog>
  </>;
}

type InspectorProps = { id: string; editor: FrameEditorProps; session: Session; close: () => void };

function FrameInspector({ id, editor, session, close }: InspectorProps) {
  const { value, revision, libraryId, rankMeasures, initialMatrixFocus, tableRows, nativeMatrixTable, disabled } = editor;
  const stale = revision !== session.revision;
  const previewRoot = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(session.initial);
  const [slot, setSlot] = useState<FigureLayoutSlot>();
  const [numberText, setNumberText] = useState<FrameNumberText>({});
  const [notice, setNotice] = useState(session.notice);
  const baseline = slot ? value?.layouts?.[slot] ?? newFrameLayout(session.initial, slot) : session.initial;
  const table = useFrameTableInputs(setDraft);
  const columns = useFrameColumns({ draft, setDraft, rankMeasures, previewRoot, setNotice, disabled: stale || !!disabled,
    initialKey: initialMatrixFocus?.kind === "column" ? initialMatrixFocus.rankKey : undefined });
  const preview = parseFigureFrame(draft);
  const validDraft = columns.valid && table.valid && !hasInvalidFrameNumber(numberText) ? preview : null;
  const shelf = useFrameShelf({ libraryId, initial: session.shelf, signal: session.signal, validDraft, setNotice,
    onPreset(preset) {
      setDraft(prior => applyFramePreset(prior, preset, slot));
      setNumberText({});
      table.clear();
    },
  });

  const focusField = initialMatrixFocus && focusTargets[initialMatrixFocus.kind].suffix;
  useLayoutEffect(() => {
    if (!focusField) return;
    const ticket = requestAnimationFrame(() => {
      const field = document.getElementById(id + focusField);
      if (field?.closest("dialog[open]")?.id === id) {
        field.scrollIntoView({ block: "nearest", inline: "nearest" });
        field.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(ticket);
  }, [focusField, id]);

  function change<K extends keyof FigureFrame>(field: K, next: FigureFrame[K]) {
    setDraft(prior => updateFrameField(prior, field, next));
    shelf.cancelDelete();
  }

  function previewLayout(next: string) {
    if (stale || disabled) return;
    if (!validDraft || JSON.stringify(draft) !== JSON.stringify(baseline)) {
      setNotice("这版还有未保存的调整。请先应用，或取消后重开，再切换版式。");
      return;
    }
    const pick = figureLayoutSlots.find(ratio => ratio === next);
    const saved = pick && value?.layouts?.[pick];
    setSlot(pick);
    setDraft(pick ? saved ?? newFrameLayout(session.initial, pick) : session.initial);
    setNumberText({});
    table.clear();
    columns.clearWidths();
    shelf.choose("");
    setNotice(pick ? `正在${saved ? "预览" : "准备"}${layoutName[pick]}，未更改作品。` : "");
  }

  function finish(action: "apply" | "reset" | "cancel") {
    if (session.signal.aborted) return;
    if (action === "cancel") return close();
    if (stale || disabled) return;
    try {
      let next: FigureFrame | undefined;
      if (action === "reset") next = updateFigureLayouts(value, value && unframedTable(value), undefined);
      else {
        if (!validDraft) return;
        next = updateFigureLayouts(value, validDraft.tableOnly ? unframedTable(validDraft) : validDraft, slot);
      }
      if (JSON.stringify(next) !== JSON.stringify(value)) editor.onApply(next);
      close();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "外框未应用。");
    }
  }

  return <>
    <div className={styles.fields} onChangeCapture={shelf.cancelDelete}>
      <div className={styles.full + " " + styles.previewGroup}>
        <label>外框预设
          <ChoiceSelect id={id + "-preset"} aria-label="外框预设" value={shelf.selected}
            options={shelf.options} onChange={shelf.choose} />
        </label>
        <label>本作品版式
          <ChoiceSelect id={id + "-layout-slot"} aria-label="本作品版式" value={slot ?? ""}
            options={[{ value: "", label: "当前画布" }, ...figureLayoutSlots.map(ratio => ({
              value: ratio, label: `${layoutName[ratio]} ${ratio}${value?.layouts?.[ratio] ? " · 已保存" : " · 新建"}`,
            }))]} onChange={previewLayout} />
        </label>
        <FramePreview editor={editor} id={id} draft={draft} setDraft={setDraft} preview={preview} validDraft={validDraft}
          previewRoot={previewRoot} initialViewport={session.viewport} aspectSource={session.aspectSource}
          slot={slot} stale={stale} selected={shelf.selected} selectedRank={columns.byKey.has(columns.rankKey)}
          resize={columns.resize} setNotice={setNotice} cancelDelete={shelf.cancelDelete} />
      </div>
      {rankMeasures && <FrameTableAppearanceFields id={id} nativeMatrixTable={nativeMatrixTable} draft={draft} {...table.fields} />}
      {tableRows && <FrameRowEmphasis id={id} draft={draft} setDraft={setDraft} tableRows={tableRows} />}
      {rankMeasures && !nativeMatrixTable && <FrameRankTint id={id} draft={draft} setDraft={setDraft} />}
      {rankMeasures && <FrameColumnFields id={id} draft={draft} setDraft={setDraft} columns={columns}
        canPreview={!!editor.renderPreview} nativeMatrixTable={nativeMatrixTable} />}
      <FramePaperAppearanceFields id={id} draft={draft} numberText={numberText} change={change}
        recordNumberText={(field, raw) => setNumberText(prior => ({ ...prior, [field]: raw }))} />
      <FrameShelfActions {...shelf.actions} />
      {(notice || stale || !validDraft) && <p data-testid="frame-notice" className={styles.full} role="status">
        {stale ? "作品版本已变化。请先保存为预设，再重新打开作品。" : !validDraft ? "请输入控件范围内的整数。" : notice}
      </p>}
    </div>
    <FrameFooter showReset={!!value && !value.tableOnly} canReset={!stale && !disabled}
      canApply={!stale && !disabled && !!validDraft} onAction={finish}
      applyLabel={slot ? `保存${layoutName[slot]}并应用` : "应用到作品"} />
  </>;
}
