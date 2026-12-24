import { useCallback, useRef, useState } from "react";

/** Invalidate old actions at event time, including the gap before the next render. */
export function useEditRevision() {
  const latest = useRef(0);
  const [revision, setRevision] = useState(0);
  const isCurrent = useCallback(() => latest.current === revision, [revision]);
  function advance() {
    const token = ++latest.current;
    setRevision(token);
    return () => latest.current === token;
  }
  return { isCurrent, advance };
}
