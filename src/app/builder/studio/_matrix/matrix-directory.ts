import { projectMenuLabels } from "../../project-menu-labels";

const storageKey = "aa-builder-matrix-v2";
const prefix = `${storageKey}:`;

export function matrixWorkId(key: string): string | null {
  return key.startsWith(`${prefix}work-`) ? key.slice(prefix.length) : null;
}

export function draftStorageKey(draftId: string | null): string {
  return draftId === null ? storageKey : `${storageKey}:${draftId}`;
}

interface MatrixDocument {
  id: string;
  title: string;
}

export function matrixDocumentOptions(documents: readonly MatrixDocument[], active: MatrixDocument): MatrixDocument[] {
  const titles = new Map([["", "主对比表"], ...documents.map(({ id, title }) => [id, title] as const)]);
  titles.set(active.id, active.title);
  const labels = projectMenuLabels([...titles.values()]);
  return [...titles.keys()].map((id, index) => ({ id, title: labels[index] }));
}

export function matrixDocumentTitle(raw: string): string {
  let title = "需要恢复的矩阵";
  try {
    const value: unknown = JSON.parse(raw);
    const spec = value && typeof value === "object" && "spec" in value ? value.spec : value;
    if (spec && typeof spec === "object" && "title" in spec && typeof spec.title === "string") title = spec.title;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    // Keep damaged documents accessible through the existing raw recovery download.
  }
  return title;
}

export function listMatrixDocuments(): MatrixDocument[] {
  const storage = window.localStorage;
  const documents = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key === null || (key !== storageKey && !key.startsWith(prefix))) continue;
    const id = key === storageKey ? "" : key.slice(prefix.length);
    const raw = storage.getItem(key);
    if (raw === null) continue;
    documents.push({ id, title: matrixDocumentTitle(raw) });
  }
  return documents.sort((left, right) => left.id.localeCompare(right.id));
}
