import { privateMatrixKind } from "../../../shared/matrix-work-kind";

/** An additional client boundary even if a stale or erroneous ordinary response
 * includes a private body. Ordinary work actions must not open or export it. */
export function isCenterPrivateMatrixText(text: unknown): boolean {
  return privateMatrixKind(text) !== undefined;
}

export const centerPrivateMatrixNotice="这是受保护原值作品。请从原工作库使用对应的明确入口；普通打开、复制及便携 JSON 不读取私有原值。";
