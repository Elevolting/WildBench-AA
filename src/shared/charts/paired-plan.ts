import { digestBytes } from "../document-digest";

export type PairedCopySha256 = (bytes: Uint8Array) => string;
export type PairedPlan<T> = Generator<Uint8Array<ArrayBuffer>, T, string>;

/** The transaction completes the same steps synchronously that the browser awaits in Web Crypto. */
export function resolvePairedPlan<T>(steps: PairedPlan<T>, hash: PairedCopySha256): T {
  let step = steps.next();
  while (!step.done) {
    const value = hash(step.value);
    if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) throw new TypeError("缺少同步的配对正文 SHA-256。");
    step = steps.next(value);
  }
  return step.value;
}

export async function preparePairedPlan<T>(steps: PairedPlan<T>, check: () => void): Promise<T> {
  check();
  let step = steps.next();
  while (!step.done) {
    const value = await digestBytes(step.value);
    check();
    step = steps.next(value);
  }
  return step.value;
}
