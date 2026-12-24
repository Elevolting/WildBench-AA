import { useLayoutEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type RefObject } from "react";

const narrowQuery = "(max-width: 760px)";
const isNarrow = () => window.matchMedia(narrowQuery).matches;
const isServerNarrow = () => false;

function subscribeNarrow(listener: () => void) {
  const query = window.matchMedia(narrowQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

interface RankingScope {
  library: string | null;
  id: string;
  updatedAt: string;
  rows: readonly { rowId?: string }[];
}

function rankingKey(ranking: RankingScope | undefined, id: string) {
  const parts = /^studio-model-(?:score|cost)-(\d+)$/.exec(id);
  const row = parts && ranking?.rows[Number(parts[1])]?.rowId;
  return ranking && row ? JSON.stringify([ranking.library, ranking.id, row, id]) : null;
}

function rankingTarget(id: string) {
  const pane = document.getElementById("studio-ranking-editor");
  const field = document.getElementById(id);
  if (!pane || !(field instanceof HTMLInputElement) || !pane.contains(field) || field.matches(":disabled, [inert] *")) return null;
  const table = field.closest("table[data-ranking-drag-zone]")?.parentElement;
  return table ? { pane, field, table } : null;
}

interface MatrixPasteScope {
  library: string;
  id: string;
  version: number;
  sessionKey: number;
  draft: { rowIds?: readonly string[]; columnIds?: readonly string[] };
  batchActive: boolean;
  paste: object;
  review: object | null;
  active: boolean;
}

const scoreId = /^studio-matrix-score-(\d+)-(\d+)$/;

function scoreKey(matrix: MatrixPasteScope | undefined, id: string) {
  if (!matrix?.batchActive) return null;
  const parts = scoreId.exec(id);
  if (!parts) return null;
  const row = matrix.draft.rowIds?.[Number(parts[1])];
  const column = matrix.draft.columnIds?.[Number(parts[2])];
  if (!row || !column) return null;
  return JSON.stringify([matrix.library, matrix.id, matrix.version, matrix.sessionKey, id, row, column]);
}

function scoreTarget(id: string) {
  const table = document.getElementById("studio-matrix-batch-table");
  const field = document.getElementById(id);
  if (!(field instanceof HTMLInputElement) || field.type !== "text" || field.inputMode !== "decimal" ||
      !table || !table.contains(field) || field.matches(":disabled, [inert] *")) return null;
  return { table, field };
}

function visible(field: HTMLElement) {
  const { left, top, bottom, right, width, height } = field.getBoundingClientRect();
  if (!height || !width || top < 0 || left < 0 || bottom > window.innerHeight || right > window.innerWidth) return false;
  return [top + 3, top + height / 2, bottom - 3].every(y => field.contains(document.elementFromPoint(left + width / 2, y)));
}

export function useStudioDrawer(ranking?: RankingScope, matrix?: MatrixPasteScope) {
  const pasteBoardId = ranking?.id;
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow, isServerNarrow);
  const [choice, setChoice] = useState<boolean | null>(null);
  const lastField = useRef("");
  const collapsed = choice ?? narrow;
  const cell = useRef<{
    key: string;
    snapshot?: { text: string; left: number; top: number; updatedAt: string };
  } | null>(null);
  useLayoutEffect(() => () => {
    cell.current = null;
  }, [narrow, pasteBoardId, ranking?.library]);
  // Desktop remounts the pane. Restore local scroll only, never focus or values.
  useLayoutEffect(() => {
    const owner = cell.current;
    if (collapsed || !owner?.snapshot || !ranking || narrow) return;
    const saved = owner.snapshot;
    owner.snapshot = undefined;
    const id = lastField.current;
    if (document.activeElement?.id !== "studio-toggle-drawer" || saved.updatedAt !== ranking.updatedAt ||
        owner.key !== rankingKey(ranking, id)) return;
    const target = rankingTarget(id);
    if (!target || target.field.value !== saved.text) return;
    target.table.scrollLeft = saved.left;
    target.pane.scrollTop = saved.top;
  }, [collapsed, narrow, ranking]);
  const paste = useRef<{
    text: string;
    range?: {
      start: number; end: number; direction: HTMLTextAreaElement["selectionDirection"];
      top: number; left: number;
    };
  } | null>(null);
  const score = useRef<{
    key: string;
    snapshot?: {
      text: string; left: number; top: number;
      start: number | null; end: number | null; direction: HTMLInputElement["selectionDirection"];
    };
  } | null>(null);
  useLayoutEffect(() => () => {
    score.current = null;
  }, [narrow, matrix?.library, matrix?.id, matrix?.version, matrix?.sessionKey, matrix?.draft, matrix?.batchActive]);
  const pasteFrame = useRef<number | null>(null);
  function cancelPasteFrame() {
    if (pasteFrame.current !== null) cancelAnimationFrame(pasteFrame.current);
    pasteFrame.current = null;
  }
  // A pending return belongs only to this mounted editor and layout class.
  useLayoutEffect(() => () => {
    cancelPasteFrame();
    paste.current = null;
  }, [pasteBoardId, narrow, matrix?.library, matrix?.id, matrix?.version, matrix?.sessionKey,
    matrix?.draft, matrix?.paste, matrix?.review, matrix?.active]);
  function remember(event: FocusEvent<HTMLDivElement>) {
    // The breakpoint chooses the initial layout. Never unmount an in-use
    // inspector or its modal drafts when the screen rotates or zoom changes.
    if (choice === null && event.target instanceof HTMLElement &&
        event.target.closest("dialog[open], input, textarea, select, [contenteditable=true]")) setChoice(false);
    paste.current = null;
    const row = !narrow && ranking && event.target instanceof HTMLInputElement ? rankingKey(ranking, event.target.id) : null;
    cell.current = row ? { key: row } : null;
    const key = event.target instanceof HTMLInputElement ? scoreKey(matrix, event.target.id) : null;
    score.current = key ? { key } : null;
    if (event.target instanceof HTMLElement && event.target.id) lastField.current = event.target.id;
  }
  function toggle(preview: RefObject<HTMLElement | null>) {
    const awaitingFrame = pasteFrame.current !== null;
    cancelPasteFrame();
    setChoice(!collapsed);
    const id = lastField.current;
    if (!collapsed && !narrow && ranking && cell.current) {
      const target = rankingTarget(id);
      if (!target || cell.current.key !== rankingKey(ranking, id)) cell.current = null;
      else cell.current.snapshot = {
        text: target.field.value, left: target.table.scrollLeft, top: target.pane.scrollTop, updatedAt: ranking.updatedAt,
      };
      return;
    }
    // Restore joined scores only by the original work, session, revision and axes.
    const owner = score.current?.key === scoreKey(matrix, id) ? score.current : null;
    if (owner && !collapsed) {
      const target = scoreTarget(id);
      if (!target) score.current = null;
      else if (!awaitingFrame || !owner.snapshot) {
        const { field, table } = target;
        score.current = {
          key: owner.key,
          snapshot: {
            text: field.value, left: table.scrollLeft, top: table.scrollTop,
            start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection,
          },
        };
      }
      if (!narrow) return;
      // A narrow close still moves focus to the preview below.
    } else if (collapsed && matrix && scoreId.test(id)) {
      if (!owner) return; // Never fall back to an index after a scope change.
      const saved = owner.snapshot;
      const trigger = document.activeElement;
      if (!saved || trigger?.id !== "studio-matrix-toggle-drawer") return;
      pasteFrame.current = requestAnimationFrame(() => {
        pasteFrame.current = null;
        if (score.current !== owner || owner.snapshot !== saved || owner.key !== scoreKey(matrix, id) ||
            document.activeElement !== trigger || !document.hasFocus() || isNarrow() !== narrow) return;
        const target = scoreTarget(id);
        if (!target || target.field.value !== saved.text) return;
        const { field, table } = target;
        table.scrollLeft = saved.left;
        table.scrollTop = saved.top;
        // Avoid aligning to the top edge while the narrow drawer is animating in.
        if (narrow || !visible(field)) {
          field.scrollIntoView({ behavior: "instant", block: narrow ? "center" : "nearest", inline: "nearest" });
        }
        field.focus({ preventScroll: true });
        if (saved.start !== null && saved.end !== null) {
          field.setSelectionRange(saved.start, saved.end, saved.direction ?? undefined);
        }
      });
      return;
    }
    const direction = matrix && /^studio-matrix-paste-direction-\d+$/.test(id);
    const matrixField = matrix && (id === "studio-matrix-paste-input" || direction);
    // Only a joined matrix paste field opts into desktop selection recovery.
    if (!narrow && !(matrixField && matrix.active)) return;
    if (matrixField && !matrix.active && collapsed) return;
    if ((pasteBoardId && id === "studio-paste-input") || (matrixField && matrix.active)) {
      if (collapsed) {
        const saved = paste.current;
        const trigger = document.activeElement;
        pasteFrame.current = requestAnimationFrame(() => {
          pasteFrame.current = null;
          if (!saved || paste.current !== saved) return;
          paste.current = null;
          const field = document.getElementById(id);
          if (!(field instanceof HTMLTextAreaElement || (direction && field instanceof HTMLSelectElement)) ||
              field.value !== saved.text || document.activeElement !== trigger || !document.hasFocus() || isNarrow() !== narrow) return;
          if (matrixField && field.matches(":disabled, [inert] *")) return;
          if (!matrixField || !visible(field)) field.scrollIntoView({ behavior: "instant", block: "center" });
          field.focus({ preventScroll: true });
          if (field instanceof HTMLTextAreaElement && saved.range) {
            const { start, end, direction, top, left } = saved.range;
            field.setSelectionRange(start, end, direction);
            field.scrollTop = top;
            field.scrollLeft = left;
          }
        });
        return;
      }
      // Focus has already moved to the drawer button. Read the live selection
      // before React unmounts the textarea, not the range at last focus.
      const field = document.getElementById(id);
      // An immediate second collapse can precede the first focus frame.
      // Do not replace a pending range with an untouched new node's 0:0.
      if (direction && field instanceof HTMLSelectElement) {
        // The review owns this choice. Restore only focus, never the value.
        paste.current = { text: field.value };
      } else if (!(field instanceof HTMLTextAreaElement)) paste.current = null;
      else if (!awaitingFrame || field.value !== paste.current?.text) {
        paste.current = { text: field.value, range: {
          start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection,
          top: field.scrollTop, left: field.scrollLeft,
        } };
      }
    } else paste.current = null;
    // Keep desktop focus on the toggle when closing; do not scroll the canvas.
    if (!narrow) return;
    const closingSelection = paste.current !== null || (!collapsed && owner !== null);
    const trigger = document.activeElement;
    const frame = requestAnimationFrame(() => {
      if (closingSelection) {
        pasteFrame.current = null;
        if (document.activeElement !== trigger || !document.hasFocus()) return;
      }
      const field = collapsed ? document.getElementById(lastField.current) : preview.current;
      if (!field) return;
      // On narrow ranking drawers the table's entry motion can move a
      // start-aligned numeric field above the viewport after focus returns.
      const rankingNumber = collapsed && pasteBoardId && /^studio-model-(score|cost)-\d+$/.test(field.id);
      field.scrollIntoView({ behavior: "instant", block: rankingNumber ? "center" : "start", inline: "nearest" });
      field.focus({ preventScroll: true });
    });
    if (closingSelection) pasteFrame.current = frame;
  }
  return { collapsed, remember, toggle, expand: () => setChoice(false), collapse: () => setChoice(true) };
}
