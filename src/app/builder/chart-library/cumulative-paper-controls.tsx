"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import styles from "./library.module.css";

type ToolName="title"|"selection"|"thresholds";
type Outlet={host:HTMLElement|null;locked:boolean;pending:boolean};
const CumulativeTools=createContext<Outlet|undefined>(undefined);

/** The gallery provides a rail outside its zoom/scroll viewport. Studio can
 * use a local sibling. Proofs and batch cards contain only the author's ink. */
export function CumulativePaperBoundary({children,external,proof,locked=false,pending=false}:{
  children:ReactNode;external?:HTMLElement|null;proof:boolean;locked?:boolean;pending?:boolean;
}){
  const [local,setLocal]=useState<HTMLDivElement|null>(null);
  return <CumulativeTools.Provider value={{host:proof?null:external===undefined?local:external,locked,pending}}>
    {children}
    {!proof && external===undefined && <div ref={setLocal} role="group" aria-label="累计图操作与明细"
      data-cumulative-paper-tools="" data-export-exclude="true" className={styles.cumulativePaperTools}/>}
  </CumulativeTools.Provider>;
}

/** Move the actual application control, including its focus/ref/update logic;
 * do not clone controls, synthesize dimensions or copy private rows. */
export function CumulativePaperTool({name,className,children}:{name:ToolName;className?:string;children:ReactNode}){
  const outlet=useContext(CumulativeTools);
  if(!outlet)return <>{children}</>;
  if(!outlet.host || !children)return null;
  return createPortal(<div data-cumulative-paper-tool={name} data-export-exclude="true" className={className}
    inert={outlet.locked || (name!=="title" && outlet.pending)}>{children}</div>,outlet.host,name);
}
