import { sameDocumentValue } from "../../../../shared/document-json";
import { readMatrixFile, serializeMatrixDraft } from "../../../../shared/matrix-document";
import { defaultMatrixPresentation } from "../../../../shared/matrix-presentation";
import { normalizeDocument, type Item } from "../../../../shared/work-items";
import { joinedHeaders } from "../../work-session-headers";
import { figureStatus, verifyFigure, type FigureRecovery } from "../figure-recovery";
import { workClient, WorkConflict } from "../work-client";

/**
 * Reconstruct a single appearance change from the exact work version.
 * A retry can prove receipt or send the same operation, but never re-apply an
 * old style to a changed matrix or promote a numerically identical peer edit.
 */
export async function saveMatrixFigure(selected: Item, document: string, edit: FigureRecovery) {
  const { id, library, version, operationId, after } = edit.intent;
  const conflict = () => new WorkConflict("矩阵或样式已变化，请核对原版本和本机待稿。");
  function check() {
    verifyFigure(edit);
    if (joinedHeaders()["X-WildBench-Library"] !== library || selected.body.kind !== "matrix" ||
        selected.id !== id || selected.body.id !== id || selected.version !== version) throw conflict();
  }
  check();
  const before = readMatrixFile(selected.body.document);
  const presentation = before.presentation ?? defaultMatrixPresentation("table");
  if (figureStatus(edit, { id, library, version, kind: "matrix" }, presentation.figureStyle) !== "retry") {
    throw conflict();
  }
  const desired = normalizeDocument("matrix", serializeMatrixDraft({ ...before,
    presentation: { ...presentation, figureStyle: after ?? undefined } }));
  if (normalizeDocument("matrix", document) !== desired) throw conflict();
  async function read() {
    const head = await workClient.read(id);
    check();
    if (head.id !== id || head.body.id !== id || head.body.kind !== "matrix" || head.version < version) throw conflict();
    return head;
  }
  const current = await read();
  if (current.version === version) {
    if (!sameDocumentValue(readMatrixFile(current.body.document), before)) throw conflict();
    let uncertain = false;
    try {
      const saved = await workClient.save(current, desired, { operationId, verify: () => { uncertain = true; } });
      if (saved.version !== version + 1 || saved.id !== id || saved.body.id !== id ||
          saved.body.kind !== "matrix" || saved.body.document !== desired) throw conflict();
    } catch (issue) {
      if (!uncertain) throw issue;
    }
  }
  check();
  const receipt = await workClient.matrixReceipt(current, operationId);
  check();
  if (receipt.acceptedVersion !== version + 1 || receipt.version !== receipt.acceptedVersion) {
    throw new WorkConflict(`未核实此次样式保存或活动版本已变化（v${receipt.version}）。请保留待稿核对。`);
  }
  const head = await read();
  if (head.version !== receipt.acceptedVersion || head.body.document !== desired) throw conflict();
  return { before: selected, after: head };
}
