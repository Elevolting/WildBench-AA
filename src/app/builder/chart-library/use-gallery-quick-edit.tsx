import { applyGalleryColumnMark, galleryColumnEditorKey } from "../../../shared/charts/gallery-column-presentation";
import { GalleryColumnEditor, type GalleryColumnDraft } from "./gallery-column-editor";
import { type RefObject, useCallback, useRef, useState } from "react";
import type { useProviderLogoWrites } from "../use-provider-logo-writes";
import { useGalleryEditFocus } from "./use-gallery-edit-focus";
import { type LibraryCard } from "./chart-library-session";
import type { ChartSpec } from "../../../shared/charts/chart-spec";
import type { joinedCharts } from "./joined-charts";

export type GalleryOwner = { library: string; id: string; version: number };
type InlineDraft =
  | { kind: "title"; draft: GalleryOwner & { value: string } }
  | { kind: "column"; draft: GalleryColumnDraft; error: string };

interface QuickEditProps {
  current: LibraryCard;
  spec: ChartSpec;
  library: string | undefined;
  shared: ReturnType<typeof joinedCharts> | undefined;
  blocked: boolean;
  card: RefObject<HTMLElement | null>;
  pendingSaves: ReturnType<typeof useProviderLogoWrites>["pendingSaves"];
  invalidateImport: () => void;
  setError: (message: string) => void;
}

export function useGalleryQuickEdit({ current, spec, library, shared, blocked, card, pendingSaves,
    invalidateImport, setError }: QuickEditProps) {
  const work = shared?.read();
  const [edit, setEdit] = useState<InlineDraft>();
  const editing = useRef(false);
  const isEditing = useCallback(() => editing.current, []);
  const titleTrigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useGalleryEditFocus(current.id, shared, isEditing);
  const title = edit?.kind === "title" ? edit.draft : undefined;
  const column = edit?.kind === "column" ? edit.draft : undefined;
  const base = work?.base;
  const owner = library && base?.version && base.id === current.id ? { library, id: base.id, version: base.version } : undefined;
  const canStart = !!owner && !!shared && !blocked && !edit && !current.protectedBox && !current.protectedInterval;
  const matches = !!title && title.library === library && title.id === current.id && title.version === base?.version;
  const displacedTitle = !!title && !matches && work?.status === "saved" && base?.id === current.id;

  function canEditHead(target: GalleryOwner) {
    const latest = shared?.read();
    return library === target.library && shared?.viewLibrary() === target.library &&
      current.id === target.id && latest?.base?.id === target.id && latest.base.version === target.version &&
      latest.status === "saved" && !latest.dirty && !latest.copying && !latest.review && !latest.templateDraft &&
      !latest.edits?.files.length && !pendingSaves().length && !current.protectedInterval && !current.protectedBox;
  }

  function close(target: () => HTMLElement | SVGElement | null) {
    editing.current = false;
    setEdit(undefined);
    if (edit && edit.draft.library === library && edit.draft.version === base?.version) {
      returnFocus(edit.draft.id, target);
    }
  }

  function startTitle() {
    if (!owner || !canStart || editing.current) return;
    editing.current = true;
    invalidateImport();
    setEdit({ kind: "title", draft: { ...owner, value: current.spec.title } });
    setError("");
  }

  function closeTitle() {
    close(() => titleTrigger.current);
    setError("");
  }

  function keepTitle() {
    if (!title || !shared || !editing.current) return;
    const text = title.value.trim();
    if (!text || text.length > 100) return;
    if (!canEditHead(title)) {
      setError("图表版本已变化。标题未保存，请取消后重新打开。");
      return;
    }
    if (text === current.spec.title || shared.applyVisual({ ...current, spec: { ...current.spec, title: text } })) closeTitle();
  }

  const inlineTitle = owner ? {
    available: canStart, value: matches ? title?.value : undefined,
    start: startTitle, save: keepTitle, cancel: closeTitle,
    change: (value: string) => setEdit(previous => previous?.kind === "title"
      ? { ...previous, draft: { ...previous.draft, value } } : previous),
  } : undefined;

  function startColumn(target: string, _trigger: Element, paint: string, metric: string) {
    if (!canStart || !owner || editing.current || spec.kind !== "column") return;
    const index = spec.rows.findIndex((row, i) => galleryColumnEditorKey(row, i) === target);
    const axis = spec.measures.findIndex(m => m.label === metric);
    if (index < 0 || axis < 0) return;
    const row = spec.rows[index];
    const value = row.values[axis];
    if (value === null) return;
    const mark = current.appearance.columnMarks?.find(item => item.id === row.galleryRowId);
    editing.current = true;
    invalidateImport();
    setEdit({ kind: "column", error: "", draft: { ...owner, target,
      name: row.name, provider: row.provider, sourcePosition: index + 1, metric,
      value: String(value) + (spec.measures[axis].unit ? " " + spec.measures[axis].unit : ""),
      defaultColor: /^#[a-f0-9]{6}$/i.test(paint) ? paint : "#694795", color: mark?.color, label: mark?.label } });
  }

  function closeColumn(target: string) {
    close(() => card.current?.querySelector<SVGElement>(`[data-gallery-column-edit="${CSS.escape(target)}"]`) ?? null);
  }

  function columnError(error: string) {
    setEdit(previous => previous?.kind === "column" ? { ...previous, error } : previous);
  }

  function keepColumn(options: { label?: string; color?: string }) {
    if (!editing.current || !column || !shared || current.spec.kind !== "column") return;
    if (!canEditHead(column)) {
      columnError("图表版本已变化，未保存。请取消后重新选柱子。");
      return;
    }
    try {
      const next = applyGalleryColumnMark(current.spec, current.appearance.columnMarks ?? [], column.target,
        options, () => "col-" + crypto.randomUUID());
      if (next) {
        const appearance = { ...current.appearance };
        if (next.marks.length) appearance.columnMarks = next.marks;
        else delete appearance.columnMarks;
        invalidateImport();
        shared.save({ ...current, spec: next.spec, appearance });
      }
      const index = column.sourcePosition - 1;
      closeColumn(next ? galleryColumnEditorKey(next.spec.rows[index], index) : column.target);
    } catch (error) { columnError(error instanceof Error ? error.message : "未能保存柱子外观。"); }
  }

  return {
    isEditing, active: !!edit, titleTrigger, inlineTitle, closeTitle, canEditHead, returnFocus,
    displacedTitle,
    onColumnActivate: canStart && spec.kind === "column" ? startColumn : undefined,
    columnDialog: edit?.kind === "column" && <GalleryColumnEditor draft={edit.draft} error={edit.error}
      onClose={() => closeColumn(edit.draft.target)} onApply={keepColumn} />,
  };
}
