import type { MouseEventHandler, ReactNode } from "react";
import { PanelLeftClose, PanelLeftOpen, Redo2, Undo2 } from "lucide-react";
import styles from "./builder.module.css";
import toolbar from "./studio-toolbar.module.css";

interface ModeProps {
  id: "studio-toggle-drawer" | "studio-matrix-toggle-drawer";
  collapsed: boolean;
  toggle: () => void;
  modeSwitch: ReactNode;
  children: ReactNode;
}

export function StudioModeControls({ id, collapsed, toggle, modeSwitch, children }: ModeProps) {
  const label = collapsed ? "展开编辑区" : "收起编辑区";
  return <div className={toolbar.mode}>
    <button type="button" id={id} title={label} aria-label={label} aria-expanded={!collapsed}
      className={styles.iconBtn} onClick={toggle}>
      {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
      <span className={toolbar.mobileLabel}>{collapsed ? "编辑" : "预览"}</span>
    </button>
    {modeSwitch}
    {children}
  </div>;
}

interface HistoryProps {
  prefix: "studio" | "studio-matrix";
  canUndo: boolean;
  canRedo: boolean;
  undo: MouseEventHandler<HTMLButtonElement>;
  redo: MouseEventHandler<HTMLButtonElement>;
  count?: number;
  verify?: boolean;
}

export function StudioHistoryButtons({ prefix, canUndo, canRedo, undo, redo, count, verify }: HistoryProps) {
  return <>
    <button type="button" id={prefix + "-undo"} className={styles.chipBtn} disabled={!canUndo}
      onClick={undo} title="撤销上一步数据修改">
      <Undo2 size={14} /> 撤销{count ? <span className={toolbar.secondary}>({count})</span> : null}
    </button>
    <button type="button" id={prefix + "-redo"} className={styles.chipBtn} disabled={!canRedo}
      onClick={redo} title="重做刚撤销的数据修改">
      <Redo2 size={14} /> {verify ? "核对重做" : "重做"}
    </button>
  </>;
}
