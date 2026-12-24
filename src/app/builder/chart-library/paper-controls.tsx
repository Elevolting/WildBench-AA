"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import styles from "./library.module.css";

type ToolName = "title" | "selection" | "thresholds" | "metric" | "column-hint";
type Outlet={host:HTMLElement|null;locked:boolean;pending:boolean};
const PaperTools = createContext<Outlet | undefined>(undefined);

/** The gallery provides a rail outside its zoom/scroll viewport. Studio can
 * use a local sibling. Proofs and batch cards contain only the author's ink. */
export function PaperToolBoundary({children,external,proof,locked,pending}:{
  children:ReactNode;external?:HTMLElement|null;proof:boolean;locked?:boolean;pending?:boolean;
}){
  const [local,setLocal]=useState<HTMLDivElement|null>(null);
  return <PaperTools.Provider value={{host:proof?null:external===undefined?local:external,locked:!!locked,pending:!!pending}}>
    {children}
    {!proof && external===undefined && <div ref={setLocal} role="group" aria-label="累计图操作与明细"
      data-cumulative-paper-tools="" data-export-exclude="true" className={styles.cumulativePaperTools}/>}
  </PaperTools.Provider>;
}

/** Move the actual application control, including its focus/ref/update logic;
 * do not clone controls, synthesize dimensions or copy private rows. */
export function PaperTool({ name, className, children, caption }: {
  name: ToolName;
  className?: string;
  children: ReactNode;
  caption?: ReactNode;
}) {
  const outlet = useContext(PaperTools);
  if (!outlet) return <>{children}</>;
  if (!outlet.host || !children) return <>{caption}</>;
  const cumulative = outlet.host.hasAttribute("data-cumulative-paper-tools");
  return <>{caption}{createPortal(
    <div data-paper-tool={name} data-cumulative-paper-tool={cumulative ? name : undefined}
      data-export-exclude="true" className={className} inert={outlet.locked || (name !== "title" && outlet.pending)}>
      {children}
    </div>, outlet.host, name
  )}</>;
}
