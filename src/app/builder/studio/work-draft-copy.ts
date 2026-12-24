import { normalizeDocument, type Item } from "../../../shared/work-items";
import { joinedHeaders, pinWorkVisit } from "../work-session-headers";
import { workClient, WorkConflict } from "./work-client";

export function verifyCopyLibrary(library: string) {
  if ((joinedHeaders()["X-WildBench-Library"] ?? "") !== library) {
    throw new WorkConflict("工作库已切换，请回到原库核对副本。");
  }
}

// A draft copy is a new work, not a rename of its source. Bind both the
// initial receipt and subsequent saves to the exact request and library.
export function prepareCopyVersion(library: string, item: Item, text: string) {
  // Local validation cannot lose an ACK. Keep its errors editable, and pass
  // the original text to save() so normalization happens only once per path.
  const expected = normalizeDocument(item.body.kind, text);
  const verify = pinWorkVisit(library || undefined);
  return async (): Promise<Item> => {
    verify();
    if (item.id !== item.body.id) throw new WorkConflict("副本标识不一致。");
    const saved = await workClient.save(item, text, { operationId: crypto.randomUUID(), verify });
    verify();
    if (saved?.id !== item.id || saved.body?.id !== item.id || saved.version !== item.version + 1 ||
        saved.body.kind !== item.body.kind || saved.body.document !== expected) {
      throw new WorkConflict("副本回执的标识、版本或内容不一致。");
    }
    return saved;
  };
}

// directory(id) normally falls back to the first active item. Never follow
// that fallback when reconciling the identity of an acknowledged copy.
export function verifyCopyDirectory(library: string, saved: Item,
    result: Pick<Awaited<ReturnType<typeof workClient.directory>>, "current" | "items">) {
  verifyCopyLibrary(library);
  const { current } = result;
  const matching = result.items.filter(row => row.id === saved.id);
  if (matching.length !== 1 || matching[0].trashed !== false || matching[0].kind !== saved.body.kind ||
      !current || current.id !== saved.id || current.body?.id !== saved.id || current.body.kind !== saved.body.kind ||
      !Number.isSafeInteger(current.version) || current.version !== matching[0].version || current.version < saved.version ||
      (current.version === saved.version && current.body.document !== saved.body.document)) {
    throw new WorkConflict("副本不在活动目录中或版本不一致，请核对回收站和其他窗口。");
  }
  normalizeDocument(current.body.kind, current.body.document);
}
