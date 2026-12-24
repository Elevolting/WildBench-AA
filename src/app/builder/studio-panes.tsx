import type { CSSProperties, ReactNode } from "react";
import { MIN_SPLIT_WIDTH, type useStudioSplitWidth } from "./use-studio-split";
import styles from "./builder.module.css";
import motion from "./motion.module.css";

type Props = {
  separatorId: "studio-split-resizer" | "studio-matrix-split-resizer";
  split: ReturnType<typeof useStudioSplitWidth>;
  collapsed: boolean;
  inspector: ReactNode;
  children: ReactNode;
  hidden?: boolean;
  inert?: boolean;
  busy?: boolean;
};

export function StudioPanes({ separatorId, split, collapsed, inspector, children, hidden, inert, busy }: Props) {
  const { width, maximum, separatorRef, isDragging, handlePointerDown, handleDoubleClick, handleKeyDown } = split;
  return <div hidden={hidden} inert={inert} aria-busy={busy}
    className={`${styles.studioGrid} ${motion.panelSwitch} ${collapsed ? styles.studioGridCollapsed : ""}`}
    style={!collapsed ? ({ "--studio-left-width": `${width}px` } as CSSProperties) : undefined}>
    {!collapsed && <>
      {inspector}
      <div id={separatorId} role="separator" aria-orientation="vertical"
        aria-label="拖动调整左右分区宽度（双击恢复默认）" aria-valuenow={width}
        aria-valuemin={MIN_SPLIT_WIDTH} aria-valuemax={maximum}
        ref={separatorRef} tabIndex={0} className={styles.studioResizer} data-dragging={isDragging}
        title="左右拖动调节编辑区宽度，双击恢复默认" onPointerDown={handlePointerDown}
        onDoubleClick={handleDoubleClick} onKeyDown={handleKeyDown} />
    </>}
    {children}
  </div>;
}
