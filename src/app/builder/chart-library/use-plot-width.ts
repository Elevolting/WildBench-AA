import { useEffect, useRef, useState } from "react";

export function usePlotWidth(minimum: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  useEffect(() => {
    const viewport = ref.current;
    if (!viewport) return;
    const measure = () => setViewportWidth(viewport.clientWidth);
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);
  return { ref, width: Math.max(minimum, viewportWidth), measuredWidth: viewportWidth };
}
