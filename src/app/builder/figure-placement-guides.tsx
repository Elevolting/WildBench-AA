import { GripVertical } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react";
import type { FigureFrame } from "../../shared/figure-frame";
import styles from "./figure-frame-editor.module.css";

const sourceRole = [["source", "来源"]] as const;
const paperRoles = [["source", "来源"], ["watermark", "水印"]] as const;
const roles = [...paperRoles, ["legend", "图例"]] as const;
type Role = typeof roles[number][0];
type Slot = "top" | "bottom";
type Drag = { id: number; role: Role; startX: number; startY: number; handle: HTMLButtonElement };

function elementAvailable(node: HTMLElement | null | undefined, role: Role) {
  if (!node?.getClientRects().length) return false;
  const style = getComputedStyle(node);
  if (style.visibility === "hidden" || style.visibility === "collapse") return false;
  // A chart may emit a legend wrapper without entries, or a color scale with
  // icon-only markers. Don't offer to place an entirely empty wrapper.
  return role !== "legend" || Boolean(node.childElementCount || node.textContent?.trim());
}

export function FigurePlacementGuides({ children, frame, preview, enabled, scope, disabled, place }: {
  children: ReactNode; frame: FigureFrame; preview: RefObject<HTMLDivElement | null>;
  enabled: boolean; scope: "source" | "paper" | "all"; disabled?: boolean; place: (role: Role, slot: Slot) => void;
}) {
  const choices = scope === "source" ? sourceRole : scope === "paper" ? paperRoles : roles;
  const drag = useRef<Drag | null>(null);
  const [active, setActive] = useState<{ role: Role; slot: Slot | null }>();
  const [status, setStatus] = useState("");
  const [availableRoles, setAvailableRoles] = useState("");

  useEffect(() => {
    if (!enabled) return;
    const ticket = requestAnimationFrame(() => {
      const present = choices.filter(([role]) => {
        const node = preview.current?.querySelector<HTMLElement>(`[data-frame-role="${role}"]`);
        return frame[role] !== "hidden" && elementAvailable(node, role);
      }).map(([role]) => role).join(" ");
      setAvailableRoles(present);
    });
    return () => cancelAnimationFrame(ticket);
  }, [enabled, frame, preview, choices]);

  function target(x: number, y: number): Slot | null {
    const well = preview.current;
    const hit = document.elementFromPoint(x, y);
    if (!well || !hit || !well.contains(hit)) return null;
    const r = well.getBoundingClientRect();
    if (!r || x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    // Target the visible well, not the full natural paper: a vertical poster's
    // lower edge may be off-screen while the author still needs to move its footer.
    return y < r.top + r.height / 2 ? "top" : "bottom";
  }

  function clear() {
    const current = drag.current;
    drag.current = null;
    if (current?.handle.hasPointerCapture(current.id)) current.handle.releasePointerCapture(current.id);
    setActive(undefined);
  }

  function allowed(role: Role) {
    const node = preview.current?.querySelector<HTMLElement>(`[data-frame-role="${role}"]`);
    return enabled && !disabled && !frame.tableOnly && frame[role] !== "hidden" &&
      elementAvailable(node, role);
  }

  function start(event: PointerEvent<HTMLButtonElement>, role: Role, title: string) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    if (!allowed(role)) { setStatus(`当前预览没有可移动的${title}。`); return; }
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, role, startX: event.clientX, startY: event.clientY, handle };
    setActive({ role, slot: null });
    setStatus("");
  }

  function choose(role: Role, slot: Slot, title: string) {
    if (!allowed(role)) { setStatus(`当前预览没有可移动的${title}。`); return; }
    place(role, slot);
    setStatus(`${title}已放在${slot === "top" ? "上方" : "下方"}（草稿）。`);
  }

  return <>
    {enabled && !frame.tableOnly && <div className={styles.placementBar} data-export-exclude="true">
      <div className={styles.placementHandles} role="group" aria-label="画布元素位置">
        {choices.map(([role, title]) => <button key={role} type="button" aria-label={`拖动${title}`} aria-disabled={disabled || !availableRoles.split(" ").includes(role)}
          className={styles.placementHandle} onPointerDown={event => start(event, role, title)}
          onPointerMove={event => {
            if (drag.current?.id !== event.pointerId) return;
            const slot = target(event.clientX, event.clientY);
            setActive(prior => prior?.slot === slot ? prior : { role, slot });
          }}
          onPointerUp={event => {
            const current = drag.current;
            if (current?.id !== event.pointerId) return;
            const slot = target(event.clientX, event.clientY);
            clear();
            if (slot && Math.hypot(event.clientX - current.startX, event.clientY - current.startY) >= 8) choose(role, slot, title);
          }}
          onPointerCancel={event => { if (drag.current?.id === event.pointerId) clear(); }} onLostPointerCapture={event => { if (drag.current?.id === event.pointerId) clear(); }}
          onKeyDown={event => {
            const slot = event.key === "ArrowUp" ? "top" : event.key === "ArrowDown" ? "bottom" : null;
            if (event.key === "Escape" && drag.current) {
              event.preventDefault();
              event.stopPropagation();
              clear();
            } else if (slot) {
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat && !event.nativeEvent.isComposing && !drag.current) choose(role, slot, title);
            }
          }}>
          <GripVertical size={13} aria-hidden="true" />{title}
          <span>{frame[role] !== "hidden" && !availableRoles.split(" ").includes(role) ? "暂无" : frame[role] === "top" ? "上" : frame[role] === "bottom" ? "下" : frame[role] === "hidden" ? "隐藏" : "自动"}</span>
        </button>)}
      </div>
      <small>拖到预览上半或下半，或聚焦后按 ↑ / ↓。松手只改草稿。</small>
      <span role="status" className={styles.placementStatus}>{status}</span>
    </div>}
    <div className={styles.placementWell}>
      {children}
      {enabled && active && !disabled && <div aria-hidden="true" data-export-exclude="true" data-frame-guide={active.role}
        className={styles.placementGuide}>
        <i className={styles.placementAxis} />
        <span className={styles.placementUpper} data-snapped={active.slot === "top"}><b>对齐上方</b></span>
        <span className={styles.placementLower} data-snapped={active.slot === "bottom"}><b>对齐下方</b></span>
      </div>}
    </div>
  </>;
}
