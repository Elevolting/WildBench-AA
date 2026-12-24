import type { ReactNode } from "react";
import { WorkSession } from "./work-session";

import { BuilderCopyNotices } from "./previous-png-copy-notice";

export default function BuilderLayout({ children }: { children: ReactNode }) {
  return <BuilderCopyNotices><WorkSession>{children}</WorkSession></BuilderCopyNotices>;
}
