/** Legacy local records use the unsigned FNV-1a value over UTF-16 code units. */
export function draftChecksum(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return value >>> 0;
}

export function fingerprint(text: string): string {
  return draftChecksum(text).toString(16);
}

export function encodeDraft(text: string): string {
  return JSON.stringify([draftChecksum(text), text]);
}
