import { assertLinkedMatrixWorkSourceUnchanged, linkedGalleryOperationPrefix, linkedMatrixWorkMode,
  readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument } from "../../../../shared/matrix-linked-work";
import { createProtectedMatrixTransport, ProtectedMatrixSaveUnconfirmed, ProtectedMatrixWriteRefused }
  from "./studio-protected-matrix-transport";

export class LinkedWriteRefused extends ProtectedMatrixWriteRefused {}
export class LinkedSaveUnconfirmed extends ProtectedMatrixSaveUnconfirmed {}

const linked = createProtectedMatrixTransport({
  mode: linkedMatrixWorkMode,
  creationPrefix: linkedGalleryOperationPrefix,
  label: "档位",
  conflictCode: "LINKED_MATRIX_SOURCE_CONFLICT",
  conflictMessage: "原始整组档位或绑定已变化，未写入。请在原库核对。",
  Refused: LinkedWriteRefused,
  Unconfirmed: LinkedSaveUnconfirmed,
  read: readLinkedMatrixWorkDocument,
  write: writeLinkedMatrixWorkDocument,
  libraryOf: work => work.source.library,
  assertEdit: assertLinkedMatrixWorkSourceUnchanged,
});

export const proveStudioLinkedHead = linked.prove;
export const readStudioLinkedItem = linked.read;
export const submitStudioLinkedItem = linked.submit;
export const prepareStudioLinkedSave = linked.prepareSave;
