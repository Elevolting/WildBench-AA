import type { ReactNode } from "react";
import { WorkSession } from "./work-session";

export default function BuilderLayout({ children }: { children: ReactNode }) {
  return <WorkSession>{children}</WorkSession>;
}
