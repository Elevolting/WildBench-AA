import { sameDocumentValue } from "../../shared/document-json";
import type { FigureStyle } from "../../shared/figure-style";
import { validId } from "../../shared/work-library";

/** In-memory only. Issued by a verified save, never by rendering an optimistic preview. */
export interface ConfirmedFigureUndo {
  workKey: string;
  libraryId: string;
  version: number;
  operationId: string;
  before?: FigureStyle;
  after?: FigureStyle;
}

interface FigureTarget {
  workKey: string;
  libraryId?: string;
  revision?: number;
  value?: FigureStyle;
  confirmedUndo?: ConfirmedFigureUndo;
}

/** Two identical paints do not imply the same author. A refresh, another write
 * (including an ABA change) or a new cold session cannot inherit undo rights. */
export function ownedFigureUndo(target: FigureTarget) {
  const edit = target.confirmedUndo;
  if (!edit || !target.libraryId || edit.workKey !== target.workKey || edit.libraryId !== target.libraryId ||
      !validId(edit.operationId) || !Number.isSafeInteger(edit.version) || edit.version < 1 ||
      edit.version !== target.revision || !sameDocumentValue(edit.after, target.value) ||
      sameDocumentValue(edit.before, edit.after)) return;
  return edit;
}
