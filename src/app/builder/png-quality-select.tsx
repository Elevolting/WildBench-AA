"use client";

import { ChoiceSelect } from "./choice-select";
import { useEffect, useRef, useState } from "react";
import { parsePngQuality, pngQualityPreference } from "./chart-library/export-chart-png";

export function PngQualitySelect() {
  const [current, setCurrent] = useState("3");
  const message = useRef<HTMLElement>(null);

  useEffect(() => {
    function apply(value: string | null) {
      const ratio = String(parsePngQuality(value));
      document.documentElement.dataset.pngQuality = ratio;
      setCurrent(ratio);
    }

    function sync(event: StorageEvent) {
      if (event.key === pngQualityPreference || event.key === null) apply(event.newValue);
    }

    try {
      apply(document.documentElement.dataset.pngQuality ?? localStorage.getItem(pngQualityPreference));
    } catch (error) {
      if (message.current) message.current.textContent = `无法读取 PNG 分辨率设置：${String(error)}`;
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  return (
    <div className="chartFontControl">
      <ChoiceSelect prefix="PNG" id="png-quality-preset" aria-label="PNG 导出分辨率" value={current}
        onChange={next => {
          const ratio = String(parsePngQuality(next));
          document.documentElement.dataset.pngQuality = ratio;
          setCurrent(ratio);
          try {
            localStorage.setItem(pngQualityPreference, ratio);
            if (message.current) message.current.textContent = "";
          } catch (error) {
            if (message.current) message.current.textContent = `已切换 PNG 分辨率，保存设置失败：${String(error)}`;
          }
        }} options={[
          { value: "2", label: "标准 2×" },
          { value: "3", label: "高清 3×" },
          { value: "4", label: "超清 4×" },
        ]} />
      <small ref={message} role="status" />
    </div>
  );
}
