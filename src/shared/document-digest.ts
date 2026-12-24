import { exactUtf8 } from "./document-text";

export async function digestBytes(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function textDigest(text: string) {
  return digestBytes(exactUtf8(text));
}
