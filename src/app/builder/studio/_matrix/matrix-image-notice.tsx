import { createContext, useContext, type ComponentPropsWithoutRef, type RefCallback } from "react";

// Report the active chart's empty branch, including locally selected comparison pairs.
export const MatrixImageNoticeRef = createContext<RefCallback<HTMLParagraphElement> | null>(null);

export function MatrixImageNotice(props: ComponentPropsWithoutRef<"p">) {
  const report = useContext(MatrixImageNoticeRef);
  return <p {...props} role="status" ref={report} />;
}
